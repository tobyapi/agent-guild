// Codex のイベントの処理: 項目を途中経過にし、途中の agent_message を投稿にし、最終返答を取り出し、
// 失敗を ErrorCode に対応づける。

import type { ThreadEvent, ThreadItem } from '@openai/codex-sdk';
import type { RunUsage } from '../../protocol.ts';
import { activity } from '../describe.ts';
import { BackendError, classifyErrorText } from '../types.ts';
import { count } from '../../usage.ts';
import { t } from './texts/index.ts';

type ItemPhase = Extract<ThreadEvent, { item: ThreadItem }>['type'];

export function codexError(detail: string): BackendError {
  const text = detail.trim();
  // Windows で CLI のパスが MAX_PATH（260 文字）を超えると、存在していても spawn が ENOENT になる
  const hint = process.platform === 'win32' && /spawn .*ENOENT/.test(text) ? ` ${t('longPath')}` : '';
  return new BackendError(classifyErrorText(text), `${t('runFailed', { detail: text })}${hint}${daybreakHint(text)}`);
}

/**
 * Daybreak（Codex の Cyber の利用枠）に関わる失敗の案内。枠に対応しないモデルで枠を選ぶとサーバーが 403 で
 * 「Daybreak isn't available for this model」を返し、標準の枠でセキュリティらしい内容を送ると「flagged for possible
 * cybersecurity risk」で止められる（どちらも Codex CLI 0.169.1 で実際に見た文言）
 */
function daybreakHint(text: string): string {
  if (/Daybreak isn.t available for this model/i.test(text)) return ` ${t('daybreakModel')}`;
  if (/flagged for possible cybersecurity risk/i.test(text)) return ` ${t('cyberFlagged')}`;
  return '';
}

function describeItem(item: ThreadItem): string | undefined {
  switch (item.type) {
    case 'web_search':
      return activity.webSearch(item.query);
    case 'command_execution':
      return activity.command(item.command);
    case 'file_change':
      return activity.writeFile(item.changes[0]?.path);
    case 'reasoning':
      return activity.thinking();
    default:
      return undefined;
  }
}

/** 作業の項目か（これが来たら、その前の agent_message は途中の投稿だったとわかる）。to-do と警告は作業ではない */
const isWork = (item: ThreadItem): boolean => !['agent_message', 'todo_list', 'error'].includes(item.type);

/**
 * イベントを順に読む。agent_message はいったん手元に置き、あとに作業が続いたら途中の投稿として送る。
 * 最後まで手元に残ったものが最終返答（同じ文章を二重には投稿しない）。
 */
export class EventReader {
  readonly #onActivity: (detail: string) => void;
  readonly #onPost: (text: string) => void;
  /** まだ投稿も返答もしていない、直近の agent_message */
  #held: string | undefined;

  readonly #failure: typeof codexError;
  readonly #onUsage: ((usage: RunUsage) => void) | undefined;

  constructor(
    onActivity: (detail: string) => void,
    onPost: (text: string) => void,
    failure = codexError,
    onUsage?: (usage: RunUsage) => void,
  ) {
    this.#failure = failure;
    this.#onUsage = onUsage;
    this.#onActivity = onActivity;
    this.#onPost = onPost;
  }

  /** 最終返答（最後の agent_message。なければ空） */
  get finalText(): string {
    return this.#held ?? '';
  }

  read(event: ThreadEvent): void {
    switch (event.type) {
      case 'item.started':
      case 'item.updated':
      case 'item.completed':
        this.#item(event.type, event.item);
        return;
      case 'turn.failed':
        throw this.#failure(event.error.message);
      case 'turn.completed':
        this.#onUsage?.({
          inputTokens: count(event.usage?.input_tokens),
          outputTokens: count(event.usage?.output_tokens),
        });
        return;
      case 'error':
        throw this.#failure(event.message);
      default:
        return;
    }
  }

  #item(phase: ItemPhase, item: ThreadItem): void {
    // 通常実行には MCP サーバーを一つも渡さない。設定外の MCP が見えた場合は、作業として受け入れず失敗させる。
    if (item.type === 'mcp_tool_call') throw this.#failure('Unexpected MCP tool call');
    if (item.type === 'agent_message') {
      if (phase !== 'item.completed') return;
      this.#release();
      this.#held = item.text;
      this.#onActivity(activity.writing());
      return;
    }
    if (isWork(item)) this.#release();
    const detail = phase === 'item.completed' ? undefined : describeItem(item);
    if (detail) this.#onActivity(detail);
  }

  /** 手元の agent_message を途中の投稿として送る（空なら送らない） */
  #release(): void {
    const text = this.#held?.trim();
    this.#held = undefined;
    if (text) this.#onPost(text);
  }
}
