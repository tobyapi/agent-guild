// 受信した JSON オブジェクトを RunnerRequest として検証する。未知のフィールドは捨てる。
// 未知の type・不正な要求は理由つきで返す（id があれば Dispatcher が bad_request を返し、なければ記録だけする）。

import type { RunRequest } from './backends/types.ts';
import { decodeBackground } from './backgrounds/decoder.ts';
import { decodeTheme } from './themes/decoder.ts';
import { decodeImage } from './image-request-decoder.ts';
import { LANGUAGES, parseLanguage } from './i18n.ts';
import { isJsonObject, type JsonObject } from './line-parser.ts';
import { RUN_TIMEOUT_MINUTES } from './protocol-requests.ts';
import type { ImagePayload, PermissionKey, Permissions, RunnerRequest } from './protocol.ts';
import { decodeSkills } from './skill-payload-decoder.ts';

export type DecodeResult = { ok: true; request: RunnerRequest } | { ok: false; id: string | null; message: string };

const RUN_STRING_FIELDS = [
  'backend',
  'dataRoot',
  'workspace',
  'stateDir',
  'systemPrompt',
  'prompt',
  'intent',
  'model',
] as const;
const PERMISSION_KEYS = [
  'webSearch',
  'webFetch',
  'readFiles',
  'readAnywhere',
  'writeFiles',
  'writeAnywhere',
  'runCommands',
  'skills',
] as const satisfies readonly PermissionKey[];
const IMAGE_FIELDS = ['path', 'mediaType'] as const;

const isString = (field: unknown): field is string => typeof field === 'string';
const isRunTimeout = (value: unknown): value is RunRequest['timeoutMinutes'] =>
  value === undefined || RUN_TIMEOUT_MINUTES.some((minutes) => minutes === value);
const isBoolean = (field: unknown): field is boolean => typeof field === 'boolean';

function hasFields<K extends string, V>(
  value: JsonObject,
  keys: readonly K[],
  guard: (field: unknown) => field is V,
): value is JsonObject & Record<K, V> {
  return keys.every((key) => guard(value[key]));
}

const reject = (id: string | null, message: string): DecodeResult => ({ ok: false, id, message });

/** 要求の id（空でない文字列）。なければ null */
const idOf = (value: JsonObject): string | null => (isString(value.id) && value.id !== '' ? value.id : null);

export function decodeRequest(value: JsonObject): DecodeResult {
  const id = idOf(value);
  const special = decodeSpecial(value, id);
  if (special) return special;
  switch (value.type) {
    case 'run':
      return decodeRun(value, id);
    case 'image':
      return decodeImage(value, id);
    case 'apiKey':
      return decodeApiKey(value, id);
    case 'login':
      return decodeLogin(value, id);
    case 'cancel':
      return decodeCancel(id);
    case 'probe':
      return id === null ? reject(null, 'probe requires an id') : { ok: true, request: { type: 'probe', id } };
    case 'setLanguage':
      return decodeSetLanguage(value, id);
    case 'shutdown':
      return { ok: true, request: { type: 'shutdown' } };
    default:
      return reject(id, isString(value.type) ? `未知の type です: ${value.type}` : 'type（文字列）がありません');
  }
}

function decodeCancel(id: string | null): DecodeResult {
  return id === null
    ? reject(null, 'cancel には id（文字列）が必要です')
    : { ok: true, request: { type: 'cancel', id } };
}

function decodeBackendAuthMode(value: JsonObject, id: string | null): DecodeResult {
  if (
    id === null ||
    !['claude', 'codex'].includes(String(value.backend)) ||
    !['desktop', 'api'].includes(String(value.mode))
  ) {
    return reject(id, 'Invalid backend authentication mode');
  }
  return {
    ok: true,
    request: { type: 'backendAuthMode', id, backend: value.backend as string, mode: value.mode as 'desktop' | 'api' },
  };
}

/** id も返事もない要求。知らない言語は不正（id がなければ記録だけ） */
function decodeSetLanguage(value: JsonObject, id: string | null): DecodeResult {
  const language = parseLanguage(value.language);
  if (language === null)
    return reject(id, `setLanguage の language は ${LANGUAGES.join(' / ')} のどれかである必要があります`);
  return { ok: true, request: { type: 'setLanguage', language } };
}

function decodeLogin(value: JsonObject, id: string | null): DecodeResult {
  if (id === null) return reject(null, 'login には id（文字列）が必要です');
  if (!isString(value.backend)) return reject(id, 'login の backend は文字列である必要があります');
  return { ok: true, request: { type: 'login', id, backend: value.backend } };
}

