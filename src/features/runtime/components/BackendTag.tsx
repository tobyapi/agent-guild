import { Icon, Tag, VisuallyHidden } from '@/shared/ui';
import { useBackend } from '../hooks/useRuntime';
import { t } from '../i18n';
import { BACKEND_STATUS_TONES, backendStatusWord, backendTitle } from '../model/status';
import styles from './BackendTag.module.css';

export interface BackendTagProps {
  backendId: string;
  /**
   * 準備ができていないときに状態（色と言葉）を出す（既定は出す）。発言の見出しでは出さない:
   * 書いた時点の状態ではなく、過去の発言すべてに札が並んでしまうため（docs/ui-design.md §5.4）
   */
  showStatus?: boolean;
  /**
   * 準備ができていないとき、札を印（⚠）だけにする。幅の狭いサイドバーの行で使う: 名前の場所を残すため。
   * id・状態の言葉・案内はツールチップに、id と状態の言葉は読み上げにも出す（docs/ui-design.md §6.2）
   */
  compact?: boolean;
}

/**
 * バックエンドの線の札（色なし・等幅の id）。準備ができていなければ状態の言葉を続ける（docs/ui-design.md §6.2）。
 * 表示名と案内はツールチップに出す。
 */
export function BackendTag({ backendId, showStatus = true, compact = false }: BackendTagProps) {
  const backend = useBackend(backendId);
  if (!backend) return <Tag title={t('unknownBackend')}>{backendId}</Tag>;
  if (!showStatus) return <Tag title={backend.label}>{backend.id}</Tag>;
  if (compact && backend.status !== 'ready') {
    const word = `${backend.id} · ${backendStatusWord(backend.status, backend.setup)}`;
    return (
      <Tag tone={BACKEND_STATUS_TONES[backend.status]} title={`${word}\n${backendTitle(backend)}`}>
        <Icon name="alert" />
        <VisuallyHidden>{word}</VisuallyHidden>
      </Tag>
    );
  }
  return (
    <Tag tone={BACKEND_STATUS_TONES[backend.status]} title={backendTitle(backend)}>
      {backend.id}
      {backend.status !== 'ready' && (
        <span className={styles.word}>· {backendStatusWord(backend.status, backend.setup)}</span>
      )}
    </Tag>
  );
}
