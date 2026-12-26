import { useId, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { SkillManager } from '@/features/skills';
import { Dialog, FormAlert } from '@/shared/ui';
import type { Agent, Channel } from '@/shared/types/domain';
import { tEditor } from '../i18n/editor';
import { useAgentDraft } from '../hooks/useAgentDraft';
import { useAgentSave } from '../hooks/useAgentSave';
import { useEditorTarget } from '../hooks/useAgents';
import { closeAgentEditor } from '../store';
import type { EditorTarget } from '../store';
import { AgentPreview } from './editor/AgentPreview';
import { AgentEditorPanels } from './editor/AgentEditorPanels';
import { editorErrorsByTab } from './editor/AgentEditorPanels';
import { AgentEditorPanel, AgentEditorTabs } from './editor/AgentEditorTabs';
import type { EditorTab } from './editor/AgentEditorTabs';
import { EditorFooter } from './editor/EditorFooter';
import { ExpressionsPanel } from './editor/expressions/ExpressionsPanel';
import styles from './AgentEditorDialog.module.css';

type ChannelChoiceSource = ReadonlyArray<Pick<Channel, 'id' | 'name' | 'memberIds'>>;

export interface AgentEditorDialogProps {
  /** 自発活動の投稿先の候補（チャンネルは channels feature が持つので、組み立て役から渡す） */
  channels: ChannelChoiceSource;
  /** 今開いているチャンネル（複製するときの役割は、ここでのその人の役割） */
  activeChannel?: Pick<Channel, 'roles' | 'memberIds'> | null;
  /** スキルライブラリが未設定のとき、設定の「スキルのフォルダ」を開く（設定は settings feature が持つ） */
  onOpenSkillLibrarySettings: () => void;
  onOpenConnection?: (id: string) => void;
  /** 保存済みのエージェントの足元に足す補助操作（例: Gemini の自分だけ検索。持ち主の feature から渡す） */
  extraActions?: (agent: Agent) => ReactNode;
}

/** エージェントの作成・編集ダイアログ。対象は agents のストア（openAgentCreator / openAgentEditor）で決まる */
export function AgentEditorDialog(props: AgentEditorDialogProps) {
  const target = useEditorTarget();
  if (!target) return null;
  return <AgentEditor key={editorKey(target)} target={target} {...props} />;
}

/** 対象が変わったら作り直す（下書きを初めから作る）。レシピから開いた作成は、レシピの名前でも見分ける */
function editorKey(target: EditorTarget): string {
  if (target.mode === 'edit') return target.agentId;
  return `new-${target.templateId ?? ''}-${target.headTag ?? ''}-${target.recipe?.name ?? ''}`;
}

function AgentEditor({ target, ...props }: AgentEditorDialogProps & { target: EditorTarget }) {
  const state = useAgentDraft(target);
  const { agent, draft } = state;
  const save = useAgentSave(agent, draft);
  const formId = useId();
  const tabsId = useId();
  const [submitAttempt, setSubmitAttempt] = useState(0);
  const [selection, setSelection] = useState<{ tab: EditorTab; submitAttempt: number }>({
    tab: 'basics',
    submitAttempt: 0,
  });
  const errorTabs = editorErrorsByTab(save.errors, save.optionErrors);
  const firstErrorTab = errorTabs[0];
  if (selection.submitAttempt !== submitAttempt && firstErrorTab) {
    setSelection({ tab: firstErrorTab, submitAttempt });
  }
  const selected = selection.submitAttempt === submitAttempt ? selection.tab : (firstErrorTab ?? selection.tab);
  return (
    <Dialog
      size="lg"
      title={agent ? tEditor('editTitle', { name: agent.name }) : tEditor('newTitle')}
      description={agent ? undefined : tEditor('newDescription')}
      onClose={closeAgentEditor}
      footer={<EditorFooter agent={agent} formId={formId} saving={save.saving} extraActions={props.extraActions} />}
    >
      <div className={styles.layout}>
        <AgentPreview draft={draft} update={state.update} agent={agent} channel={props.activeChannel} />
        <div className={styles.main}>
          <AgentEditorTabs
            id={tabsId}
            errorTabs={errorTabs}
            editing={agent !== null}
            tabsLabel={agent?.name ?? tEditor('newTitle')}
            selected={selected}
            onSelect={(tab) => setSelection({ tab, submitAttempt })}
          />
          <form
            id={formId}
            className={styles.form}
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              setSubmitAttempt((attempt) => attempt + 1);
              save.onSubmit(event);
            }}
            noValidate
          >
            {save.formError && <FormAlert>{save.formError}</FormAlert>}
            <AgentEditorPanels
              onOpenConnection={props.onOpenConnection}
              state={state}
              save={save}
              channels={props.channels}
              selected={selected}
              id={tabsId}
            />
          </form>
          {agent && (
            <>
              <AgentEditorPanel id={tabsId} tab="skills" selected={selected}>
                <SkillManager
                  agentId={agent.id}
                  defaultOpen={agent.consultable}
                  onOpenLibrarySettings={props.onOpenSkillLibrarySettings}
                />
              </AgentEditorPanel>
              <AgentEditorPanel id={tabsId} tab="expressions" selected={selected}>
                <ExpressionsPanel agent={agent} />
              </AgentEditorPanel>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
