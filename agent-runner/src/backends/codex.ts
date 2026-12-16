// Codex backend descriptor; execution is shared with Responses-compatible providers.
import { codexCatalog } from './codex-runtime/models.ts';
import { LEAK_RISKS, PERMISSION_RULES, REQUIRED_PERMISSIONS, UNRESTRICTED } from './codex-runtime/options.ts';
import { runCodex } from './codex-runtime.ts';
import { macCodexPermissions } from './codex-runtime/macos-chat.ts';
import { generateCodexImage } from './codex-runtime/image.ts';
import { CAN_LOGIN, loginCodex } from './codex/login.ts';
import { probeCodex } from './codex/probe.ts';
import { t } from './codex-runtime/texts/index.ts';
import { NO_SETUP, type BackendAdapter, type BackendDescriptor } from './types.ts';

/** 画面に出る文字列は、呼んだ時点の言語で作る */
const info = (): BackendDescriptor => ({
  id: 'codex',
  label: 'Codex',
  capabilities: {
    webSearch: true,
    webFetch: true,
    readFiles: true,
    readAnywhere: true,
    writeFiles: true,
    writeAnywhere: true,
    runCommands: true,
    skills: true,
  },
  // 推論の深さはモデルごとに選ぶ（models.ts の一覧。backendOptions の effort）
  options: [],
  permissionRules: [...PERMISSION_RULES],
  leakRisks: LEAK_RISKS.map((risk) => [...risk]),
  unrestricted: [...UNRESTRICTED],
  requiredPermissions: [...REQUIRED_PERMISSIONS],
  // Mac はコマンドを許したときだけ SDK 経路、それ以外は読み取り専用の app-server 経路（案C。macos-chat.ts）
  ...macCodexPermissions(),
  midRunPost: 'text',

  toolsOption: null,
  local: false,
  // 枠の生成（image 要求。Codex の組み込みの画像の生成）は Codex だけが申告する（同じ実行系を使う Grok・Muse は申告しない）
  frameGeneration: true,
  setup: {
    ...NO_SETUP,
    apiKey: { envVar: 'OPENAI_API_KEY' },
    install: {
      cli: 'Codex CLI',
      publisher: 'OpenAI',
      scriptUrl: 'https://chatgpt.com/codex/install.sh',
      shell: '/bin/sh',
      binary: 'codex',
      env: { CODEX_INSTALL_DIR: '{bin}', CODEX_NON_INTERACTIVE: '1' },
      docsUrl: 'https://learn.chatgpt.com/docs/codex/cli#install-codex',
      loginCommand: 'codex login',
    },
    login: CAN_LOGIN ? { label: t('loginLabel'), waiting: t('loginWaiting') } : null,
  },
});

export const codexAdapter: BackendAdapter = {
  info,
  probe: probeCodex,
  catalog: () => Promise.resolve(codexCatalog()),
  run: runCodex,
  image: generateCodexImage,
  login: loginCodex,
};
