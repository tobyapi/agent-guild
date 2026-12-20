import { useId, useState, useSyncExternalStore } from 'react';
import { useActiveAgents } from '@/features/agents';
import { GuildForm, guildSectionTitle } from '@/features/guild';
import { ProfileForm } from '@/features/profile';
import { SkillLibrarySection } from '@/features/skills';
import { SoundSection, soundSectionTitle } from '@/features/sounds';
import { UpdateSection } from '@/features/update';
import { Button, Dialog } from '@/shared/ui';
import { t } from '../i18n';
import { tAppearance } from '../i18n/appearance';
import { tWorktreeHome } from '../i18n/worktreeHome';
import { closeSettings, useSettingsStore, type SettingsSection } from '../store';
import { AppearanceSection } from './AppearanceSection';
import { BackendsSection } from './BackendsSection';
import { ExpressivenessSection } from './ExpressivenessSection';
import { GalleryLicensesSection } from './GalleryLicensesSection';
import { GlobalInstructionsSection } from './GlobalInstructionsSection';
import { LanguageSection } from './LanguageSection';
import { RunLimitsSection } from './RunLimitsSection';
import { SettingsSection as Section } from './SettingsSection';
import { StorageSection } from './StorageSection';
import { WorktreeHomeSection } from './WorktreeHomeSection';
import styles from './SettingsDialog.module.css';

const groups = ['personal', 'display', 'connections', 'ai', 'app'] as const;
type Group = (typeof groups)[number];
const groupLabels = {
  personal: 'groupPersonal',
  display: 'groupDisplay',
  connections: 'sectionBackends',
  ai: 'groupAi',
  app: 'groupApp',
} as const;

/** 設定ダイアログ: ギルド・プロフィール・言語・表現の豊かさ・外観・通知・バックエンド・スキルのフォルダ・データの保存先・作業用フォルダの置き場・アプリの更新 */
export function SettingsDialog() {
  const open = useSettingsStore((state) => state.open);
  const focus = useSettingsStore((state) => state.focus);
  const backendId = useSettingsStore((state) => state.backendId);
  if (!open) return null;
  return <SettingsContent key={backendId ?? focus ?? 'default'} focus={focus} backendId={backendId} />;
}

function SettingsContent({ focus, backendId }: { focus: SettingsSection | null; backendId: string | null }) {
  const [selected, setSelected] = useState<Group>(
    focus ? ({ skillLibrary: 'ai', update: 'app', connections: 'connections' } as const)[focus] : 'personal',
  );
  const id = useId();
  return (
    <Dialog
      title={t('settingsTitle')}
      size="lg"
      onClose={closeSettings}
      footer={<Button onClick={closeSettings}>{t('close')}</Button>}
    >
      <div className={styles.layout}>
        <GroupNavigation selected={selected} onSelect={setSelected} id={id} />
        {groups.map((group) => (
          <div
            key={group}
            role="tabpanel"
            id={`${id}-${group}-panel`}
            aria-labelledby={`${id}-${group}-tab`}
            hidden={selected !== group}
            tabIndex={0}
            className={styles.panel}
          >
            {group === 'personal' && (
              <>
                <Section title={guildSectionTitle()}>
                  <GuildForm />
                </Section>
                <Section title={t('sectionProfile')}>
                  <ProfileSettings />
                </Section>
              </>
            )}
            {group === 'display' && (
              <>
                <Section title={t('languageSection')}>
                  <LanguageSection />
                </Section>
                <Section title={t('expressivenessSection')}>
                  <ExpressivenessSection />
                </Section>
                <Section title={tAppearance('sectionTitle')}>
                  <AppearanceSection />
                </Section>
                <Section title={soundSectionTitle()}>
                  <SoundSection />
                </Section>
              </>
            )}
            {group === 'connections' && selected === group && <BackendsSection initialId={backendId} />}
            {group === 'ai' && (
              <>
                <Section title={t('runLimitsTitle')}>
                  <RunLimitsSection />
                </Section>
                <Section title={t('globalInstructionsTitle')}>
                  <GlobalInstructionsSection />
                </Section>
                <Section title={t('sectionSkillLibrary')} id="skillLibrary" focus={selected === group ? focus : null}>
                  <SkillLibrarySection />
                </Section>
              </>
            )}
            {group === 'app' && <AppSettings focus={selected === group ? focus : null} />}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

/** アプリ: データの保存先・作業用フォルダの置き場・アプリの更新・ライセンス表記 */
function AppSettings({ focus }: { focus: SettingsSection | null }) {
  return (
    <>
      <Section title={t('sectionStorage')}>
        <StorageSection />
      </Section>
      <Section title={tWorktreeHome('title')}>
        <WorktreeHomeSection />
      </Section>
      <Section title={t('sectionUpdate')} id="update" focus={focus}>
        <UpdateSection />
      </Section>
      <GalleryLicensesSection />
    </>
  );
}

/** プロフィールの名前は、削除されていないエージェントの名前と重ならないようにする */
function ProfileSettings() {
  const agents = useActiveAgents();
  return <ProfileForm takenNames={agents.map((agent) => agent.name)} />;
}

const narrowScreen = '(max-width: 600px)';
function subscribeWidth(notify: () => void) {
  const media = window.matchMedia?.(narrowScreen);
  media?.addEventListener('change', notify);
  return () => media?.removeEventListener('change', notify);
}

function GroupNavigation({
  selected,
  onSelect,
  id,
}: {
  selected: Group;
  onSelect: (group: Group) => void;
  id: string;
}) {
  const horizontal = useSyncExternalStore(
    subscribeWidth,
    () => window.matchMedia?.(narrowScreen).matches ?? false,
    () => false,
  );
  const forward = horizontal ? 'ArrowRight' : 'ArrowDown';
  const back = horizontal ? 'ArrowLeft' : 'ArrowUp';
  return (
    <div
      className={styles.navigation}
      role="tablist"
      aria-label={t('settingsTitle')}
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
    >
      {groups.map((group, index) => (
        <button
          key={group}
          type="button"
          role="tab"
          id={`${id}-${group}-tab`}
          aria-controls={`${id}-${group}-panel`}
          aria-selected={selected === group}
          tabIndex={selected === group ? 0 : -1}
          data-autofocus={selected === group ? '' : undefined}
          className={styles.tab}
          onClick={() => onSelect(group)}
          onKeyDown={(event) => {
            let next: number;
            if (event.key === forward) next = (index + 1) % groups.length;
            else if (event.key === back) next = (index + groups.length - 1) % groups.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = groups.length - 1;
            else return;
            event.preventDefault();
            const nextGroup = groups[next];
            if (!nextGroup) return;
            onSelect(nextGroup);
            document.getElementById(`${id}-${nextGroup}-tab`)?.focus();
          }}
        >
          {t(groupLabels[group])}
        </button>
      ))}
    </div>
  );
}
