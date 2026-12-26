// 1ジョブの実行（ランナーの代わり）: activity を順に出し（そのあいだに途中の投稿もして）から、返答を投稿する。
// 割り振れるエージェント（canDelegate）の返答に tasks ブロックがあれば、投稿の前に読んで割り振りの id を結ぶ。
import { behaviorIn } from '@/shared/lib/channelRoles';
import type { Agent, Message, MessageKind } from '@/shared/types/domain';
import { parseTasks } from '../delegation/tasks';
import type { ParsedTasks } from '../delegation/tasks';
import { didNotAnswer, failed } from '../notices';
import { activeAgents, postMessage } from '../runtime';
import type { Cancel, MockCore } from '../runtime';
import { planReply } from './replies';
import type { ReplyPlan } from './replies';
import type { MockJob } from './routing';

/** activity を切り替える間隔（ms） */
export const STEP_MS = 700;

/**
 * - reply: 返答を投稿した（tasks は読んだ tasks ブロック。なければ null）
 * - pass: [PASS] などで投稿しなかった
 * - failed: 失敗してエラー発言を残した
 */
export type JobOutcome =
  | { type: 'reply'; message: Message; tasks: ParsedTasks | null }
  | { type: 'pass'; note: string }
  | { type: 'failed'; note: string; message: Message };

export interface JobCallbacks {
  onActivity: (detail: string) => void;
  onDone: (outcome: JobOutcome) => void;
}

/** 実行できない理由（ランナーが動いていない・バックエンドの準備ができていない）。実行できれば null */
function unavailableReason(core: MockCore, agent: Agent): string | null {
  if (core.state.runtime.state !== 'ready') {
    return 'エージェントの実行環境が起動していません。しばらく待ってから話しかけてください。';
  }
  const backend = core.state.backends.find((candidate) => candidate.id === agent.backend);
  if (!backend) return `バックエンド「${agent.backend}」が見つかりません。`;
  if (backend.status !== 'ready') return `${backend.label} の準備ができていません。${backend.statusMessage}`;
  return null;
}

function post(
  core: MockCore,
  job: MockJob,
  content: string,
  kind: MessageKind,
  delegationId: string | null = null,
): Message {
  return postMessage(core, {
    channelId: job.channelId,
    authorId: job.agentId,
    content,
    kind,
    replyToId: job.triggers.at(-1)?.id ?? null,
    depth: job.depth,
    delegationId,
    ...(job.rootId === null ? {} : { rootId: job.rootId }),
  });
}

function finish(core: MockCore, job: MockJob, agent: Agent, plan: ReplyPlan): JobOutcome {
  if (plan.content.trim() === '[PASS]') return { type: 'pass', note: didNotAnswer(agent.name) };
  const tasks = inChannel(core, job.channelId, agent).canDelegate
    ? parseTasks(plan.content, activeAgents(core), agent.id)
    : null;
  const delegationId = tasks && tasks.entries.length > 0 ? core.env.newId() : null;
  return { type: 'reply', message: post(core, job, plan.content, plan.kind, delegationId), tasks };
}

/** 途中の投稿（kind=progress。振り分けない）を、最後の返答より前に順に出す */
function scheduleProgress(core: MockCore, job: MockJob, plan: ReplyPlan | null, finishAt: number): Cancel[] {
  return (plan?.progress ?? []).map((content, index) =>
    core.env.schedule(Math.min(STEP_MS * (index + 1.5), finishAt - 1), () => {
      post(core, job, content, 'progress');
    }),
  );
}

function membersOf(core: MockCore, channelId: string): Agent[] {
  const channel = core.state.channels.find((candidate) => candidate.id === channelId);
  return activeAgents(core).filter((agent) => channel?.memberIds.includes(agent.id));
}

/** そのチャンネルでの役割のスイッチを重ねたエージェント */
function inChannel(core: MockCore, channelId: string, agent: Agent): Agent {
  const channel = core.state.channels.find((candidate) => candidate.id === channelId);
  if (!channel) return agent;
  const { unmentioned, consultable, canDelegate } = behaviorIn(channel, agent, core.state.templates);
  return { ...agent, unmentioned, consultable, canDelegate };
}

/** ジョブを始める。戻り値で中断できる（中断したら投稿も振り分けもしない） */
export function runJob(core: MockCore, job: MockJob, agent: Agent, callbacks: JobCallbacks): Cancel {
  const reason = unavailableReason(core, agent);
  const plan =
    reason === null
      ? planReply({
          job,
          agent: inChannel(core, job.channelId, agent),
          agents: activeAgents(core).map((other) => inChannel(core, job.channelId, other)),
          members: membersOf(core, job.channelId).map((other) => inChannel(core, job.channelId, other)),
          skills: core.state.skills,
        })
      : null;
  const details = plan?.steps ?? ['考え中…'];
  const minutes = core.state.runLimits?.timeoutMinutes;
  const completeAt = details.length * STEP_MS;
  const timeoutAt = minutes == null ? Infinity : minutes * 60_000;
  const finishAt = Math.min(completeAt, timeoutAt);
  const cancels = details
    .slice(0, Math.ceil(finishAt / STEP_MS))
    .map((detail, index) => core.env.schedule(index * STEP_MS, () => callbacks.onActivity(detail)));
  cancels.push(...scheduleProgress(core, job, plan, finishAt));
  cancels.push(
    core.env.schedule(finishAt, () => {
      if (plan && completeAt < timeoutAt) {
        callbacks.onDone(finish(core, job, agent, plan));
        return;
      }
      const error = timeoutAt <= completeAt ? `時間切れで実行を中断しました（${minutes}分）` : (reason ?? '');
      const message = post(core, job, error, 'error');
      callbacks.onDone({ type: 'failed', note: failed(agent.name), message });
    }),
  );
  return () => cancels.forEach((cancel) => cancel());
}
