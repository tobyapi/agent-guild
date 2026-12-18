// sounds: 通知の音（エージェントの発言・自分宛てのメンションが届いたときに鳴らす。好みはこの端末の localStorage）と、
// エージェントごとの音色（モチーフ。音色と2音を Web Audio で合成する）。
export { SoundSection } from './components/SoundSection';
export { motifTimbreLabel, soundSectionTitle } from './i18n';
export { initSounds, playMessageSound } from './store';
export { MotifField } from './components/MotifField';
export type { MotifFieldProps } from './components/MotifField';
export { MOTIF_TIMBRES, motifFor } from './model/motif';
export type { MotifSource, MotifTimbre, ResolvedMotif } from './model/motif';
