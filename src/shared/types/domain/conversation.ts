import type { UnmentionedPolicy } from './agent';

export interface Channel {
  /** この seq までの履歴をランナーに渡さない（古いバックエンド・モックでは省略可）。 */
  historyAfterSeq?: number;
  id: string;
  name: string;
  topic: string;
  /** 絵文字1つ。空なら画面は # を出す（規則は shared/lib/channelIcon.ts。正は Rust） */
  icon: string;
  /** 最初からあるロビー（消せない） */
  isLobby: boolean;
  /** HUMAN_ID またはエージェントID */
  memberIds: string[];
  createdAt: number;
  /** このチャンネルでの役割の割り当て（エージェントの作成順）。変えるのは set_channel_role だけ */
  roles: ChannelRole[];
}

/** チャンネルでの役割の名前（役割カード）。null は役割なし（名前を呼ばれたときだけ返事する） */
export type RoleName = 'role-manager' | 'role-worker' | 'role-expert' | 'role-ideator';

/** あるエージェントの、あるチャンネルでの役割とスイッチ（行がない人は本人の既定でふるまう） */
export interface ChannelRole {
  agentId: string;
  /** 役割カードの名前。古い行の役割表の id（"manager" など）が来ることもある。null は役割なし */
  role: string | null;
  unmentioned: UnmentionedPolicy;
  consultable: boolean;
  canDelegate: boolean;
  notify: boolean;
}

/** progress は作業の途中の投稿（進捗状況や困っていること。振り分けない） */
export type MessageKind = 'chat' | 'autonomous' | 'progress' | 'system' | 'error';

/** 人間が発言に貼った画像のメタデータ（中身は get_attachment で data URL として取る） */
export interface Attachment {
  id: string;
  /** 表示用の名前（貼り付けた画像は「image.png」など） */
  name: string;
  /** image/png・image/jpeg・image/gif・image/webp */
  mediaType: string;
  /** バイト数 */
  size: number;
}

/** send_message で送る画像。data は中身の base64（data URL の接頭辞は付けない） */
export interface AttachmentInput {
  name: string;
  mediaType: string;
  data: string;
}

export interface SkillUsage {
  declared: string[];
  loaded: string[];
  supported: boolean;
  runId: string | null;
  interval?: {
    version: number;
    agentId: string;
    start: number;
    end: number;
    incomplete: boolean;
    observations?: { name: string; toolCallId: string; sequence: number }[];
  } | null;
}

/** 発言の足元に付く相槌（リアクション札）。同じ人は1つの発言に1つだけ持てる。振り分けは起こさない */
export interface Reaction {
  /** HUMAN_ID またはエージェントID */
  actorId: string;
  /** 使える絵文字は shared/lib/reactions.ts の一覧（正は Rust） */
  emoji: string;
  /** エージェントが添えた一言（人間のリアクションは null） */
  note: string | null;
}

export interface Message {
  id: string;
  /** 全体で単調増加する通し番号。並び順とページングのカーソルはこれを使う（createdAt は表示専用） */
  seq: number;
  channelId: string;
  /** HUMAN_ID / エージェントID / SYSTEM_ID */
  authorId: string;
  content: string;
  /** Absent/null on messages saved before collection was added. */
  skillUsage?: SkillUsage | null;
  /** 人間が貼った画像（貼った順）。人間の発言以外は空 */
  attachments: Attachment[];
  kind: MessageKind;
  /** このメッセージで呼びかけられたエージェントID */
  mentions: string[];
  replyToId: string | null;
  /** 会話の起点（人間の発言・自発投稿）の id。起点自身は自分の id */
  rootId: string;
  /** 人間の発言からの AI 往復回数 */
  depth: number;
  /** この発言（マネージャーの tasks ブロック）から作られた割り振り。なければ null */
  delegationId: string | null;
  /** 付いた順。1つもなければ省略される */
  reactions?: Reaction[];
  createdAt: number;
}

export interface Profile {
  name: string;
  avatar: string;
  color: string;
  /** アイコンの枠の ID（Agent.frame と同じ形。空は枠なし） */
  frame: string;
}
