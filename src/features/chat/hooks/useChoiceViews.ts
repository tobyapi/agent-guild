import { useMemo } from 'react';
import type { Channel, Message } from '@/shared/types/domain';
import { pickedAnswer, readQueuedQuestion, useChoiceQueueStore } from '../choiceQueueStore';
import type { AuthorView } from '../model/authors';
import { choiceGate, findActiveProposal, findAnswers, type ChoiceGate } from '../model/choiceRead';

export function useChoiceViews(
  messages: readonly Message[],
  resolveAuthor: (id: string) => AuthorView,
  channel: Channel,
) {
  const active = useMemo(() => findActiveProposal(messages), [messages]);
  const queue = useChoiceQueueStore();
  const legacy = useMemo(
    () => findAnswers(messages, (id) => resolveAuthor(id).name, queue.legacyBeforeMs),
    [messages, resolveAuthor, queue.legacyBeforeMs],
  );
  return (
    message: Message,
    author: AuthorView,
  ): { choiceGate: ChoiceGate; choiceAnswer: number | null | undefined } => {
    const question =
      queue.questions.get(message.id) ?? (queue.replies.has(message.id) ? readQueuedQuestion(message) : null);
    const picked = question ? pickedAnswer(queue, question) : undefined;
    const gate = queue.closed.has(message.id)
      ? 'dismissed'
      : choiceGate(message, author, channel, picked === undefined ? active : null);
    return { choiceGate: gate, choiceAnswer: picked === undefined ? legacy.get(message.id) : picked };
  };
}
