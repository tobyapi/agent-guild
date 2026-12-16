// Claude Code に渡す環境変数。秘密らしい変数は除く（agent-env.ts）が、Claude Code 自身の認証・設定
// （ANTHROPIC_*・CLAUDE_*）と、クラウド事業者経由で使うときのその事業者の変数は残す。
// Windows で明示的に許した隔離なしの Bash は、この認証環境を継ぐ可能性がある。

import { withoutSecrets } from '../agent-env.ts';

/** 事業者経由で使う印（probe.ts の認証の手段と同じ）と、そのときに残す変数の頭 */
const PROVIDER_PREFIXES: readonly (readonly [string, readonly string[]])[] = [
  ['CLAUDE_CODE_USE_BEDROCK', ['AWS_']],
  ['CLAUDE_CODE_USE_VERTEX', ['GOOGLE_', 'CLOUD_ML_', 'VERTEX_']],
  ['CLAUDE_CODE_USE_FOUNDRY', ['AZURE_']],
];

/**
 * Windows は、フォルダを付けずに呼んだプログラム（git など）を PATH より先に「いまのフォルダ」から探す。
 * Claude Code は作業場所をいまのフォルダにして動くので、エージェントが作業場所に置いた同じ名前のファイルが、
 * コマンドの実行を許していない役割でも動いてしまう。この変数があると cmd.exe などはいまのフォルダを探さない
 * （https://learn.microsoft.com/windows/win32/api/processenv/nf-processenv-needcurrentdirectoryforexepathw）。
 */
const NO_CWD_SEARCH = 'NoDefaultCurrentDirectoryInExePath';

export function claudeEnv(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const prefixes = ['ANTHROPIC_', 'CLAUDE_', ...PROVIDER_PREFIXES.flatMap(([flag, kept]) => (env[flag] ? kept : []))];
  return {
    ...withoutSecrets(env, (name) => prefixes.some((prefix) => name.toUpperCase().startsWith(prefix))),
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
    ...(platform === 'win32' ? { [NO_CWD_SEARCH]: '1' } : {}),
  };
}
