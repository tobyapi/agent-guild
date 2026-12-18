// 記憶の手帳のスキーマ。
import type {
  MemoryCard,
  MemoryCardInput,
  MemoryCardPatch,
  MemoryChanged,
  MemoryClass,
  MemoryKind,
  MemoryLedger,
} from '../domain';
import { anyOf, arrayOf, boolean, nullable, number, objectOf, oneOf, string } from '../schema';
import type { Schema } from '../schema';

const kind = oneOf<MemoryKind>({ core: true, episode: true, board: true });
const memoryClass = oneOf<MemoryClass>({ scratch: true, note: true, lesson: true });

export const memoryCardSchema = {
  id: number,
  agentId: nullable(string),
  channelId: nullable(string),
  kind,
  class: memoryClass,
  importance: number,
  body: string,
  chars: number,
  createdAt: number,
  recallCount: number,
  lastRecalledAt: nullable(number),
  archivedAt: nullable(number),
} satisfies Schema<MemoryCard>;

export const memoryCardInputSchema = {
  agentId: nullable(string),
  channelId: nullable(string),
  kind,
  class: memoryClass,
  importance: number,
  body: string,
} satisfies Schema<MemoryCardInput>;

const scope = anyOf(
  objectOf({ type: oneOf({ global: true }) }),
  objectOf({ type: oneOf({ channel: true }), channelId: string }),
);

export const memoryCardPatchSchema = {
  body: nullable(string),
  kind: nullable(kind),
  class: nullable(memoryClass),
  importance: nullable(number),
  scope: nullable(scope),
  archived: nullable(boolean),
} satisfies Schema<MemoryCardPatch>;

export const memoryLedgerSchema = {
  cards: arrayOf(objectOf(memoryCardSchema)),
  coreLimit: number,
  episodeLimit: number,
  boardLimit: number,
  memoryFileChars: number,
  memoryFileLimit: number,
} satisfies Schema<MemoryLedger>;

export const memoryChangedSchema = {
  agentId: nullable(string),
  channelId: nullable(string),
} satisfies Schema<MemoryChanged>;
