import type { InstallGuide } from '../../protocol.ts';

/** Codex と Muse Spark が共用する CLI */
export const codexInstall: InstallGuide = {
  cli: 'Codex CLI',
  publisher: 'OpenAI',
  scriptUrl: 'https://chatgpt.com/codex/install.sh',
  shell: '/bin/sh',
  binary: 'codex',
  env: { CODEX_INSTALL_DIR: '{bin}', CODEX_NON_INTERACTIVE: '1' },
  docsUrl: 'https://learn.chatgpt.com/docs/codex/cli#install-codex',
  windowsCommand: 'npm install -g @openai/codex',
  loginCommand: 'codex login',
};
