import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const zhHant: Messages<typeof ja> = {
  heading: '台詞預覽',
  scenesLabel: '場景',
  sceneGreeting: '打招呼',
  sceneReport: '匯報',
  sceneCritique: '挑毛病',
  sceneRecovery: '補救',
  titleGreeting: '初次見面的問候',
  titleReport: '調查完成的匯報',
  titleCritique: '以專家身分直率地挑毛病',
  titleRecovery: '失敗後的補救',
  directionTone: '（語氣：{text}）',
  directionPersonality: '（個性：{text}）',
  style: '演繹：{title}',
  styleMore: '演繹：{title} 等（另有 {count} 項）',
  plain: '由於啟用了 Smart Work Mode，這個場景會收斂個性，簡潔地說。',
  madeByApp: '這是應用程式拼出來的範例，沒有使用 AI。',
  test: '真聲測試',
  testing: '真聲測試中…',
  testHint: '請目前選擇的 AI 針對這個場景實際說一句話。不會儲存。',
  testBusy: '正在請 {backend} 開口，最多可能需要 2 分鐘。',
  testNoBackend: '在「{tab}」中選擇 AI 後，就能試聽真實的聲音。',
  testUnready: '{backend} 現在無法使用（{status}）。',
  testAnswer: '{backend} 的回答（不會儲存）',
};
