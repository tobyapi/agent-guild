// 表情の画像を1つずつ差し替える・外す（その場で保存する。画像はアバターと同じく切り抜いてから保存する）
import { useState } from 'react';
import { checkAvatarImageFile } from '@/shared/lib/image';
import type { ExpressionSlot } from '@/shared/types/domain';
import { notifyError, notifyInfo, reportError } from '@/shared/ui';
import { setExpression } from '../../../expressionsStore';
import { tExpressions } from '../../../i18n/expressions';
import { slotLabel } from './slots';

export interface ExpressionEditing {
  /** 保存中の表情 */
  busySlot: ExpressionSlot | null;
  /** 切り抜き中の画像 */
  cropping: { slot: ExpressionSlot; file: File } | null;
  chooseFile: (slot: ExpressionSlot, file: File) => void;
  cancelCrop: () => void;
  confirmCrop: (image: string) => void;
  remove: (slot: ExpressionSlot) => void;
}

export function useExpressionEditing(agentId: string): ExpressionEditing {
  const [busySlot, setBusySlot] = useState<ExpressionSlot | null>(null);
  const [cropping, setCropping] = useState<ExpressionEditing['cropping']>(null);

  const save = async (slot: ExpressionSlot, image: string | null) => {
    setBusySlot(slot);
    try {
      await setExpression(agentId, slot, image);
      notifyInfo(tExpressions(image === null ? 'removed' : 'set', { slot: slotLabel(slot) }));
    } catch (error) {
      reportError(error);
    } finally {
      setBusySlot(null);
    }
  };

  return {
    busySlot,
    cropping,
    chooseFile: (slot, file) => {
      const problem = checkAvatarImageFile(file);
      if (problem) notifyError(problem);
      else setCropping({ slot, file });
    },
    cancelCrop: () => setCropping(null),
    confirmCrop: (image) => {
      if (!cropping) return;
      setCropping(null);
      void save(cropping.slot, image);
    },
    remove: (slot) => void save(slot, null),
  };
}
