// The dispatcher creates state for both agents and scratch tools. Check the layout on each
// access so newly created agents are protected too.
import { relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { realpathSync } from 'node:fs';
import { isInside, type RunRequest } from '../types.ts';

function canonicalForm(path: string): string {
  const normalized = resolve(path).normalize('NFC').toLowerCase();
  return normalized.replace(/^\/system\/volumes\/data(?=\/|$)/, '') || '/';
}

function temporaryHome(path: string, tree: boolean): boolean {
  // Background and legacy Codex sessions may still use a private home in the temp directory.
  const temp = canonicalForm(realpathSync(tmpdir()));
  if (tree && isInside(temp, path)) return true;
  return isInside(path, temp) && /^agent-guild-codex-[^/]+(?:\/|$)/.test(relative(temp, path));
}

/** A recursive grant also covers private directories below its target. */
export function managedMacPath(request: RunRequest, raw: string, tree = false): boolean {
  const path = canonicalForm(raw);
  const state = canonicalForm(request.stateDir);
  if (isInside(path, state) || (tree && isInside(state, path)) || temporaryHome(path, tree)) return true;
  const root = canonicalForm(request.dataRoot);
  return appStatePath(root, path, tree);
}

function appStatePath(root: string, path: string, tree: boolean): boolean {
  if (tree && isInside(root, path)) return true;
  const [collection, owner, dir] = relative(root, path).split(sep);
  if (collection !== 'agents' && collection !== 'tools') return false;
  return dir === 'state' || (tree && (!owner || !dir));
}
