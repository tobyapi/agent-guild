// 文体カード（character-voice の references/modes/*.md）を、編集画面に出す段落の並びにする。純粋な関数。
// カードは見出し・段落・箇条書き・コードブロックだけで書かれているので、行ごとに読めば足りる（HTML にはしない）。

export type CardBlock =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'code'; text: string };

const FENCE = '```';

/** 直前の段落・箇条書きに続けるか、新しく始める */
function appendLine(blocks: CardBlock[], joins: boolean, line: string): void {
  const last = joins ? blocks.at(-1) : undefined;
  if (line.startsWith('- ')) {
    const item = line.slice(2).trim();
    if (last?.kind === 'list') last.items.push(item);
    else blocks.push({ kind: 'list', items: [item] });
  } else if (last?.kind === 'paragraph') {
    last.text = `${last.text}\n${line}`;
  } else {
    blocks.push({ kind: 'paragraph', text: line });
  }
}

/**
 * カードの本文を段落の並びにする。最初の小見出し（##）より前の題・別名・分類・使い方は、
 * 一覧のカードに出ているので捨てる
 */
export function parseVoiceCard(markdown: string): CardBlock[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const start = lines.findIndex((line) => /^##\s/.test(line));
  const blocks: CardBlock[] = [];
  if (start < 0) return blocks;
  let code: string[] | null = null;
  // 直前の行に続けられるか（空行・見出し・コードブロックで切れる）
  let joins = false;
  for (const raw of lines.slice(start)) {
    const line = raw.trim();
    if (code) {
      if (line.startsWith(FENCE)) {
        blocks.push({ kind: 'code', text: code.join('\n') });
        code = null;
      } else code.push(raw);
      continue;
    }
    const heading = /^#{2,}\s+(.*)$/.exec(line);
    if (line.startsWith(FENCE)) code = [];
    else if (heading) blocks.push({ kind: 'heading', text: heading[1] ?? '' });
    else if (line !== '') appendLine(blocks, joins, line);
    joins = line !== '' && !heading && code === null;
  }
  // 閉じ忘れたコードブロックも、読めたところまで出す
  if (code) blocks.push({ kind: 'code', text: code.join('\n') });
  return blocks;
}
