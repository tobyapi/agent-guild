import { runSeatbeltProcess } from '../command-sandbox/macos-process.ts';
import { OUTPUT_LIMIT } from './limits.ts';

export function sandboxProcess(
  profile: string,
  workspace: string,
  executable: string,
  args: string[],
  signal: AbortSignal,
  input = '',
): Promise<string> {
  return runSeatbeltProcess(
    profile,
    workspace,
    executable,
    args,
    workspace,
    { signal, timeoutMs: 30_000, outputLimit: OUTPUT_LIMIT, node: executable === process.execPath },
    input,
  );
}
