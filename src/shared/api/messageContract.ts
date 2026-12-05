import type { AttachmentInput, Message } from '@/shared/types/domain';

export interface MessageCommands {
  list_messages: { args: { channelId: string; beforeSeq: number | null; limit: number | null }; result: Message[] };
  /** 画像・ファイルだけの発言は content が空でよい */
  send_message: { args: { channelId: string; content: string; attachments: AttachmentInput[] }; result: Message };
  list_choice_activity: {
    args: { beforeSeq: number | null; legacyBeforeMs: number; limit: number };
    result: Message[];
  };
  send_choice_answer: { args: { channelId: string; questionId: string; label: string }; result: Message };
}
