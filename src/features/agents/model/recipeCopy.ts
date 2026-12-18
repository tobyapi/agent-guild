// 複製したエージェントの名前（「ルナのコピー」）。名前の規則（32文字まで・空白と @ なし・重複なし）に収める。
import { format } from '@/shared/i18n';
import { MEMBER_NAME_MAX, normalizeName } from '@/shared/lib/names';

export interface CopyNamePatterns {
  /** 最初に試す名前（{name} に元の名前が入る。例: 「{name}のコピー」） */
  first: string;
  /** それも使われていたときの名前（{n} に 2 からの番号が入る。例: 「{name}のコピー{n}」） */
  numbered: string;
}

/** 番号を試す上限（ここまで重なることはまずないので、最後の候補をそのまま返す） */
const NUMBER_LIMIT = 99;
const NOT_IN_NAMES = /[\s@＠]+/gu;

/** 長すぎるときは、元の名前の側を後ろから切って 32 文字に収める */
function fitted(base: string, pattern: string, n: number): string {
  const render = (stem: string) => format(pattern, { name: stem, n }).replace(NOT_IN_NAMES, '');
  const chars = Array.from(base);
  const overflow = Array.from(render(base)).length - MEMBER_NAME_MAX;
  return overflow > 0 ? render(chars.slice(0, Math.max(chars.length - overflow, 0)).join('')) : render(base);
}

/** 複製の名前。taken（使われている名前）と重ならない最初の候補を返す。元の名前が空なら空のまま */
export function copyName(name: string, taken: readonly string[], patterns: CopyNamePatterns): string {
  const base = name.replace(NOT_IN_NAMES, '');
  if (base === '') return '';
  const used = new Set(taken.map(normalizeName));
  let candidate = fitted(base, patterns.first, 1);
  for (let n = 2; used.has(normalizeName(candidate)) && n <= NUMBER_LIMIT; n += 1) {
    candidate = fitted(base, patterns.numbered, n);
  }
  return candidate;
}
