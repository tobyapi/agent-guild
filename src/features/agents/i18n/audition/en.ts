import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const en: Messages<typeof ja> = {
  heading: 'Script preview',
  scenesLabel: 'Scene',
  sceneGreeting: 'Greeting',
  sceneReport: 'Report',
  sceneCritique: 'Critique',
  sceneRecovery: 'Recovery',
  titleGreeting: 'First greeting',
  titleReport: 'Research report',
  titleCritique: 'Candid expert critique',
  titleRecovery: 'Recovering from a mistake',
  directionTone: '(Tone: {text})',
  directionPersonality: '(Personality: {text})',
  style: 'Staging: {title}',
  styleMore: 'Staging: {title} + {count} more',
  plain: 'Smart Work Mode keeps this scene brief, with the personality toned down.',
  madeByApp: 'A sample put together by the app. No AI is used.',
  test: 'Live voice test',
  testing: 'Testing voice…',
  testHint: 'Has the selected AI actually say one line for this scene. Nothing is saved.',
  testBusy: 'Waiting for {backend} to speak. This can take up to 2 minutes.',
  testNoBackend: 'Choose an AI under "{tab}" to hear its real voice.',
  testUnready: '{backend} is not available right now ({status}).',
  testAnswer: 'Reply from {backend} (not saved)',
};
