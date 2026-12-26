import { useId, useRef } from 'react';
import type { ChangeEvent } from 'react';
import { roleNameIn } from '@/shared/lib/channelRoles';
import type { Agent, Channel } from '@/shared/types/domain';
import { Button, FormAlert, Icon, notifyInfo } from '@/shared/ui';
import { tRecipe } from '../../../i18n/recipe';
import type { AgentDraft, DraftUpdate } from '../../../model/draftTypes';
import { useTemplates } from '../../../hooks/useAgents';
import { openAgentDuplicate } from '../../../store';
import { useRecipeFile } from './useRecipeFile';
import styles from './RecipeActions.module.css';

export interface RecipeActionsProps {
  draft: AgentDraft;
  update: DraftUpdate;
  /** 保存済みのエージェント（新規作成中は null。複製は保存済みのときだけ） */
  agent: Agent | null;
  /** 今開いているチャンネル（複製の役割は、ここでのその人の役割にする） */
  channel?: Pick<Channel, 'roles' | 'memberIds'> | null;
}

/** 人格レシピ: いまの人格と見た目を書き出す・ファイルから当てはめる・複製して新しいエージェントにする */
export function RecipeActions({ draft, update, agent, channel = null }: RecipeActionsProps) {
  const headingId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const recipe = useRecipeFile(draft, update);
  const templates = useTemplates();

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void recipe.importFile(file);
  };
  const duplicate = (source: Agent) => {
    const role = channel?.memberIds.includes(source.id) ? roleNameIn(channel, source, templates) : null;
    openAgentDuplicate(draft, role);
    notifyInfo(tRecipe('duplicating', { name: source.name }));
  };

  return (
    <section className={styles.recipe} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.heading}>
        {tRecipe('heading')}
      </h3>
      <p className={styles.hint}>{tRecipe('hint')}</p>
      <div className={styles.actions}>
        <Button variant="ghost" size="sm" disabled={recipe.exporting} onClick={() => void recipe.exportRecipe()}>
          <Icon name="download" />
          {recipe.exporting ? tRecipe('exporting') : tRecipe('export')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" />
          {tRecipe('import')}
        </Button>
        {agent && (
          <Button variant="ghost" size="sm" onClick={() => duplicate(agent)}>
            <Icon name="copy" />
            {tRecipe('duplicate')}
          </Button>
        )}
      </div>
      <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={handleFile} />
      {recipe.problem && <FormAlert>{recipe.problem}</FormAlert>}
    </section>
  );
}
