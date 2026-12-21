import { quotaSectionTitle } from '@/features/runtime';
import { SkillLibrarySection } from '@/features/skills';
import { t } from '../i18n';
import type { SettingsSection } from '../store';
import { GlobalInstructionsSection } from './GlobalInstructionsSection';
import { RunLimitsSection } from './RunLimitsSection';
import { SettingsSection as Section } from './SettingsSection';
import { UsageSection } from './UsageSection';

/** AI の動作: 実行の上限・全エージェント共通の指示・使用量と残量・スキルのフォルダ */
export function AiSettings({ focus }: { focus: SettingsSection | null }) {
  return (
    <>
      <Section title={t('runLimitsTitle')}>
        <RunLimitsSection />
      </Section>
      <Section title={t('globalInstructionsTitle')}>
        <GlobalInstructionsSection />
      </Section>
      <Section title={quotaSectionTitle()} id="usage" focus={focus}>
        <UsageSection />
      </Section>
      <Section title={t('sectionSkillLibrary')} id="skillLibrary" focus={focus}>
        <SkillLibrarySection />
      </Section>
    </>
  );
}
