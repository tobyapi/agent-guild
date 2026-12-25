/// <reference types="node" />
// 色の表を、試験のたびに今のソースからその場で作る（実例の JSON は持たない）。
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTokenTable } from './tokenTable';
import type { SourceFile, TokenTable } from './tokenTable';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../../..');
function filesIn(directory: string): string[] {
  return readdirSync(resolve(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const file = `${directory}/${entry.name}`;
    return entry.isDirectory() ? filesIn(file) : [file];
  });
}

/** 表の材料になる src の CSS・TS（試験と themeBackdrop 自身は除く） */
export const sourceFiles: SourceFile[] = filesIn('src')
  .filter(
    (file) => /\.(css|tsx?)$/.test(file) && !/\.test|test-support/.test(file) && !file.includes('/themeBackdrop/'),
  )
  .sort()
  .map((file) => ({ file, text: readFileSync(resolve(root, file), 'utf8') }));

/** 今のソースから作った色の表 */
export const liveTokenTable: TokenTable = buildTokenTable(sourceFiles);
