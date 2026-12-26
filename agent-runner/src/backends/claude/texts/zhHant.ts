import type { Messages } from '../../../i18n.ts';
import type { ja } from './ja.ts';

export const zhHant: Messages<typeof ja> = {
  notFound: '找不到 Claude Code。',
  loginAtRun: '登入狀態將在執行時確認',
  needsLogin: '要使用 Claude，請在瀏覽器中登入 Claude 帳戶。',
  needsLoginTerminal: '請在終端機執行 `claude auth login`。',
  needsApiKey: '請設定 API 金鑰或使用環境變數 ANTHROPIC_API_KEY。',
  loginFailed: '無法登入 Claude。請檢查瀏覽器後再試一次。',
  loginWindowFailed: '無法開啟登入視窗（{reason}）',
  loginIncomplete: 'Claude 登入未完成。請在開啟的視窗與瀏覽器中完成登入',
  loginLabel: '使用 Claude Code 登入',
  loginWaiting: '請在開啟的視窗與瀏覽器中繼續登入。完成後狀態會自動更新。',
  maxTurnsLabel: '最大回合數',
  maxTurnsDescription: '一次回覆中使用工具往返的次數上限。留空表示不限回合數。',
  maxTurnsReached: '已達回合數上限（{maxTurns}），本次回覆已停止。',
  operationCheckLabel: '操作確認',
  windowsBashLabel: '允許此代理人在 Windows 上不經沙盒執行 Bash',
  windowsBashWarning:
    '警告。需要 Git for Windows 以及執行命令、讀取檔案和讀取工作區外檔案的權限。公會的檔案和網路限制及操作檢查不適用於 Bash。命令以 Windows 使用者的權限執行，可以讀取、修改或刪除工作區外的檔案，也可以讀取機密檔案和用於身分驗證的環境變數並傳送到外部。命令還可以讀取和修改公會資料，包括所有頻道的對話以及其他代理人的設定、權限和授權同意紀錄，因此影響範圍不限於此代理人。',
  windowsBashStatus:
    'Windows 上的 Bash 預設為關閉。在代理人的「AI 與權限」中開啟「執行命令」正下方的同意後，即可為該代理人個別允許不經沙盒執行。',
  operationCheckDescription:
    '在開啟網頁或寫入工作資料夾之外之前，用小模型（Haiku）確認是否符合請求，可疑時停止（不詢問人類）',
  runFailed: '無法執行 Claude（{detail}）',
  hintAuth: 'Claude 驗證失敗。請在終端機中執行 `claude` 登入，或設定環境變數 ANTHROPIC_API_KEY。',
  hintAuthWindows: 'Claude 驗證失敗。請在終端機中執行 `claude auth login` 登入，或設定環境變數 ANTHROPIC_API_KEY。',
  hintRateLimit: '由於 Claude 的使用上限、速率限制或壅塞，無法執行。請稍候再傳送訊息。',
  hintModelNotFound: '找不到指定的模型。請檢查代理人設定中的模型名稱。',
  hintDetail: '{hint}（{detail}）',
  failed: 'Claude 發生錯誤（{detail}）',
  interrupted: 'Claude 的執行中途結束（{detail}）',
  imageType: '不支援的圖片格式: {type}',
  imageRead: '無法讀取附件圖片（{path}）',
  ruleWrite: '如果允許寫入工作區之外，也請允許寫入檔案',
  ruleCommand: '命令也能讀取工作區之外的內容。如果允許命令，也請允許讀取檔案與讀取工作區之外',
  updatePinned: '已透過 GUILD_CLAUDE_PATH 指定 Claude Code，應用程式不會更新它。請直接更新所指定的程式。',
  updateNoVersion: '無法確認 Claude Code 的版本。',
  updateTimedOut: '更新未在規定時間內完成，已中止。',
  updateNotStarted: '無法啟動 Claude Code（{reason}）。',
  updateUnchanged: '版本仍為 {version}（{detail}）。',
  updateNoDetail: '未顯示原因',
  updateRetry: '{message}請先關閉在其他地方開啟的 Claude Code，然後再按一次。',
  updateWinget:
    '透過 winget 安裝的 Claude Code 無法從應用程式更新。請在終端機執行 `winget upgrade Anthropic.ClaudeCode`。',
  updateManaged: '此 Claude Code 的版本由安裝它的工具管理，無法從應用程式更新（{detail}）。請使用該工具更新。',
};
