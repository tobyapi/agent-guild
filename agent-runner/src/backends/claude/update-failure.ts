// claude update の失敗を、チャットに出す文にする。文はチャットに残り、同じチャンネルのほかの AI にも渡るので、利用者名の入るパスを出さない。
// 行の見分け方は、Claude Code 2.1.358 に入っている文言に合わせた。

import type { ErrorCode } from '../../protocol.ts';
import { BackendError } from '../types.ts';
import { t } from './texts/index.ts';

/** 理由として見せる長さ */
const DETAIL_LIMIT = 200;
/** 理由を表す行の始まり。このあとに `Try running "claude doctor" for diagnostics` のような案内が続くので、最後の行より優先する */
const REASON =
  /^(?:(?:error|failed|could ?n['’]t|could not|can['’]?t|cannot|unable|no permission|insufficient)\b|another claude process)/i;
/** ほかの道具が版を管理している（winget・Homebrew・apk・a package manager）。続く `To update, run:` は管理元ごとに違う */
const MANAGED = /^claude is managed by (.+?)\.?$/i;
/** この入れ方では claude update が使えない（どうすればよいかも、この行に書いてある） */
const UNSUPPORTED = /^(?:development builds can['’]t be updated|this copy of claude code updates with)/i;

/** 押し直せば直ることのある失敗。ほかで開いている Claude Code を閉じてから押し直すよう添える */
export function retryable(message: string, code: ErrorCode = 'internal'): BackendError {
  return new BackendError(code, t('updateRetry', { message }));
}

/** 起動の失敗。Node の文（spawn C:\Users\名前\… EACCES）にはパスが入るので、エラーコードだけを出す */
export function notStarted(error: unknown): BackendError {
  const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
  return retryable(t('updateNotStarted', { reason: code }));
}

/** 更新は終わったのに版が変わらなかったとき。output は CLI の出力 */
export function unchanged(version: string, output: string, home: string): BackendError {
  const lines = readableLines(output, home);
  const manager = firstMatch(lines, MANAGED);
  if (manager !== undefined) {
    const winget = MANAGED.exec(manager)?.[1]?.toLowerCase() === 'winget';
    return new BackendError('internal', winget ? t('updateWinget') : t('updateManaged', { detail: shorten(manager) }));
  }
  const unsupported = firstMatch(lines, UNSUPPORTED);
  if (unsupported !== undefined) {
    return new BackendError('internal', t('updateUnchanged', { version, detail: shorten(unsupported) }));
  }
  const detail = shorten(firstMatch(lines, REASON) ?? lines.at(-1) ?? t('updateNoDetail'));
  return retryable(t('updateUnchanged', { version, detail }));
}

const firstMatch = (lines: readonly string[], pattern: RegExp) => lines.find((line) => pattern.test(line));
const shorten = (line: string): string => line.slice(0, DETAIL_LIMIT);

/** 空でない行。色の指定と制御文字を除き、ホームのパスは ~ にする（長さを切る前に行い、途中で切れたパスを残さない） */
function readableLines(output: string, home: string): string[] {
  return hideHome(output, home)
    .split(/[\r\n]+/)
    .map((line) => line.replace(/\p{Cc}/gu, ' ').trim())
    .filter((line) => line !== '');
}

/** 区切りの \ と /（\\ と重ねたものも）と大文字小文字の違いを区別しない。続きのある別の名前（lan に対する lando）は置き換えない */
function hideHome(output: string, home: string): string {
  // eslint-disable-next-line no-control-regex
  const plain = output.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '');
  const parts = home.split(/[\\/]+/);
  if (parts.at(-1) === '') parts.pop();
  if (parts.length < 2) return plain; // / や C:\ では、すべてのパスに当たってしまう
  const pattern = parts.map((part) => part.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')).join('[\\\\/]+');
  return plain.replace(new RegExp(`${pattern}(?![\\p{L}\\p{N}_-])`, 'giu'), '~');
}
