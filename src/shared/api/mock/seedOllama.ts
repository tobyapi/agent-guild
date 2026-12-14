// モックのローカルのバックエンド（Ollama）の申告。道具の利用を切り替える設定と、アプリからの起動を持つ。
import type { BackendInfo } from '@/shared/types/domain';
import { OLLAMA_SETUP } from './seedBackendSetup';

export const MOCK_OLLAMA: BackendInfo = {
  id: 'ollama',
  label: 'Ollama（この PC）',
  models: [
    {
      id: 'deepseek-r1:8b',
      label: 'deepseek-r1:8b',
      description: '8.2B · 文章に対応 · JSON 操作（試作）',
      efforts: [],
      defaultEffort: null,
      tools: true,
    },
    {
      id: 'gemma4:26b',
      label: 'gemma4:26b',
      description: '画像と文章に対応 · JSON 操作（試作）',
      efforts: [],
      defaultEffort: null,
      tools: true,
    },
  ],
  defaultModel: 'deepseek-r1:8b',
  capabilities: {
    webSearch: false,
    webFetch: false,
    readFiles: true,
    readAnywhere: false,
    writeFiles: true,
    writeAnywhere: false,
    runCommands: false,
    skills: true,
  },
  status: 'ready',
  statusMessage: 'この PC のモデルを使います。',
  options: [
    {
      key: 'enableTools',
      label: '道具の利用を有効にする',
      description:
        '権限に応じて投稿・スキルと、Windows・Linux では作業場所のファイル操作、macOS では Web 検索・閲覧を使えます。コマンドは使えません。',
      type: 'boolean',
      choices: [],
      default: false,
    },
  ],
  permissionRules: [],
  leakRisks: [],
  unrestricted: [],
  midRunPost: 'tool',

  toolsOption: 'enableTools',
  local: true,
  frameGeneration: false,
  setup: OLLAMA_SETUP,
};
