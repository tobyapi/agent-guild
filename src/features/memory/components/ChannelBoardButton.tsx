import { useState } from 'react';
import { Icon, IconButton } from '@/shared/ui';
import { tBoard } from '../i18n/board';
import type { BoardAuthor } from '../model/board';
import { BoardDialog } from './BoardDialog';

export interface ChannelBoardButtonProps {
  channel: { id: string; name: string };
  /** 行を書いたエージェントの名前を引く一覧（削除済みのエージェントも含めて渡す） */
  agents: readonly BoardAuthor[];
}

/** チャンネルヘッダーの「黒板」: 押すと、そのチャンネルのメンバー全員で共有するメモを開く */
export function ChannelBoardButton({ channel, agents }: ChannelBoardButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton label={tBoard('title')} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="board" />
      </IconButton>
      {open && <BoardDialog channel={channel} agents={agents} onClose={() => setOpen(false)} />}
    </>
  );
}
