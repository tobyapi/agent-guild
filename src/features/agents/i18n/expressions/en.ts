import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const en: Messages<typeof ja> = {
  tab: 'Expressions',
  heading: 'Expression variants',
  lead: 'Message avatars and the mascot switch to these expressions to match the mood and what the agent is doing.',
  slotsLabel: 'Expressions',
  slotNormal: 'Normal',
  slotThinking: 'Thinking',
  slotJoy: 'Joy',
  slotFocus: 'Focus',
  slotConfused: 'Confused',
  slotEureka: 'Eureka',
  normalNote: 'The current avatar. Change it under "{tab}".',
  fallbackNote: 'Until an image is set, the normal face is shown with a small mark.',
  unset: 'Not set',
  choose: 'Choose image',
  remove: 'Remove',
  saving: 'Saving…',
  set: 'Set the image for {slot}',
  removed: 'Removed the image for {slot}',
  generate: 'Generate all expressions',
  generateHint: '{backend} draws five expressions, using the current avatar as a model.',
  generateReplaces: 'Images you already set are replaced by the generated ones.',
  generating: '{backend} is drawing the expressions. This can take up to 10 minutes.',
  cancel: 'Cancel',
  cancelled: 'Generation cancelled. The images are unchanged.',
  generated: 'Generated all expressions',
  noPainter:
    'No AI that can draw images is available, so expressions cannot be generated together. You can still choose images one by one.',
  painterNotReady: 'Once {backends} is ready, you can generate all expressions at once.',
  painterSeparator: ', ',
};
