import { useMemo } from 'react';
import { useAgentExpression } from '@/features/agents';
import { MemberAvatar } from '@/features/frames';
import { useExpressiveness } from '@/features/runtime';
import type { ExpressionSlot, Message } from '@/shared/types/domain';
import type { AuthorView } from '../model/authors';
import { expressionFace, messageExpression } from '../model/expressionFace';
import { FaceAvatar } from './FaceAvatar';

export interface MessageAvatarProps {
  message: Message;
  author: AuthorView;
  className?: string;
}

/**
 * 発言のまとまりの先頭のアバター。本文の :emote の気分に合う表情にする（docs/design.md「表情の差分」）。
 * 気分がない発言・人間・削除済みのエージェントは、通常のアバターをそのまま出す（表情も全体設定も読まない）
 */
export function MessageAvatar({ message, author, className }: MessageAvatarProps) {
  const slot = useMemo(() => messageExpression(message, author), [message, author]);
  if (slot !== null) {
    return <MoodAvatar agentId={message.authorId} author={author} slot={slot} className={className} />;
  }
  return (
    <MemberAvatar
      avatar={author.avatar}
      name={author.name}
      color={author.color}
      frame={author.frame}
      human={author.human}
      deleted={author.deleted}
      className={className}
    />
  );
}

interface MoodAvatarProps {
  agentId: string;
  author: AuthorView;
  slot: ExpressionSlot;
  className?: string;
}

/** 気分のある発言のアバター: 表情の絵があればそれを、なければ通常の顔に印を重ねる。全体設定が「静寂」なら通常の顔のまま */
function MoodAvatar({ agentId, author, slot, className }: MoodAvatarProps) {
  const level = useExpressiveness();
  const image = useAgentExpression(agentId, level === 'quiet' ? null : slot);
  return (
    <FaceAvatar
      face={expressionFace(author.avatar, slot, image, level)}
      name={author.name}
      color={author.color}
      frame={author.frame}
      className={className}
    />
  );
}
