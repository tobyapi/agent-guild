import type { Messages } from '../../../i18n.ts';
import type { ja } from './ja.ts';

export const en: Messages<typeof ja> = {
  notFound: 'Codex needs to be set up. Continue from Settings → Backends → Codex in AI Guild.',
  needsFileLogin:
    'This Mac login uses the keychain. For isolated chat, choose API key authentication or sign in with the CLI file credential store.',
  needsLogin: 'To use Codex, sign in with your ChatGPT account.',
  needsLoginTerminal: 'Run `codex login` in a terminal or set the OPENAI_API_KEY environment variable.',
  loginLabel: 'Sign in with ChatGPT',
  loginWaiting: 'Sign in to ChatGPT in the browser.',
  loginFailed: 'Could not sign in to ChatGPT. Check the browser and try again.',
  runFailed: 'Codex failed to run ({detail})',
  longPath:
    'On Windows, Codex CLI cannot start when the path is longer than 260 characters. Move the project to a shorter path.',
  daybreakModel:
    'This model cannot be used with the Daybreak Blue access program. In the role editor, set the access program back to “Default” or choose a model that supports Daybreak Blue.',
  cyberFlagged:
    'For security work, choosing a model that supports Daybreak Blue in the role editor and setting the access program to “Daybreak Blue” may let the request through.',
  drawing: 'Drawing an image…',
  imageMissing:
    'Codex finished without creating an image. Image generation works when Codex is signed in with a ChatGPT account (it may be unavailable with an API key or on some plans). Check the sign-in and try again.',
  imageReply: '(Codex replied: {text})',
  systemPromptTooLong: 'The system prompt for Codex can be up to {max} characters',
  ruleWrite:
    'Allowing writes makes it impossible to stop commands (programs) from running inside the workspace. Also allow runCommands',
  ruleWriteAnywhere:
    'Writing outside the workspace turns off the sandbox, so network access cannot be stopped either. Also allow writeFiles and webFetch',
  cannotStopReads: 'Reading files cannot be stopped (Codex reads them with the shell)',
  cannotStopSkills: 'Using skills, including skills installed for the whole user, cannot be stopped',
  experimental: '{name} (experimental, not verified against the real API)',
  webSearch: 'web search',
  webAndXSearch: 'web search and X search',
  providerModelMac: 'On macOS, web search uses Ollama Web Search. API usage fees apply.',
  providerModel: 'Via the Codex SDK. No {search}. API usage fees apply.',
  providerReady:
    'Experimental, not verified against the real API. "Ready" only means the API key and CLI were found, not that a connection succeeded.',
  providerNeedsKey:
    'Save an API key in Settings → Backends, or set the {envVar} environment variable and restart the app. {name} does not support web sign-in.',
  providerFailed: '{name} failed to run. Check the API key, quota, model name, and connection.',
  providerKeyRequired: 'The {envVar} environment variable is required.',
  providerNoWebSearch: '{name} does not support {search}. Turn off web search.',
  providerEffort: 'Choose a reasoning effort for {name} from {choices}.',
  providerModelOnly: 'Choose {model} for {name}.',
};
