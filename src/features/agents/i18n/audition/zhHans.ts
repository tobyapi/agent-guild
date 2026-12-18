import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const zhHans: Messages<typeof ja> = {
  heading: '台词预览',
  scenesLabel: '场景',
  sceneGreeting: '打招呼',
  sceneReport: '汇报',
  sceneCritique: '挑毛病',
  sceneRecovery: '补救',
  titleGreeting: '初次见面的问候',
  titleReport: '调查完成的汇报',
  titleCritique: '以专家身份直率地挑毛病',
  titleRecovery: '失败后的补救',
  directionTone: '（语气：{text}）',
  directionPersonality: '（性格：{text}）',
  style: '演绎：{title}',
  styleMore: '演绎：{title} 等（另有 {count} 项）',
  plain: '由于启用了 Smart Work Mode，这个场景会收敛个性，简洁地说。',
  madeByApp: '这是应用拼出来的示例，没有使用 AI。',
  test: '真声测试',
  testing: '真声测试中…',
  testHint: '请当前选择的 AI 针对这个场景实际说一句话。不会保存。',
  testBusy: '正在请 {backend} 开口，最多可能需要 2 分钟。',
  testNoBackend: '在“{tab}”中选择 AI 后，就能试听真实的声音。',
  testUnready: '{backend} 现在无法使用（{status}）。',
  testAnswer: '{backend} 的回答（不会保存）',
};
