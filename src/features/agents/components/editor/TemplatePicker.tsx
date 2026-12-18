import { useId } from 'react';
import type { KeyboardEvent } from 'react';
import { SelectField, SwitchField } from '@/shared/ui';
import type { AgentTemplate } from '@/shared/types/domain';
import { useTemplates } from '../../hooks/useAgents';
import { tEditor } from '../../i18n/editor';
import type { RoleFollow } from '../../model/draft';
import { presetsFor } from '../../model/presets';
import type { AgentPreset } from '../../model/presets';
import { AccentMark } from '../AccentMark';
import { EditorSection } from './EditorSection';
import styles from './Editor.module.css';

export interface TemplatePickerProps {
  editing: boolean;
  templateId: string | null;
  /** 入力した内容を、選んだテンプレートの値で置き換えた（その旨を出す） */
  replaced: boolean;
  onTemplate: (template: AgentTemplate) => void;
  onPreset: (preset: AgentPreset) => void;
  /** 編集中に役割を変えたとき、担当と得意分野も新しい役割に合わせるかの問い（尋ねないときは null） */
  roleFollow?: RoleFollow | null;
  /** いま担当と得意分野を新しい役割の初期値に合わせているか */
  roleTextsFollowed?: boolean;
  onRoleTexts?: (on: boolean) => void;
}

const STEPS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

interface RoleTextsSwitchProps {
  follow: RoleFollow;
  checked: boolean;
  onChange: (on: boolean) => void;
}

/** 役割を変えたあとの「担当と得意分野も合わせる」。オフのまま（書いてある文面を保つ）が既定 */
function RoleTextsSwitch({ follow, checked, onChange }: RoleTextsSwitchProps) {
  const { label, defaults } = follow.template;
  const role = defaults.role.trim();
  const expertise = defaults.expertise.trim();
  return (
    <SwitchField
      label={tEditor('roleTextsLabel', { label })}
      hint={expertise ? tEditor('roleTextsHint', { role, expertise }) : tEditor('roleTextsHintBlank', { role })}
      checked={checked}
      onChange={onChange}
    />
  );
}

/** 作成・編集共通の役割カード（docs/ui-design.md §5.9）と、作成時の人格の書き出し例。 */
export function TemplatePicker({
  templateId,
  replaced,
  onTemplate,
  onPreset,
  editing,
  roleFollow = null,
  roleTextsFollowed = false,
  onRoleTexts,
}: TemplatePickerProps) {
  const templates = useTemplates();
  const questionId = useId();
  if (templates.length === 0) return null;
  const presets = presetsFor(templateId);
  const checkedIndex = templates.findIndex((template) => template.id === templateId);
  // 矢印キーで隣のカードへ移って選ぶ（ラジオグループのキーボード操作）
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = STEPS[event.key];
    const next = step === undefined ? undefined : templates[(index + step + templates.length) % templates.length];
    if (!next) return;
    event.preventDefault();
    onTemplate(next);
    const cards = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    cards?.[(index + (step ?? 0) + templates.length) % templates.length]?.focus();
  };
  const pickPreset = (id: string) => {
    const preset = presets.find((candidate) => candidate.id === id);
    if (preset) onPreset(preset);
  };
  return (
    <EditorSection title={tEditor('roleSection')}>
      <p id={questionId} className={styles.question}>
        {tEditor('roleQuestion')}
      </p>
      <p className={styles.help}>{tEditor('roleHelp')}</p>
      <div className={styles.templates} role="radiogroup" aria-labelledby={questionId}>
        {templates.map((template, index) => (
          <button
            key={template.id}
            type="button"
            role="radio"
            className={styles.template}
            aria-checked={index === checkedIndex}
            tabIndex={index === checkedIndex || (checkedIndex < 0 && index === 0) ? 0 : -1}
            onClick={() => onTemplate(template)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            <span className={styles.templateMark}>
              <AccentMark accent={template.accent} />
            </span>
            <b className={styles.templateName}>{template.label}</b>
            <span className={styles.templateDescription}>{template.description}</span>
          </button>
        ))}
      </div>
      {replaced && <p className={styles.help}>{tEditor('templateReplaced')}</p>}
      {editing && roleFollow && onRoleTexts && (
        <RoleTextsSwitch follow={roleFollow} checked={roleTextsFollowed} onChange={onRoleTexts} />
      )}
      {!editing && presets.length > 0 && (
        <SelectField
          label={tEditor('personaExampleLabel')}
          optional
          value=""
          onChange={pickPreset}
          hint={tEditor('personaExampleHint')}
        >
          <option value="">{tEditor('personaExamplePlaceholder')}</option>
          {presets.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {tEditor('personaExampleOption', { title: preset.title, name: preset.values.name })}
            </option>
          ))}
        </SelectField>
      )}
    </EditorSection>
  );
}
