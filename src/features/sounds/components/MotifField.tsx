import { useExpressiveness } from '@/features/runtime';
import type { Motif } from '@/shared/types/domain';
import { Button, SelectField } from '@/shared/ui';
import { motifTimbreLabel, t } from '../i18n';
import { isMotifTimbre, MOTIF_NOTES, MOTIF_TIMBRES, motifFor, noteName } from '../model/motif';
import type { ResolvedMotif } from '../model/motif';
import { motifAudible } from '../model/preferences';
import { previewMotif, useSoundStore } from '../store';
import styles from './MotifField.module.css';

export interface MotifFieldProps {
  /** 固有の音色（null なら、seed から決まるおまかせの音色） */
  value: Motif | null;
  onChange: (value: Motif | null) => void;
  /** おまかせの音色を決める元（エージェントの ID）。null はまだ保存していないエージェント（おまかせの音色は保存したときに決まる） */
  seed: string | null;
}

/** 音色の選択のうち「おまかせ」を表す値（音色の名前と重ならない） */
const AUTO = '';

function summary(motif: ResolvedMotif): string {
  return t('motifSummary', {
    timbre: motifTimbreLabel(motif.timbre),
    first: noteName(motif.notes[0]),
    second: noteName(motif.notes[1]),
  });
}

interface NoteSelectProps {
  label: string;
  value: number;
  onChange: (step: number) => void;
}

function hintOf(custom: boolean, pending: boolean, motif: ResolvedMotif): string {
  if (custom) return t('motifCustomHint');
  return pending ? t('motifAutoPendingHint') : t('motifAutoHint', { motif: summary(motif) });
}

/** 1音の高さ（半音ごと。C4〜C6 を音の名前で選ぶ） */
function NoteSelect({ label, value, onChange }: NoteSelectProps) {
  return (
    <SelectField label={label} value={String(value)} onChange={(next) => onChange(Number(next))}>
      {MOTIF_NOTES.map((step) => (
        <option key={step} value={step}>
          {noteName(step)}
        </option>
      ))}
    </SelectField>
  );
}

/** いまの設定では鳴らない理由（鳴るなら null） */
function useSilentReason(): string | null {
  const preferences = useSoundStore((state) => state.preferences);
  const quiet = useExpressiveness() === 'quiet';
  if (quiet) return t('motifQuietNote');
  return motifAudible(preferences) ? null : t('motifOffNote');
}

/** 固有の音色: おまかせ（seed から決まる）か、音色と2音を自分で決める。試聴は設定に関係なく、いまの音量で鳴らす */
export function MotifField({ value, onChange, seed }: MotifFieldProps) {
  const silentReason = useSilentReason();
  // 鳴らすモチーフ（知らない音色が入っていたら、おまかせとして扱う）。保存前は、自分で決めるときの初めの2音にだけ使う
  const motif = motifFor(seed ?? '', value);
  const custom = value !== null && isMotifTimbre(value.timbre);
  // 保存前のおまかせは、まだ音が決まっていないので試聴させない
  const pending = !custom && seed === null;
  const chooseTimbre = (next: string) => onChange(isMotifTimbre(next) ? { timbre: next, notes: motif.notes } : null);
  const chooseNote = (index: 0 | 1, step: number) => {
    const notes: [number, number] = [motif.notes[0], motif.notes[1]];
    notes[index] = step;
    onChange({ timbre: motif.timbre, notes });
  };
  const preview = (
    <Button
      variant="link"
      size="sm"
      aria-label={t('motifPreviewLabel')}
      onClick={() => previewMotif({ seed: seed ?? '', motif: value })}
    >
      {t('preview')}
    </Button>
  );
  return (
    <div className={styles.motif} role="group" aria-label={t('motifField')}>
      <SelectField
        label={t('motifField')}
        hint={hintOf(custom, pending, motif)}
        value={custom ? motif.timbre : AUTO}
        labelAction={pending ? undefined : preview}
        onChange={chooseTimbre}
      >
        <option value={AUTO}>{t('motifAuto')}</option>
        {MOTIF_TIMBRES.map((timbre) => (
          <option key={timbre} value={timbre}>
            {motifTimbreLabel(timbre)}
          </option>
        ))}
      </SelectField>
      {custom && (
        <div className={styles.notes}>
          <NoteSelect label={t('motifFirstNote')} value={motif.notes[0]} onChange={(step) => chooseNote(0, step)} />
          <NoteSelect label={t('motifSecondNote')} value={motif.notes[1]} onChange={(step) => chooseNote(1, step)} />
        </div>
      )}
      {silentReason && <p className={styles.note}>{silentReason}</p>}
    </div>
  );
}
