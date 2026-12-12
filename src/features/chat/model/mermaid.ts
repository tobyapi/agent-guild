// Mermaid の図の描画。本体は大きいので、最初の図が出てくるまで読み込まない（動的 import）。
// 図のソースは AI が書いたものなので、securityLevel: 'strict'（ラベルの HTML とクリックの動作を無効にする）で描く。
import type { MermaidConfig } from 'mermaid';

export type DiagramTheme = 'dark' | 'light';

export type DiagramResult = { ok: true; svg: string } | { ok: false };

type Mermaid = (typeof import('mermaid'))['default'];

let loading: Promise<Mermaid> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let serial = 0;

// 完成 SVG も DOM も保存しない。テーマごとに、図の ID と全参照を抜いたひな型を保持する。
const diagrams = new Map<string, string>();
const SLOT = '\0';
const MAX_BYTES = 2 * 1024 * 1024;
let used = 0;

function remember(key: string, svg: string, id: string): void {
  if (2 * (key.length + svg.length) > MAX_BYTES || svg.includes(SLOT)) return;
  // Mermaid が独自に採番する ID（シーケンス図など）が一つでもあれば、毎回描き直す。
  const element = document.createElement('template');
  element.innerHTML = svg;
  if (element.content.firstElementChild?.id !== id) return;
  for (const node of element.content.querySelectorAll('[id]')) {
    if (!node.id.includes(id)) return;
  }
  // 呼び出しごとの UUID を目印にする。本文のラベルや色は書き換えず、CSS・url・ARIA も一緒に差し替える。
  const template = svg.replaceAll(id, SLOT);
  const bytes = 2 * (key.length + template.length);
  for (const [old, value] of diagrams) {
    if (diagrams.size < 32 && used + bytes <= MAX_BYTES) break;
    diagrams.delete(old);
    used -= 2 * (old.length + value.length);
  }
  diagrams.set(key, template);
  used += bytes;
}

export function mermaidConfig(theme: DiagramTheme): MermaidConfig {
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: theme === 'light' ? 'default' : 'dark',
    fontFamily: 'inherit',
    suppressErrorRendering: true,
  };
}

function load(): Promise<Mermaid> {
  loading ??= import('mermaid').then((module) => module.default);
  return loading;
}

async function draw(source: string, theme: DiagramTheme): Promise<DiagramResult> {
  try {
    const nonce = globalThis.crypto?.randomUUID?.();
    const id = `guild-mermaid-${nonce ?? ++serial}`;
    const key = `${theme}:${source}`;
    const template = diagrams.get(key);
    if (template !== undefined) {
      diagrams.delete(key);
      diagrams.set(key, template);
      return { ok: true, svg: template.replaceAll(SLOT, id) };
    }
    const mermaid = await load();
    mermaid.initialize(mermaidConfig(theme));
    if ((await mermaid.parse(source, { suppressErrors: true })) === false) return { ok: false };
    const { svg } = await mermaid.render(id, source);
    if (nonce && typeof document !== 'undefined') remember(key, svg, id);
    return { ok: true, svg };
  } catch {
    return { ok: false };
  }
}

/** 図を SVG にする。文法の誤りなどで描けなければ ok: false（呼び出し側はソースを見せる）。設定が混ざらないよう1つずつ描く */
export function renderDiagram(source: string, theme: DiagramTheme): Promise<DiagramResult> {
  const result = queue.then(() => draw(source, theme));
  queue = result;
  return result;
}