function decodeRun(value: JsonObject, id: string | null): DecodeResult {
  if (id === null) return reject(null, 'run には id（文字列）が必要です');
  if (!hasFields(value, RUN_STRING_FIELDS, isString)) {
    const invalid = RUN_STRING_FIELDS.filter((key) => !isString(value[key]));
    return reject(id, `run の ${invalid.join('・')} は文字列である必要があります`);
  }
  const permissions = decodePermissions(value.permissions);
  const skills = decodeSkills(value.skills);
  const images = decodeImages(value.images);
  const readableDirs = decodeStrings(value.readableDirs);
  if (permissions === null)
    return reject(id, `run の permissions には真偽値の ${PERMISSION_KEYS.join('・')} が必要です`);
  if (skills === null) {
    return reject(
      id,
      'run の skills は name・description・body（文字列）と dir（文字列か null）を持つ要素の配列である必要があります',
    );
  }
  if (images === null)
    return reject(id, 'run の images は path・mediaType（文字列）を持つ要素の配列である必要があります');
  if (readableDirs === null) return reject(id, 'run の readableDirs は文字列の配列である必要があります');
  if (!isJsonObject(value.options)) return reject(id, 'run の options はオブジェクトである必要があります');
  const timeoutMinutes = value.timeoutMinutes;
  if (!isRunTimeout(timeoutMinutes)) return reject(id, 'Invalid run timeoutMinutes');
  const request: RunRequest = {
    type: 'run',
    id,
    backend: value.backend,
    dataRoot: value.dataRoot,
    workspace: value.workspace,
    stateDir: value.stateDir,
    ...(value.prepareWorkspace === true && { prepareWorkspace: true }),
    ...(timeoutMinutes !== undefined && { timeoutMinutes }),
    readableDirs,
    systemPrompt: value.systemPrompt,
    prompt: value.prompt,
    intent: value.intent,
    model: value.model,
    permissions,
    skills,
    images,
    options: value.options,
  };
  return { ok: true, request };
}

function decodePermissions(value: unknown): Permissions | null {
  if (!isJsonObject(value) || !hasFields(value, PERMISSION_KEYS, isBoolean)) return null;
  const { webSearch, webFetch, readFiles, readAnywhere, writeFiles, writeAnywhere, runCommands, skills } = value;
  return { webSearch, webFetch, readFiles, readAnywhere, writeFiles, writeAnywhere, runCommands, skills };
}

function decodeImages(value: unknown): ImagePayload[] | null {
  if (!Array.isArray(value)) return null;
  const images: unknown[] = value;
  const valid = images.filter(
    (image): image is JsonObject & Record<(typeof IMAGE_FIELDS)[number], string> =>
      isJsonObject(image) && hasFields(image, IMAGE_FIELDS, isString),
  );
  if (valid.length !== images.length) return null;
  return valid.map(({ path, mediaType }) => ({ path, mediaType }));
}

function decodeStrings(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const items: unknown[] = value;
  return items.every(isString) ? items : null;
}

/** API キーを保存できるバックエンド ID の形（資格情報の名前になる。保存できるバックエンドかは Dispatcher が確かめる） */
const BACKEND_ID = /^[a-z][a-z0-9-]{0,31}$/;

function decodeApiKey(value: JsonObject, id: string | null): DecodeResult {
  if (
    id === null ||
    !isString(value.backend) ||
    !BACKEND_ID.test(value.backend) ||
    (value.action !== 'status' && value.action !== 'set' && value.action !== 'delete') ||
    (value.action === 'set' && typeof value.key !== 'string')
  )
    return reject(id, 'Invalid API key request');
  return {
    ok: true,
    request: {
      type: 'apiKey',
      id,
      backend: value.backend,
      action: value.action,
      ...(value.action === 'set' ? { key: value.key as string } : {}),
    },
  };
}

function decodeSpecial(value: JsonObject, id: string | null): DecodeResult | undefined {
  if (value.type === 'approvalResponse') {
    const { requestId, decision } = value;
    if (!id || typeof requestId !== 'string' || !requestId || (decision !== 'approved' && decision !== 'denied'))
      return reject(null, 'Invalid approval response');
    return { ok: true, request: { type: 'approvalResponse', id, requestId, decision } };
  }
  if (value.type === 'backendAuthMode') return decodeBackendAuthMode(value, id);
  if (value.type === 'theme') return decodeTheme(value, id);
  if (value.type === 'background' || value.type === 'backgroundCancel') return decodeBackground(value, id);
  return undefined;
}
