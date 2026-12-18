import { setExpressiveness, useExpressiveness } from '@/features/runtime';
import type { Expressiveness } from '@/shared/types/domain';
import { RadioGroup, reportError } from '@/shared/ui';
import type { RadioOption } from '@/shared/ui';
import { t } from '../i18n';
import styles from './SettingsDialog.module.css';

function options(): RadioOption<Expressiveness>[] {
  return [
    { value: 'quiet', label: t('expressivenessQuiet'), description: t('expressivenessQuietHint') },
    { value: 'standard', label: t('expressivenessStandard'), description: t('expressivenessStandardHint') },
    { value: 'rich', label: t('expressivenessRich'), description: t('expressivenessRichHint') },
  ];
}

/**
 * 表現の豊かさ（全体設定）: エージェントの書き方（装飾・気持ちの表現）と、画面の動き・固有の音色の両方に効く。
 * 選ぶとすぐ保存する。保存できなければ選ぶ前の値に戻り（runtime が戻す）、失敗を知らせる。
 */
export function ExpressivenessSection() {
  const level = useExpressiveness();
  const choose = (next: Expressiveness) => {
    setExpressiveness(next).catch(reportError);
  };
  return (
    <>
      <RadioGroup legend={t('expressivenessLabel')} value={level} options={options()} onChange={choose} />
      <p className={styles.help}>{t('expressivenessHint')}</p>
    </>
  );
}
