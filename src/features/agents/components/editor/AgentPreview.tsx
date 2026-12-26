import { MemberAvatar } from '@/features/frames';
import { BackendTag, useBackend } from '@/features/runtime';
import type { Agent, Channel } from '@/shared/types/domain';
import { Badge } from '@/shared/ui';
import { tEditor } from '../../i18n/editor';
import { behaviorSummary } from '../../model/behavior';
import type { AgentDraft } from '../../model/draft';
import type { DraftUpdate } from '../../model/draftTypes';
import { modelPermissions } from '@/shared/lib/permissionPolicy';
import { leakRisk, permissionText, riskyGrants } from '../../model/permissions';
import { AuditionBooth } from './audition/AuditionBooth';
import { RecipeActions } from './recipe/RecipeActions';
import styles from './AgentPreview.module.css';

export interface AgentPreviewProps {
  draft: AgentDraft;
  update: DraftUpdate;
  /** 保存済みのエージェント（新規作成中は null） */
  agent: Agent | null;
  /** 今開いているチャンネル（複製の役割をここから選ぶ） */
  channel?: Pick<Channel, 'roles' | 'memberIds'> | null;
}

/** 編集ダイアログの左の欄: 身元のプレビュー・台本プレビュー・人格レシピ。入力するとすぐに変わる */
export function AgentPreview({ draft, update, agent, channel = null }: AgentPreviewProps) {
  return (
    <aside className={styles.preview} aria-label={tEditor('previewLabel')}>
      <Identity draft={draft} />
      <AuditionBooth draft={draft} />
      <RecipeActions draft={draft} update={update} agent={agent} channel={channel} />
    </aside>
  );
}

/** 身元: アバター・名前・バックエンド・担当・口調・振る舞いと、注意の札 */
function Identity({ draft }: { draft: AgentDraft }) {
  const name = draft.name.trim();
  // 注意の札は、エージェントの権限のうちこの AI で実際に使える操作について出す
  const backend = useBackend(draft.backend);
  const { permissions, explicitPermissions, optionValues, model, legacyPermissions } = draft;
  const usable = modelPermissions(permissions, backend, model, optionValues, legacyPermissions, explicitPermissions);
  const risky = riskyGrants(usable);
  const leaky = leakRisk(backend, usable) !== null;
  const behaviors = behaviorSummary(draft);
  return (
    <div className={styles.identity}>
      <MemberAvatar
        avatar={draft.avatar}
        name={name || tEditor('unnamedInitial')}
        color={draft.color}
        frame={draft.frame}
        size="lg"
        className={styles.avatar}
      />
      <div className={styles.nameSlot}>
        <p className={styles.name} data-placeholder={name ? undefined : ''}>
          {name || tEditor('namePlaceholder')}
        </p>
      </div>
      {draft.backend && (
        <div className={styles.badges}>
          <BackendTag backendId={draft.backend} />
        </div>
      )}
      {draft.role.trim() && <p className={styles.role}>{draft.role}</p>}
      {draft.tone.trim() && <p className={styles.tone}>{tEditor('toneLine', { tone: draft.tone })}</p>}
      {behaviors.length > 0 && (
        <div className={styles.badges} aria-label={tEditor('behaviorsLabel')}>
          {behaviors.map((label) => (
            <Badge key={label} tone="outline">
              {label}
            </Badge>
          ))}
        </div>
      )}
      {(risky.length > 0 || leaky) && (
        <div className={styles.badges}>
          {risky.map((key) => (
            <Badge key={key} tone="warning">
              {tEditor('permissionAllowed', { label: permissionText(key).label })}
            </Badge>
          ))}
          {leaky && <Badge tone="warning">{tEditor('leakRisk')}</Badge>}
        </div>
      )}
    </div>
  );
}
