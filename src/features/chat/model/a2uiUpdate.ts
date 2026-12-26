// a2ui ブロックのうち、CLI の更新ボタンの合図の検証（docs/design.md §7.2）。
// AI が書けるのは「ボタンを出す」という決まった合図だけ。指示文の見本とまったく同じ JSON（キーの順だけは問わない）でなければ
// ボタンにしない。文言・コマンド・引数・パスを書ける場所はなく、どれもアプリ側で決める。
import { A2UI_VERSION } from './a2uiChoices';

/** アプリだけの部品の目録（A2UI の custom catalog）。更新ボタンの部品は、属性を何も持たない */
const APP_CATALOG_ID = 'agent-guild';

/** 受け付ける合図（BackendInfo.setup.update.signal と照らし合わせて、更新するものを決める） */
export const UPDATE_SIGNALS = ['claude-update'] as const;
export type UpdateSignal = (typeof UPDATE_SIGNALS)[number];

const surfaceFor = (signal: UpdateSignal) => ({
  version: A2UI_VERSION,
  createSurface: {
    surfaceId: 'u',
    catalogId: APP_CATALOG_ID,
    components: [{ id: 'root', component: signal }],
  },
});

/** 値が同じか（オブジェクトのキーの順は問わない。足りない・余分なキーは違うとみなす） */
function same(actual: unknown, expected: unknown): boolean {
  if (typeof expected !== 'object' || expected === null) return actual === expected;
  if (typeof actual !== 'object' || actual === null || Array.isArray(actual) !== Array.isArray(expected)) return false;
  const keys = Object.keys(expected);
  return (
    Object.keys(actual).length === keys.length &&
    keys.every(
      (key) =>
        Object.hasOwn(actual, key) &&
        same((actual as Record<string, unknown>)[key], (expected as Record<string, unknown>)[key]),
    )
  );
}

/** 読み取った JSON が合図の形なら、その合図。違えば null */
export function readUpdateSurface(value: unknown): UpdateSignal | null {
  return UPDATE_SIGNALS.find((signal) => same(value, surfaceFor(signal))) ?? null;
}
