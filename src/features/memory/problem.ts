// 操作の失敗の出し分け（docs/ui-design.md §5.10）
import { errorCode, errorMessage } from '@/shared/lib/errors';
import { reportError } from '@/shared/ui';

/**
 * 入力や状態の問題（validation / conflict）なら、操作したところのそばに出す文面を返す。
 * 記憶のコマンドは field を付けないので、どの入力のことかでは振り分けない。
 * それ以外の失敗（storage / internal など）はトーストに出して null を返す
 */
export function nearbyProblem(error: unknown): string | null {
  const code = errorCode(error);
  if (code === 'validation' || code === 'conflict') return errorMessage(error);
  reportError(error);
  return null;
}
