import type { BackendInfo, BackendSetup } from '@/shared/types/domain';
import { CODEX_SETUP } from './seedBackendSetup';

function tool(id: string, label: string, model: string, setup: Partial<BackendSetup>): BackendInfo {
  return {
    id,
    label,
    defaultModel: model,
    models: [{ id: model, label: model, description: '', efforts: [], defaultEffort: null }],
    capabilities: {
      readFiles: false,
      readAnywhere: false,
      writeFiles: false,
      writeAnywhere: false,
      webFetch: false,
      webSearch: false,
      runCommands: false,
      skills: false,
    },
    status: 'needs_auth',
    statusMessage: '',
    options: [],
    permissionRules: [],
    leakRisks: [],
    unrestricted: [],
    midRunPost: null,
    toolsOption: null,
    local: false,
    frameGeneration: false,
    setup: { install: null, start: null, login: null, apiKey: null, ...setup },
  };
}

const xai = { apiKey: { envVar: 'XAI_API_KEY', issuer: 'xAI', url: 'https://console.x.ai/team/default/api-keys' } };

export const MOCK_CONNECTIONS = [
  tool('agy', 'Antigravity', 'gemini-4-neon', {
    login: { label: 'Google でログイン', waiting: '開いた窓で Google にログインしてください。' },
    apiKey: { envVar: 'GEMINI_API_KEY', issuer: 'Gemini', url: 'https://aistudio.google.com/apikey' },
    manualCli: { binary: 'agy', docsUrl: 'https://antigravity.google/docs/cli' },
  }),
  tool('muse', 'Muse Spark（実験対応・実API未検証）', 'muse-spark-1.3', {
    install: CODEX_SETUP.install,
    apiKey: { envVar: 'MODEL_API_KEY', issuer: 'Meta', url: 'https://dev.meta.ai/docs/coding-agents' },
  }),
  tool('grok', 'Grok', 'grok-4.7', xai),
  tool('grok-build', 'Grok Build', 'grok-4.7', {
    ...xai,
    manualCli: { binary: 'grok', docsUrl: 'https://docs.grok.com/build/overview', loginCommand: 'grok login' },
    login: { label: 'grok でログイン', waiting: '開いた窓でログインしてください。' },
  }),
];
