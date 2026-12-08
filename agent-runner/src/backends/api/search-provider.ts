import { createTranslator } from '../../i18n.ts';
import type { OptionSpec, PermissionKey } from '../../protocol.ts';
import type { RunRequest } from '../types.ts';

export const OLLAMA_SEARCH = 'Ollama Web Search';
const t = createTranslator({
  ja: {
    label: 'Web 検索の送り先',
    hint: 'Web 検索を許可すると Ollama に検索語を送ります。OLLAMA_API_KEY が必要です。Off で検索を無効にできます。',
  },
  en: {
    label: 'Web search provider',
    hint: 'When web search is allowed, queries go to Ollama. Requires OLLAMA_API_KEY. Select Off to disable search.',
  },
  'zh-Hans': {
    label: '网络搜索服务',
    hint: '允许网络搜索时，搜索词会发送给 Ollama。需要 OLLAMA_API_KEY。选择 Off 可关闭搜索。',
  },
  'zh-Hant': {
    label: '網路搜尋服務',
    hint: '允許網路搜尋時，搜尋詞會送至 Ollama。需要 OLLAMA_API_KEY。選擇 Off 可關閉搜尋。',
  },
  ko: {
    label: '웹 검색 서비스',
    hint: '웹 검색을 허용하면 검색어를 Ollama로 보냅니다. OLLAMA_API_KEY가 필요합니다. Off를 선택하면 검색을 끕니다.',
  },
});

export function macSearchOptions(): OptionSpec[] {
  if (process.platform !== 'darwin') return [];
  return [
    {
      key: 'searchProvider',
      type: 'select',
      choices: [OLLAMA_SEARCH, 'Off'],
      default: OLLAMA_SEARCH,
      label: t('label'),
      description: t('hint'),
    },
  ];
}

export function macSearchRisks(): PermissionKey[][] {
  return process.platform === 'darwin' ? [['readFiles', 'webSearch']] : [];
}

export function selectedSearch(request: RunRequest) {
  if (process.platform !== 'darwin' || !request.permissions.webSearch) return null;
  if (!['ollama', 'deepseek', 'gemini', 'muse'].includes(request.backend)) return null;
  if (request.backend === 'ollama' && request.options.enableTools !== true) return null;
  const provider = request.options.searchProvider;
  return provider === undefined || provider === OLLAMA_SEARCH || provider === 'Brave Search' ? OLLAMA_SEARCH : null;
}
