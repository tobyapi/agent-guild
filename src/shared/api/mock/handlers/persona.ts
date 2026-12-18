// 人格の確認（容量ゲージ・実声テスト）・全体設定「表現の豊かさ」・表情の差分・人間のリアクション。
// どれも実物の代わりの簡単な計算で、画面の動きを確かめるためのもの。
import { ADDRESS_KEYS, AXIS_KEYS, isPlainPersona } from '@/shared/lib/persona';
import { isReactionEmoji } from '@/shared/lib/reactions';
import { HUMAN_ID } from '@/shared/types/domain';
import type { AgentExpressions, AgentInput, AuditionScene } from '@/shared/types/domain';
import { mockGeneratedFaces } from '../mockFaces';
import { fail, requireAgent } from '../runtime';
import type { HandlerGroup } from './types';

type PersonaCommandName =
  | 'measure_agent_prompt'
  | 'test_agent_voice'
  | 'get_expressiveness'
  | 'set_expressiveness'
  | 'get_agent_expressions'
  | 'set_agent_expression'
  | 'generate_agent_expressions'
  | 'cancel_expression_generation'
  | 'react_to_message';

/** Codex が受け付けるシステムプロンプトの長さ（Rust の SYSTEM_PROMPT_CAPACITY） */
const PROMPT_LIMIT = 24_000;
/** 人格を除いた、役割と出力のルールのおよその量 */
const BASE_PROMPT = 8_400;
/** 会話の表現の案内と、文体カード1枚のおよその量 */
const VOICE_GUIDE = 1_260;
const STYLE_CARD = 470;
const AXIS_LINE = 40;

const SCENE_LINES: Record<AuditionScene, string> = {
  greeting: 'はじめまして。{me}は{name}です。これからよろしくお願いします',
  report: '調査が終わりました。結論から言うと、3つの案のうち2番目がいちばん現実的です',
  critique: '率直に言うと、この案は前提が弱いです。数字の出典を先に固めましょう',
  recovery: 'すみません、手順を1つ飛ばしていました。やり直して、5分後に結果を出します',
};

/** 人格と文体がプロンプトに占めるおよその量（UTF-16 単位） */
function personaSize(input: AgentInput): number {
  const { persona } = input;
  const text = [input.name, input.role, input.personality, input.tone, input.expertise, persona.instructions];
  const slots = ADDRESS_KEYS.map((key) => persona.address[key]);
  const axes = AXIS_KEYS.filter((key) => persona.axes[key] !== 0).length * AXIS_LINE;
  const written = [...text, ...slots].reduce((sum, part) => sum + part.length, 0);
  return written + axes + VOICE_GUIDE + input.voice.styles.length * STYLE_CARD + (isPlainPersona(persona) ? 0 : 120);
}

export const personaHandlers: HandlerGroup<PersonaCommandName> = {
  measure_agent_prompt({ input }) {
    const persona = personaSize(input);
    return { used: BASE_PROMPT + persona, persona, limit: PROMPT_LIMIT };
  },

  test_agent_voice({ input, scene }, runtime) {
    const backend = runtime.state.backends.find((item) => item.id === input.backend);
    if (backend?.status !== 'ready') fail('validation', 'このバックエンドはいま使える状態ではありません', 'backend');
    const { address } = input.persona;
    const line = SCENE_LINES[scene].replace('{me}', address.firstPerson || '私').replace('{name}', input.name);
    const call = address.user ? `${address.user}、` : '';
    return `（モック）${call}${line}${address.catchphrase || '。'}`;
  },

  get_expressiveness: (_args, runtime) => runtime.state.expressiveness ?? 'standard',
  set_expressiveness({ level }, runtime) {
    runtime.state.expressiveness = level;
    return null;
  },

  get_agent_expressions: ({ agentId }, runtime) => ({ ...runtime.state.expressions?.[agentId] }),

  set_agent_expression({ agentId, slot, image }, runtime) {
    requireAgent(runtime, agentId);
    if (image !== null && !image.startsWith('data:image/')) fail('validation', '画像を選んでください', 'image');
    const all = (runtime.state.expressions ??= {});
    const mine: AgentExpressions = { ...all[agentId] };
    if (image === null) delete mine[slot];
    else mine[slot] = image;
    all[agentId] = mine;
    runtime.bus.emit('expressions-changed', { agentId });
    return { ...mine };
  },

  generate_agent_expressions({ agentId, backendId }, runtime) {
    requireAgent(runtime, agentId);
    const backend = runtime.state.backends.find((item) => item.id === backendId);
    if (backend && !backend.frameGeneration) {
      fail('validation', 'このバックエンドでは表情を生成できません', 'backendId');
    }
    if (backend?.status !== 'ready') fail('validation', 'このバックエンドはいま使える状態ではありません', 'backendId');
    const drawn: AgentExpressions = mockGeneratedFaces();
    (runtime.state.expressions ??= {})[agentId] = drawn;
    runtime.bus.emit('expressions-changed', { agentId });
    return { ...drawn };
  },

  cancel_expression_generation: () => null,

  /** 人間のリアクションは1つの発言に1つ。振り分けは起こさない */
  react_to_message({ messageId, emoji }, runtime) {
    if (emoji !== null && !isReactionEmoji(emoji)) fail('validation', 'このリアクションは使えません', 'emoji');
    const message =
      runtime.state.messages.find((item) => item.id === messageId) ?? fail('not_found', '発言が見つかりません');
    const others = (message.reactions ?? []).filter((reaction) => reaction.actorId !== HUMAN_ID);
    const next = emoji === null ? others : [...others, { actorId: HUMAN_ID, emoji, note: null }];
    if (next.length > 0) message.reactions = next;
    else delete message.reactions;
    runtime.bus.emit('message-updated', message);
    return structuredClone(message);
  },
};
