import { currentLanguage } from '@/shared/i18n';
import type { SourceRect } from '@/shared/lib/crop';
import { loadAvatarImage, renderAvatarImage } from '@/shared/lib/image';
import type { Language } from '@/shared/types/domain';
import { renderGalleryMascot } from './galleryMascot';

const GALLERY_LOCALE_PATHS: Record<Language, string> = {
  ja: '/ja',
  en: '',
  'zh-Hans': '/zh-CN',
  'zh-Hant': '/zh-TW',
  ko: '/ko',
};
const MEDIA_ROOT = 'https://media.genderswapai.com/public-media/v1';
const SOURCE_HEIGHT = 1600;
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

export function avatarGalleryUrl(): string {
  return `https://genderswapai.com${GALLERY_LOCALE_PATHS[currentLanguage()]}/ai-gijinka`;
}

export interface AvatarPreset {
  id: string;
  name: string;
  /** 配信元の原画の版。切り抜き座標もこの版に合わせる。 */
  revision: string;
  crop: SourceRect;
}

/** 図鑑の掲載順。元画像（高さ1600px）の顔と髪飾りを収める範囲。 */
export const AVATAR_PRESETS = [
  { id: 'deepseek', name: 'DeepSeek', revision: '01118f72855658b19ce3', crop: { sx: 260, sy: 23, size: 380 } },
  { id: 'gpt', name: 'ChatGPT / GPT', revision: '538f92adde0a7b8f9bf9', crop: { sx: 253, sy: 0, size: 375 } },
  { id: 'claude', name: 'Claude', revision: '7addb91e6730102ed311', crop: { sx: 312, sy: 0, size: 290 } },
  { id: 'grok', name: 'Grok', revision: '0e6c0736bbdc44ac7840', crop: { sx: 363, sy: 157, size: 340 } },
  { id: 'gemini', name: 'Gemini', revision: '9a90bc82aac351030400', crop: { sx: 265, sy: 56, size: 366 } },
  { id: 'kimi', name: 'Kimi', revision: 'd31f116fba0fd7d5aa54', crop: { sx: 310, sy: 53, size: 345 } },
  { id: 'glm', name: 'GLM', revision: '8f1bb272802c7188fbdf', crop: { sx: 283, sy: 64, size: 368 } },
  { id: 'qwen', name: 'Qwen', revision: '53bf3744fe82c914e97c', crop: { sx: 285, sy: 41, size: 342 } },
  { id: 'seed', name: 'Seed / Doubao', revision: '16195449d325b71afa78', crop: { sx: 267, sy: 51, size: 330 } },
  { id: 'minimax', name: 'MiniMax', revision: 'fd70b3c656adf4e24b3c', crop: { sx: 229, sy: 33, size: 358 } },
  { id: 'llama', name: 'Llama', revision: '1ef65ad73940cd062b10', crop: { sx: 261, sy: 7, size: 374 } },
  { id: 'mistral', name: 'Mistral', revision: '78b3f7f2617e0020fc6d', crop: { sx: 264, sy: 24, size: 376 } },
  { id: 'perplexity', name: 'Perplexity', revision: '9b110c5ecf9140f6f7b2', crop: { sx: 335, sy: 155, size: 300 } },
  { id: 'wenxin', name: 'ERNIE / 文心', revision: 'df3191449e7f7792d629', crop: { sx: 302, sy: 122, size: 342 } },
  { id: 'jev', name: 'JEV', revision: 'a792dd553a2be05b7821', crop: { sx: 277, sy: 35, size: 347 } },
] as const satisfies readonly AvatarPreset[];

export type AvatarPresetId = (typeof AVATAR_PRESETS)[number]['id'];

async function loadPresetBitmap(preset: AvatarPreset, signal: AbortSignal): Promise<ImageBitmap> {
  const response = await fetch(`${MEDIA_ROOT}/${preset.revision}/images/ai-gijinka/${preset.id}.webp`, {
    signal,
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok || Number(response.headers.get('content-length')) > MAX_SOURCE_BYTES) {
    throw new Error('図鑑の画像を取得できませんでした');
  }
  const blob = await response.blob();
  if (blob.size > MAX_SOURCE_BYTES) throw new Error('図鑑の画像が大きすぎます');
  return loadAvatarImage(new File([blob], `${preset.id}.webp`, { type: blob.type }));
}

export async function loadPresetAvatar(preset: AvatarPreset, signal: AbortSignal): Promise<string> {
  const bitmap = await loadPresetBitmap(preset, signal);
  try {
    signal.throwIfAborted();
    const scale = bitmap.height / SOURCE_HEIGHT;
    const size = Math.min(preset.crop.size * scale, bitmap.width, bitmap.height);
    return renderAvatarImage(bitmap, {
      sx: Math.min(preset.crop.sx * scale, bitmap.width - size),
      sy: Math.min(preset.crop.sy * scale, bitmap.height - size),
      size,
    });
  } finally {
    bitmap.close();
  }
}

export async function loadPresetMascot(preset: AvatarPreset, signal: AbortSignal): Promise<string> {
  const bitmap = await loadPresetBitmap(preset, signal);
  try {
    signal.throwIfAborted();
    return renderGalleryMascot(bitmap, preset.id);
  } finally {
    bitmap.close();
  }
}
