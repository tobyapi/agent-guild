// スキル（SkillPayload）を Agent Skills 標準のフォルダ（<name>/SKILL.md と付属ファイル）として書き出す。
// 置き場所はアダプタが決める。付属ファイルのコピーは skill-files/assets.ts、内蔵スキルの付属ファイルは skill-files/bundled.ts。

import { lstat, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import type { SkillPayload } from '../protocol.ts';
import { t } from '../texts/index.ts';
import {
  ASSET_LIMITS,
  AssetBudget,
  copyAssets,
  planAssets,
  type AssetLimits,
  type AssetPlan,
} from './skill-files/assets.ts';
import { planBundledFiles, writeBundledFiles } from './skill-files/bundled.ts';
import { BackendError, isInside } from './types.ts';

/** Agent Skills 標準の name（英小文字・数字・ハイフン、64 文字以内、先頭末尾と連続のハイフン不可）。フォルダ名にもなる */
const SKILL_NAME = /^(?!.*--)[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** YAML の front matter つきの SKILL.md（JSON の文字列は YAML のダブルクォート文字列としてそのまま読める） */
export function skillMarkdown(skill: SkillPayload): string {
  return `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${skill.body}\n`;
}

function assertNames(skills: readonly SkillPayload[]): void {
  const invalid = skills.find((skill) => !SKILL_NAME.test(skill.name));
  if (invalid) throw new BackendError('bad_request', t('skillName', { name: invalid.name }));
  const names = skills.map((skill) => skill.name);
  const duplicate = names.find((name, index) => names.indexOf(name) !== index);
  if (duplicate !== undefined) throw new BackendError('bad_request', t('skillDuplicate', { name: duplicate }));
}

const unsafeDestination = (): BackendError => new BackendError('bad_request', t('skillDestination'));

async function existingEntry(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** root から dir までの既存部分がリンクを含まず、実体も root の中にあることを確かめる。 */
async function safeDestination(root: string, dir: string): Promise<string> {
  const trustedRoot = resolve(root);
  const destination = resolve(dir);
  const pathFromRoot = relative(trustedRoot, destination);
  if (pathFromRoot === '' || !isInside(destination, trustedRoot)) throw unsafeDestination();

  await mkdir(trustedRoot, { recursive: true });
  const physicalRoot = await realpath(trustedRoot);
  const parts = pathFromRoot.split(sep);
  let current = trustedRoot;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    let entry = await existingEntry(current);
    if (entry === null) {
      if (index === parts.length - 1) break;
      await mkdir(current);
      entry = await lstat(current);
    }
    if (entry.isSymbolicLink() || (index < parts.length - 1 && !entry.isDirectory())) {
      throw unsafeDestination();
    }
    if (!isInside(await realpath(current), physicalRoot)) throw unsafeDestination();
  }
  return destination;
}

/**
 * trustedRoot の中の dir を作り直して <dir>/<name>/ にスキルを書く。
 * root から dir までにリンクがあれば、外のフォルダを消したり書いたりしないよう bad_request にする。
 * 前回の内容（エージェントが書き換えたものを含む）は持ち越さない。
 * dir（ライブラリのフォルダ）のあるスキルは付属ファイルもコピーし、files（内蔵スキルの付属ファイル）も書く。
 * name・files のパスが不正・付属ファイルが上限超えなら
 * bad_request で、そのときは何も書かない（先に数えてから書く）。
 */
export async function writeSkills(
  dir: string,
  skills: readonly SkillPayload[],
  trustedRoot: string,
  limits: AssetLimits = ASSET_LIMITS,
): Promise<void> {
  assertNames(skills);
  const budget = new AssetBudget(limits);
  const planned: { skill: SkillPayload; assets: AssetPlan | null }[] = [];
  for (const skill of skills) {
    planned.push({ skill, assets: skill.dir === null ? null : await planAssets(skill.dir, skill.name, budget) });
    planBundledFiles(skill, budget);
  }
  const destination = await safeDestination(trustedRoot, dir);
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination);
  for (const { skill, assets } of planned) {
    const skillDir = join(destination, skill.name);
    await mkdir(skillDir);
    if (assets !== null) await copyAssets(assets, skillDir);
    await writeBundledFiles(skill, skillDir);
    // SKILL.md は最後に payload から書く（付属ファイルに同名のものがあっても payload が正）
    await writeFile(join(skillDir, 'SKILL.md'), skillMarkdown(skill), 'utf8');
  }
}
