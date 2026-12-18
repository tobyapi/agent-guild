import { MemberAvatar } from '@/features/frames';
import { cx } from '@/shared/lib/cx';
import type { AvatarSize } from '@/shared/ui';
import type { Face } from '../model/expressionFace';
import styles from './FaceAvatar.module.css';

export interface FaceAvatarProps {
  /** 出す顔（model/expressionFace.ts の expressionFace が決める） */
  face: Face;
  name: string;
  color: string;
  /** 保存した枠の ID（'' は枠なし） */
  frame: string;
  size?: AvatarSize;
  className?: string;
}

/**
 * 表情つきのエージェントのアバター。表情の絵（face.avatar）を出し、絵がなければ通常の顔に小さな印（face.badge）を重ねる。
 * アバターと同じく装飾として扱い、読み上げない（名前や動作は隣の文字で伝える）
 */
export function FaceAvatar({ face, name, color, frame, size, className }: FaceAvatarProps) {
  if (face.badge === null) {
    return (
      <MemberAvatar avatar={face.avatar} name={name} color={color} frame={frame} size={size} className={className} />
    );
  }
  return (
    <span className={cx(styles.face, className)} data-size={size} data-expression-badge="">
      <MemberAvatar avatar={face.avatar} name={name} color={color} frame={frame} size={size} />
      <span className={styles.badge} aria-hidden="true">
        {face.badge}
      </span>
    </span>
  );
}
