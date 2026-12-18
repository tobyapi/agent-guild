import { useId, useRef } from 'react';
import type { ChangeEvent } from 'react';
import { EXPRESSION_BADGE } from '@/shared/lib/emote';
import { AVATAR_IMAGE_ACCEPT } from '@/shared/lib/image';
import type { Agent, ExpressionSlot } from '@/shared/types/domain';
import { Avatar, Button, Icon } from '@/shared/ui';
import { tEditor } from '../../../i18n/editor';
import { tExpressions } from '../../../i18n/expressions';
import { slotLabel } from './slots';
import styles from './ExpressionsPanel.module.css';

/** 表情の土台になる、保存済みの顔 */
export type Face = Pick<Agent, 'avatar' | 'name' | 'color'>;

/** 通常の表情: いまのアバターそのもの（ここでは変えない） */
export function NormalTile({ face }: { face: Face }) {
  const nameId = useId();
  return (
    <li className={styles.tile}>
      <div role="group" aria-labelledby={nameId} className={styles.tileBody}>
        <Avatar avatar={face.avatar} name={face.name} color={face.color} size="lg" />
        <p id={nameId} className={styles.slotName}>
          {tExpressions('slotNormal')}
        </p>
        <p className={styles.note}>{tExpressions('normalNote', { tab: tEditor('tabBasics') })}</p>
      </div>
    </li>
  );
}

export interface ExpressionTileProps {
  face: Face;
  slot: ExpressionSlot;
  /** その表情の画像（data URL）。なければ通常の顔に印を重ねて見せる */
  image: string | undefined;
  busy: boolean;
  onFile: (slot: ExpressionSlot, file: File) => void;
  onRemove: (slot: ExpressionSlot) => void;
}

/** 5つの表情の1つ: 画像を選ぶ・外す */
export function ExpressionTile({ face, slot, image, busy, onFile, onRemove }: ExpressionTileProps) {
  const nameId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onFile(slot, file);
  };
  return (
    <li className={styles.tile}>
      <div role="group" aria-labelledby={nameId} className={styles.tileBody}>
        {image ? (
          <span className={styles.face} aria-hidden="true">
            <img className={styles.image} src={image} alt="" />
          </span>
        ) : (
          <span className={styles.fallback} aria-hidden="true">
            <Avatar avatar={face.avatar} name={face.name} color={face.color} size="lg" />
            <span className={styles.badge}>{EXPRESSION_BADGE[slot]}</span>
          </span>
        )}
        <p id={nameId} className={styles.slotName}>
          {slotLabel(slot)}
        </p>
        {!image && <p className={styles.note}>{tExpressions('unset')}</p>}
        <div className={styles.tileActions}>
          <Button size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Icon name="image" />
            {busy ? tExpressions('saving') : tExpressions('choose')}
          </Button>
          {image && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRemove(slot)}>
              {tExpressions('remove')}
            </Button>
          )}
        </div>
        <input ref={fileRef} type="file" accept={AVATAR_IMAGE_ACCEPT} hidden onChange={handleFile} />
      </div>
    </li>
  );
}
