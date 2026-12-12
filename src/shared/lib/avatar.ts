// アバターは「絵文字などの短い文字」か「data:image/... の画像」のどちらか（domain.ts の Agent.avatar）。
import { textLength } from './validation';
import { t } from './i18n';

const IMAGE_HEADER = /^data:image\/(?:png|jpeg|gif|webp);base64,/i;
const IMAGE_AVATAR = new RegExp(IMAGE_HEADER.source + '[a-z0-9+/=]+$', 'i');
const imageChecks = new Map<string, boolean>();
const MAX_CACHED_CHARS = 8 * 1024 * 1024;
let cachedChars = 0;

/** 絵文字のアバターの長さの上限（ZWJ でつないだ絵文字も入るように少し広め） */
export const EMOJI_AVATAR_MAX = 16;

/** 表示してよい画像アバターか（ラスター画像の data URL だけを許す） */
export function isImageAvatar(avatar: string): boolean {
  if (!IMAGE_HEADER.test(avatar)) return false;
  const cached = imageChecks.get(avatar);
  if (cached !== undefined) return cached;
  const valid = IMAGE_AVATAR.test(avatar);
  if (avatar.length > MAX_CACHED_CHARS) return valid;
  if (imageChecks.size >= 32 || cachedChars + avatar.length > MAX_CACHED_CHARS) {
    imageChecks.clear();
    cachedChars = 0;
  }
  imageChecks.set(avatar, valid);
  cachedChars += avatar.length;
  return valid;
}

/** アバターの問題（なければ null） */
export function checkAvatar(avatar: string): string | null {
  if (isImageAvatar(avatar)) return null;
  return textLength(avatar.trim()) > EMOJI_AVATAR_MAX ? t('avatarTooLong') : null;
}

/** アバターが空のときに代わりに出す1文字 */
export function avatarFallback(name: string): string {
  return Array.from(name.trim())[0] ?? '?';
}
