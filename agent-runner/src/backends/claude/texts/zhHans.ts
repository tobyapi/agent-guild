import type { Messages } from '../../../i18n.ts';
import type { ja } from './ja.ts';

export const zhHans: Messages<typeof ja> = {
  notFound: '找不到 Claude Code。',
  loginAtRun: '登录状态将在执行时确认',
  needsLogin: '要使用 Claude，请在浏览器中登录 Claude 账户。',
  needsLoginTerminal: '请在终端中运行 `claude auth login`。',
  needsApiKey: '请设置 API 密钥或使用环境变量 ANTHROPIC_API_KEY。',
  loginFailed: '无法登录 Claude。请检查浏览器后重试。',
  loginWindowFailed: '无法打开登录窗口（{reason}）',
  loginIncomplete: 'Claude 登录未完成。请在打开的窗口和浏览器中完成登录',
  loginLabel: '使用 Claude Code 登录',
  loginWaiting: '请在打开的窗口和浏览器中继续登录。完成后状态会自动更新。',
  maxTurnsLabel: '最大轮数',
  maxTurnsDescription: '一次回复中使用工具往返的次数上限。留空表示不限轮数。',
  maxTurnsReached: '已达到轮数上限（{maxTurns}），本次回复已停止。',
  operationCheckLabel: '操作确认',
  windowsBashLabel: '允许此智能体在 Windows 上不经沙盒运行 Bash',
  windowsBashWarning:
    '警告。需要 Git for Windows 以及执行命令、读取文件和读取工作区外文件的权限。公会的文件和网络限制及操作检查不适用于 Bash。命令以 Windows 用户的权限运行，可以读取、修改或删除工作区外的文件，也可以读取机密文件和用于身份验证的环境变量并发送到外部。命令还可以读取和修改公会数据，包括所有频道的对话以及其他智能体的设置、权限和授权同意记录，因此影响范围不限于此智能体。',
  windowsBashStatus:
    'Windows 上的 Bash 默认关闭。在智能体的“AI 与权限”中打开“运行命令”正下方的同意后，即可为该智能体单独允许不经沙盒运行。',
  operationCheckDescription:
    '在打开网页或写入工作文件夹之外之前，用小模型（Haiku）确认是否符合请求，可疑时停止（不询问人类）',
  runFailed: '无法执行 Claude（{detail}）',
  hintAuth: 'Claude 认证失败。请在终端中运行 `claude` 登录，或设置环境变量 ANTHROPIC_API_KEY。',
  hintAuthWindows: 'Claude 认证失败。请在终端中运行 `claude auth login` 登录，或设置环境变量 ANTHROPIC_API_KEY。',
  hintRateLimit: '由于 Claude 的使用上限、速率限制或拥堵，无法执行。请稍候再发送消息。',
  hintModelNotFound: '找不到指定的模型。请检查智能体设置中的模型名称。',
  hintDetail: '{hint}（{detail}）',
  failed: 'Claude 发生错误（{detail}）',
  interrupted: 'Claude 的执行中途结束（{detail}）',
  imageType: '不支持的图片格式: {type}',
  imageRead: '无法读取附件图片（{path}）',
  ruleWrite: '如果允许写入工作区之外，也请允许写入文件',
  ruleCommand: '命令也能读取工作区之外的内容。如果允许命令，也请允许读取文件和读取工作区之外',
  updatePinned: '已通过 GUILD_CLAUDE_PATH 指定 Claude Code，应用不会更新它。请直接更新所指定的程序。',
  updateNoVersion: '无法确认 Claude Code 的版本。',
  updateTimedOut: '更新未在规定时间内完成，已中止。',
  updateNotStarted: '无法启动 Claude Code（{reason}）',
  updateUnchanged: '版本仍为 {version}（{detail}）',
  updateNoDetail: '未显示原因',
};
