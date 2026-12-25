// query() が流すメッセージの処理: ツール呼び出しを途中経過にし、最終テキストを取り出し、失敗を ErrorCode に対応づける。

import type {
  SDKAssistantMessage,
  SDKAssistantMessageError,
  SDKMessage,
  SDKResultMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { ErrorCode, RunUsage } from '../../protocol.ts';
import { activity, describeTool } from '../describe.ts';
import { BackendError, classifyErrorText } from '../types.ts';
import { POST_TOOL } from './post.ts';
import { t } from './texts/index.ts';
import { claudeUsage } from './usage.ts';
import { observeClaudeRateLimit } from './quota.ts';

const ASSISTANT_ERROR_CODES: Readonly<Record<SDKAssistantMessageError, ErrorCode>> = {
  authentication_failed: 'auth',
  oauth_org_not_allowed: 'auth',
  account_on_hold: 'auth',
  verification_required: 'auth',
  cloud_credential_error: 'auth',
  billing_error: 'rate_limit',
  rate_limit: 'rate_limit',
  overloaded: 'rate_limit',
  model_not_found: 'model_not_found',
  invalid_request: 'internal',
  server_error: 'internal',
  max_output_tokens: 'internal',
  unknown: 'internal',
};

type HintKey = 'hintAuth' | 'hintAuthWindows' | 'hintRateLimit' | 'hintModelNotFound';

/** 失敗の種類に添える案内のキー。認証の案内だけ OS で分ける（Windows は `claude auth login`） */
export function hintKey(code: ErrorCode, platform: NodeJS.Platform = process.platform): HintKey | undefined {
  if (code === 'auth') return platform === 'win32' ? 'hintAuthWindows' : 'hintAuth';
  if (code === 'rate_limit') return 'hintRateLimit';
  if (code === 'model_not_found') return 'hintModelNotFound';
  return undefined;
}

const textOf = (message: SDKAssistantMessage): string =>
  message.message.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('')
    .trim();

function assistantError(message: SDKAssistantMessage, error: SDKAssistantMessageError): BackendError {
  const code = ASSISTANT_ERROR_CODES[error] ?? 'internal';
  const detail = textOf(message) || error;
  const hint = hintKey(code);
  return new BackendError(code, hint ? t('hintDetail', { hint: t(hint), detail }) : t('failed', { detail }));
}

/** assistant メッセージを途中経過として流し、本文があれば返す */
function readAssistant(message: SDKAssistantMessage, onActivity: (detail: string) => void): string[] {
  if (message.error) throw assistantError(message, message.error);
  const paragraphs: string[] = [];
  for (const block of message.message.content) {
    if (block.type === 'tool_use') {
      onActivity(block.name === POST_TOOL ? activity.posting() : describeTool(block.name, block.input));
    } else if (block.type === 'text' && block.text.trim() !== '') {
      paragraphs.push(block.text);
      onActivity(activity.writing());
    }
  }
  return paragraphs;
}

function readResult(message: SDKResultMessage, lastReply: string[], maxTurns: number | undefined): string {
  if (message.subtype === 'success' && !message.is_error) return message.result || lastReply.at(-1) || '';
  if (message.subtype === 'error_max_turns') {
    const lastText = lastReply.join('\n\n').trimEnd();
    const note = t('maxTurnsReached', { maxTurns: maxTurns ?? message.num_turns });
    return lastText ? `${lastText}\n\n${note}` : note;
  }
  const detail = message.subtype === 'success' ? message.result : message.errors.join(' / ') || message.subtype;
  throw new BackendError(classifyErrorText(detail), t('interrupted', { detail }));
}

/** メッセージを最後まで読み、最終テキストを返す（result が来たらそこで終わる。抜けると SDK が子プロセスを片づける） */
export async function consumeMessages(
  messages: AsyncIterable<SDKMessage>,
  onActivity: (detail: string) => void,
  onUsage: (usage: RunUsage) => void,
  maxTurns?: number,
): Promise<string> {
  let lastReply: string[] = [];
  let sawMainModel = false;
  for await (const message of messages) {
    if (message.type === 'assistant') {
      if (!sawMainModel && !message.parent_tool_use_id && message.message.model) {
        sawMainModel = true;
        onUsage({ model: message.message.model });
      }
      const paragraphs = readAssistant(message, onActivity);
      if (paragraphs.length > 0) lastReply = paragraphs;
    } else if (message.type === 'rate_limit_event') {
      observeClaudeRateLimit(message.rate_limit_info);
    } else if (message.type === 'result') {
      onUsage(claudeUsage(message));
      return readResult(message, lastReply, maxTurns);
    }
  }
  return lastReply.at(-1) ?? '';
}
