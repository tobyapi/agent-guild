// 更新ボタン（update_backend_cli）。モックは版の文字だけを変え、更新中の実行は待たせない（本物はランナーが待たせる）。
import type { CliUpdateReport } from '@/shared/types/domain';
import { HUMAN_ID, SYSTEM_ID } from '@/shared/types/domain';
import { cliInUse, cliLatest, cliUpdated } from '../cliNotices';
import { emitStateChanged, fail, postMessage, requireChannel } from '../runtime';
import type { HandlerGroup, MockRuntime } from './types';

const UPDATE_MS = 1500;
const OLD_VERSION = '2.1.319';
const NEW_VERSION = '2.1.358';

const updated = new WeakSet<object>();

function inUse({ state, conversation }: MockRuntime, backendId: string): boolean {
  return conversation.activityState().activities.some(({ agentId }) => {
    const agent = state.agents.find((candidate) => candidate.id === agentId);
    return agent?.backend === backendId;
  });
}

export const cliUpdateHandlers: HandlerGroup<'update_backend_cli'> = {
  update_backend_cli({ channelId, messageId, backendId }, runtime) {
    requireChannel(runtime, channelId);
    const spec = runtime.state.backends.find((backend) => backend.id === backendId)?.setup.update;
    const { messages } = runtime.state;
    const button = messages.find((message) => message.id === messageId && message.channelId === channelId);
    const done = messages.some((message) => message.authorId === SYSTEM_ID && message.replyToId === messageId);
    const signalled = button && ![HUMAN_ID, SYSTEM_ID].includes(button.authorId) && button.kind === 'chat';
    if (!spec || !signalled || !button.content.includes(spec.signal) || done) {
      return fail('validation', 'このボタンからは更新できません');
    }
    if (inUse(runtime, backendId)) return { status: 'busy', message: cliInUse(spec.cli) };
    return new Promise<CliUpdateReport>((resolve) => {
      runtime.env.schedule(UPDATE_MS, () => {
        const report: CliUpdateReport = updated.has(runtime.state)
          ? { status: 'latest', message: cliLatest(spec.cli, NEW_VERSION) }
          : { status: 'updated', message: cliUpdated(spec.cli, OLD_VERSION, NEW_VERSION) };
        updated.add(runtime.state);
        postMessage(runtime, {
          channelId,
          authorId: SYSTEM_ID,
          content: report.message,
          kind: 'system',
          rootId: button.rootId,
          replyToId: messageId,
        });
        emitStateChanged(runtime);
        resolve(report);
      });
    });
  },
};
