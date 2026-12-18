// 台本プレビュー（docs/design.md「台本プレビュー」）: いまの入力から、4つの場面の見本の台詞をその場で組み立てる。
// AI を呼ばない純粋な関数。呼称・思考コンパス・個性の濃さ・場面の使い分け・口調と性格・文体を当てはめる。
import { voiceModesIn } from '@/shared/lib/voice';
import type { AuditionScene, Language, VoiceIntensity } from '@/shared/types/domain';
import type { AgentDraft } from '../draftTypes';
import { AUDITION_LINES } from './lines';
import { asSentence, attachEnding, digest, exclaimed, fill, peerWord, readCatchphrase } from './slots';
import type { AuditionLanguage, Lean } from './types';

export const AUDITION_SCENES = [
  'greeting',
  'report',
  'critique',
  'recovery',
] as const satisfies readonly AuditionScene[];

/** 台本を作るのに使う入力 */
export type AuditionSource = Pick<AgentDraft, 'name' | 'personality' | 'tone' | 'voice' | 'persona'>;

export interface AuditionScript {
  /** 台詞（2〜5文） */
  text: string;
  /** Smart Work Mode で、個性を抑えて簡潔に話す場面か */
  plain: boolean;
  /** ト書き: 口調（なければ性格）の書き出し。どちらも空なら null */
  direction: { kind: 'tone' | 'personality'; text: string } | null;
  /** 演出の見出し: 選んだ最初の文体の題と、ほかに選んだ数。文体がなければ null */
  style: { title: string; more: number } | null;
}

/** 個性の濃さ → 出し方（0 は個性を抑える。1: 語尾だけ、2: 締めを弾ませる、3: 一言足し、語尾を2回） */
const FLAVOUR: Readonly<Record<VoiceIntensity, number>> = { faint: 1, standard: 2, rich: 3 };

function lean(value: number): Lean {
  if (value < 0) return 'low';
  return value > 0 ? 'high' : 'mid';
}

/** 一人称・仲間の呼び方・自己紹介など、台詞の型に埋める言葉 */
function slotWords(source: AuditionSource, language: AuditionLanguage): Record<string, string> {
  const { firstPerson, peers } = source.persona.address;
  const me = firstPerson.trim() || language.me;
  const words: Record<string, string> = {
    name: source.name.trim(),
    me,
    Me: me.charAt(0).toUpperCase() + me.slice(1),
    meSubject: language.subject?.(me) ?? me,
    meTopic: language.topic?.(me) ?? me,
    peer: peerWord(peers, language),
  };
  const named = words.name !== '';
  // 既定と違う一人称のときだけ、一人称に合わせた自己紹介にする（英語の "I" は既定の形のまま）
  const ownIntro = me === language.me ? undefined : named ? language.introOwn : language.introUnnamedOwn;
  const intro = ownIntro ?? (named ? language.intro : language.introUnnamed);
  return { ...words, intro: fill(intro, words) };
}

/** 場面の文を並べる（書き出し → 判断 → 発想 → 濃いめの一言 → 締め） */
function sentences(source: AuditionSource, scene: AuditionScene, language: AuditionLanguage, flavour: number) {
  const lines = language.scenes[scene];
  const { axes } = source.persona;
  const empathy = lean(axes.empathy);
  const judgment = lean(axes.boldness);
  const ideas = lean(axes.divergence);
  const words = slotWords(source, language);
  return [
    lines.lead[empathy],
    ...(judgment === 'mid' ? [] : [lines.judgment[judgment]]),
    ...(ideas === 'mid' ? [] : [lines.ideas[ideas]]),
    ...(flavour >= 3 ? [lines.flourish] : []),
    lines.close[empathy],
  ].map((line) => fill(line, words));
}

/** 個性の出し方を当てはめる: 締めを弾ませ、口癖・語尾を締めに（濃いめなら書き出しにも）付ける */
function flavoured(lines: string[], catchphrase: string, flavour: number, language: AuditionLanguage): string[] {
  if (flavour === 0) return lines;
  const last = lines.length - 1;
  const result = lines.map((line, index) => (index === last && flavour >= 2 ? exclaimed(line, language) : line));
  const phrase = readCatchphrase(catchphrase);
  if (phrase === null) return result;
  if (phrase.kind === 'phrase') return [...result, asSentence(phrase.text, language)];
  return result.map((line, index) =>
    index === last || (index === 0 && flavour >= 3) ? attachEnding(line, phrase.text, language) : line,
  );
}

function directionOf(source: AuditionSource): AuditionScript['direction'] {
  const tone = digest(source.tone);
  if (tone) return { kind: 'tone', text: tone };
  const personality = digest(source.personality);
  return personality ? { kind: 'personality', text: personality } : null;
}

function styleOf(source: AuditionSource, language: Language): AuditionScript['style'] {
  const modes = voiceModesIn(language);
  const titles = source.voice.styles.flatMap((id) => modes.find((mode) => mode.id === id)?.title ?? []);
  const [title] = titles;
  return title === undefined ? null : { title, more: titles.length - 1 };
}

/**
 * 場面の見本の台本。Smart Work Mode（modulation が smart）では、プロンプト（Rust の persona の場面の使い分け）と同じく、
 * 挨拶と完了の報告では個性を出し、ダメ出しと失敗のリカバリー（作業の指摘・失敗の報告）は簡潔に話す。
 * 思考コンパスと呼称はどの場面でも当てはめる（プロンプトと同じく、指定なしの軸は何も足さない）
 */
/** Smart Work Mode でも個性を出す場面（挨拶・完了の報告） */
const RICH_SCENES: readonly AuditionScene[] = ['greeting', 'report'];

export function auditionScript(source: AuditionSource, scene: AuditionScene, language: Language): AuditionScript {
  const lines = AUDITION_LINES[language];
  const { address, intensity, modulation } = source.persona;
  const plain = modulation === 'smart' && !RICH_SCENES.includes(scene);
  const flavour = plain ? 0 : FLAVOUR[intensity];
  const spoken = flavoured(sentences(source, scene, lines, flavour), address.catchphrase, flavour, lines);
  const you = address.user.trim();
  const [first, ...rest] = spoken;
  const opened = you && first !== undefined ? [lines.vocative(you, first), ...rest] : spoken;
  return {
    text: opened.join(lines.space),
    plain,
    direction: directionOf(source),
    style: styleOf(source, language),
  };
}
