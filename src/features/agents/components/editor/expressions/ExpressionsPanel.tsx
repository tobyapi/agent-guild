import type { Agent } from '@/shared/types/domain';
import { AvatarCropDialog } from '@/shared/ui';
import { useAgentExpressions } from '../../../hooks/useExpressions';
import { tExpressions } from '../../../i18n/expressions';
import { EditorSection } from '../EditorSection';
import { ExpressionGenerator } from './ExpressionGenerator';
import { ExpressionTile, NormalTile } from './ExpressionTile';
import { EXPRESSION_SLOTS } from './slots';
import { useExpressionEditing } from './useExpressionEditing';
import styles from './ExpressionsPanel.module.css';

/**
 * 表情タブ: 通常の顔（アバター）と5つの表情の画像。選んだ画像はその場で保存する（フォームの保存とは別）。
 * メッセージのアバターとマスコットが、気分や作業のようすに合わせてここの表情を使う
 */
export function ExpressionsPanel({ agent }: { agent: Agent }) {
  const expressions = useAgentExpressions(agent.id);
  const editing = useExpressionEditing(agent.id);
  const hasImages = EXPRESSION_SLOTS.some((slot) => expressions[slot] !== undefined);
  return (
    <EditorSection title={tExpressions('heading')} description={tExpressions('lead')}>
      <ul className={styles.grid} aria-label={tExpressions('slotsLabel')}>
        <NormalTile face={agent} />
        {EXPRESSION_SLOTS.map((slot) => (
          <ExpressionTile
            key={slot}
            face={agent}
            slot={slot}
            image={expressions[slot]}
            busy={editing.busySlot === slot}
            onFile={editing.chooseFile}
            onRemove={editing.remove}
          />
        ))}
      </ul>
      <p className={styles.note}>{tExpressions('fallbackNote')}</p>
      <ExpressionGenerator agentId={agent.id} hasImages={hasImages} />
      {editing.cropping && (
        <AvatarCropDialog
          file={editing.cropping.file}
          human={false}
          onCancel={editing.cancelCrop}
          onConfirm={editing.confirmCrop}
        />
      )}
    </EditorSection>
  );
}
