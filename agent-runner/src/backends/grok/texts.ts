import { createTranslator } from '../../i18n.ts';

export const t = createTranslator({
  ja: {
    limits:
      '文章・スキル・公開URL閲覧に対応。ファイル操作（MEMORY.md を含む）は権限に従います。書き込みとコマンドには Mac の隔離が必要です。 費用はターンごとに集計し、$0.20に達したら次の要求を止めます。実行中の1回分は超過することがあり、厳密な課金上限ではありません。xAIの月次後払い上限は前払い残高の消費を制限しません。',
    ready: 'APIキーを確認済み',
    key: 'Grok の API キーが必要です。',
  },
  en: {
    limits:
      'Text, skills and public URLs are supported. File access, including MEMORY.md, follows grants. Writes and commands require macOS isolation. Costs accumulate per turn; the next request stops at $0.20. One in-flight request may exceed this amount; this is not a strict billing cap. The xAI monthly postpaid limit does not cap prepaid balance spending.',
    ready: 'API key available',
    key: 'A Grok API key is required.',
  },
  'zh-Hans': {
    limits:
      '支持文本、技能和公开网址。文件操作（含 MEMORY.md）受权限控制，写入和命令需要 macOS 隔离。 费用按轮累计，达到 $0.20 后停止下一次请求。正在执行的单次请求可能超额，这不是严格的计费上限。xAI 月度后付费限额不限制预付余额的消耗。',
    ready: 'API 密钥可用',
    key: '需要 Grok API 密钥。',
  },
  'zh-Hant': {
    limits:
      '支援文字、技能及公開網址。檔案操作（含 MEMORY.md）依權限執行，寫入與命令需要 macOS 隔離。 費用按輪累計，達到 $0.20 後停止下一次請求。執行中的單次請求可能超額，這不是嚴格的計費上限。xAI 每月後付費限額不限制預付餘額的消耗。',
    ready: 'API 金鑰可用',
    key: '需要 Grok API 金鑰。',
  },
  ko: {
    limits:
      '텍스트, 스킬과 공개 URL을 지원합니다. MEMORY.md를 포함한 파일은 권한을 따릅니다. 쓰기와 명령은 macOS 격리가 필요합니다. 비용은 턴별로 누적되며 $0.20에 도달하면 다음 요청을 중지합니다. 진행 중인 요청은 초과할 수 있으므로 엄격한 청구 한도가 아닙니다. xAI 월별 후불 한도는 선불 잔액 사용을 제한하지 않습니다.',
    ready: 'API 키 확인됨',
    key: 'Grok API 키가 필요합니다.',
  },
});
