// 届いた発言で音を鳴らすかの判定（純粋な関数。音を出すのは audio/）。
// 鳴らすのはエージェントの会話（chat・自発）だけ。自分の発言・システムのお知らせ・途中経過・エラーは鳴らさない。
// 過去の発言の読み込み（ページング）は message-created を通らないので、ここに来るのはライブで届いた発言だけ。
import { parseMentions } from '@/shared/lib/mentions';
import { HUMAN_ID, SYSTEM_ID } from '@/shared/types/domain';
import type { Message, MessageKind } from '@/shared/types/domain';
import type { SoundName, SoundPreferences } from './preferences';

const SOUNDING_KINDS: ReadonlySet<MessageKind> = new Set<MessageKind>(['chat', 'autonomous']);

/** ふつうの返信が続けて届いたときに鳴らし直さない間隔（何人も続けて返信しても、うるさくしない。自分宛ては必ず鳴らす） */
export const MIN_SOUND_GAP_MS = 1500;

export interface IncomingContext {
  /** 自分（人間）のプロフィールの名前（メンションの判定に使う） */
  myName: string;
  /** ウィンドウにフォーカスがあるか */
  focused: boolean;
  /** 前に鳴らしてからの時間（ミリ秒。まだ鳴らしていなければ Infinity） */
  sinceLastMs: number;
}

export interface CueContext extends IncomingContext {
  /** 発言者の音色（モチーフ）が分かっているか */
  hasMotif: boolean;
  /** 表現の豊かさが「静寂」か（固有の音色を使わない） */
  quiet: boolean;
}

/** 鳴らすもの: 設定で選んだ音か、発言者の音色（ambient ならごく小さな音量で） */
export type SoundCue = { kind: 'voice'; name: SoundName } | { kind: 'motif'; ambient: boolean };

/** 自分（人間）がメンションされているか（chat の mentionsHuman と同じ規則） */
export function mentionsMe(message: Message, myName: string): boolean {
  if (myName === '') return false;
  return parseMentions(message.content, [{ id: HUMAN_ID, name: myName }]).length > 0;
}

/** 音で知らせる発言か（エージェントの会話で、音量が 0 でない） */
function sounds(message: Message, preferences: SoundPreferences): boolean {
  if (message.authorId === HUMAN_ID || message.authorId === SYSTEM_ID) return false;
  return SOUNDING_KINDS.has(message.kind) && preferences.volume > 0;
}

/** 設定で選んだ音（自分宛て・返信）。鳴らさないなら null。mention は自分宛ての音として鳴らすか */
function configuredSound(
  message: Message,
  preferences: SoundPreferences,
  context: IncomingContext,
): { name: SoundName; mention: boolean } | null {
  if (preferences.onlyWhenUnfocused && context.focused) return null;
  if (mentionsMe(message, context.myName) && preferences.mention !== 'off') {
    return { name: preferences.mention, mention: true };
  }
  if (context.sinceLastMs < MIN_SOUND_GAP_MS) return null;
  return preferences.message === 'off' ? null : { name: preferences.message, mention: false };
}

/** 設定で選んだ音。鳴らさないなら null。自分宛ての音が「なし」なら、ふつうの返信の音で鳴らす */
export function soundForMessage(
  message: Message,
  preferences: SoundPreferences,
  context: IncomingContext,
): SoundName | null {
  if (!sounds(message, preferences)) return null;
  return configuredSound(message, preferences, context)?.name ?? null;
}

/**
 * 鳴らすもの（音色を含めた判定）。鳴らさないなら null。
 * - 自分宛ての音は、いつも設定で選んだ音のまま（聞き分けられるように、音色には替えない）。
 * - 「エージェントごとの音色」がオンなら、ふつうの返信の音を発言者の音色に替える。
 * - 「アンビエント」がオンなら、見ているあいだで、ほかに鳴らす音がないときに、発言者の音色をごく小さく鳴らす（間隔はあける）。
 * - 表現の豊かさが「静寂」のとき・発言者の音色が分からないときは、音色を使わない（設定で選んだ音だけ）。
 */
export function cueForMessage(message: Message, preferences: SoundPreferences, context: CueContext): SoundCue | null {
  if (!sounds(message, preferences)) return null;
  const motifAllowed = context.hasMotif && !context.quiet;
  const configured = configuredSound(message, preferences, context);
  if (configured) {
    const asMotif = !configured.mention && preferences.motif && motifAllowed;
    return asMotif ? { kind: 'motif', ambient: false } : { kind: 'voice', name: configured.name };
  }
  const ambient = preferences.ambient && motifAllowed && context.focused && context.sinceLastMs >= MIN_SOUND_GAP_MS;
  return ambient ? { kind: 'motif', ambient: true } : null;
}
