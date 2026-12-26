import type { Messages } from '../../../i18n.ts';
import type { ja } from './ja.ts';

export const en: Messages<typeof ja> = {
  notFound: 'Claude Code was not found.',
  loginAtRun: 'The sign-in status is checked when it runs',
  needsLogin: 'To use Claude, sign in to your Claude account in the browser.',
  needsLoginTerminal: 'Run `claude auth login` in a terminal.',
  needsApiKey: 'Set an API key or use the ANTHROPIC_API_KEY environment variable.',
  loginFailed: 'Could not sign in to Claude. Check the browser and try again.',
  loginWindowFailed: 'Could not open the sign-in window ({reason})',
  loginIncomplete: 'Signing in to Claude did not finish. Complete the sign-in in the opened window and the browser',
  loginLabel: 'Sign in with Claude Code',
  loginWaiting: 'Continue signing in in the opened window and the browser. The status updates automatically when done.',
  maxTurnsLabel: 'Max turns',
  maxTurnsDescription: 'Maximum tool round trips per reply. Leave blank for no turn limit.',
  maxTurnsReached: 'Stopped after reaching the limit of {maxTurns} turns.',
  operationCheckLabel: 'Operation check',
  windowsBashLabel: 'Allow unsandboxed Bash on Windows for this agent',
  windowsBashWarning:
    'Warning. Requires Git for Windows and permission to run commands and read files inside and outside the workspace. Guild file and network limits and operation checks do not apply to Bash. Commands run with your Windows permissions and can read, modify, or delete files outside the workspace. They can read secrets and authentication environment variables and send them over the network. They can also read and change guild data, including conversations in all channels and other agents’ settings, permissions, and consent choices. The impact extends beyond this agent.',
  windowsBashStatus:
    'Windows Bash is off by default. To allow unsandboxed execution for an agent, turn on the consent just below “Run commands” in its AI and permissions tab.',
  operationCheckDescription:
    'Before opening web pages or writing outside the workspace, a small model (Haiku) checks that the action matches the request and stops it if suspicious (without asking a human)',
  runFailed: 'Could not run Claude ({detail})',
  hintAuth:
    'Claude authentication failed. Run `claude` in a terminal to sign in, or set the ANTHROPIC_API_KEY environment variable.',
  hintAuthWindows:
    'Claude authentication failed. Run `claude auth login` in a terminal to sign in, or set the ANTHROPIC_API_KEY environment variable.',
  hintRateLimit:
    'Could not run because of Claude usage limits, rate limits, or high load. Wait a moment and send your message again.',
  hintModelNotFound: 'The specified model was not found. Check the model name in the agent settings.',
  hintDetail: '{hint} ({detail})',
  failed: 'Claude returned an error ({detail})',
  interrupted: 'The Claude run ended before finishing ({detail})',
  imageType: 'Unsupported image format: {type}',
  imageRead: 'Could not read the attached image ({path})',
  ruleWrite: 'To allow writing outside the workspace, also allow writing files',
  ruleCommand:
    'Commands can read outside the workspace. To allow commands, also allow reading files and reading outside the workspace',
  updatePinned: 'Claude Code is pinned by GUILD_CLAUDE_PATH, so the app does not update it. Update that copy directly.',
  updateNoVersion: 'Could not check the Claude Code version.',
  updateTimedOut: 'The update did not finish in time and was stopped.',
  updateNotStarted: 'Could not start Claude Code ({reason}).',
  updateUnchanged: 'The version is still {version} ({detail}).',
  updateNoDetail: 'no reason was given',
  updateRetry: '{message} Close Claude Code anywhere else it is open, then press the button again.',
  updateWinget:
    'Claude Code installed with winget cannot be updated from the app. Run `winget upgrade Anthropic.ClaudeCode` in a terminal.',
  updateManaged:
    'The tool that installed this Claude Code manages its version, so the app cannot update it ({detail}). Update it with that tool.',
};
