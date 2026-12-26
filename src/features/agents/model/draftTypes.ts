// エージェント編集画面の入力中の値（AgentDraft）の形。作り方・変え方は draft.ts。
import type { Agent } from '@/shared/types/domain';
import type { OptionValues } from './backendOptions';

export interface AgentDraft {
  name: string;
  avatar: string;
  color: string;
  /** アイコンの枠の ID（空は枠なし） */
  frame: string;
  tags: string[];
  role: string;
  personality: string;
  tone: string;
  voice: Agent['voice'];
  expertise: string;
  backend: string;
  model: string;
  /** 推論の深さ（空なら既定。backendOptions の effort に保存する） */
  effort: string;
  /** 利用枠（空なら既定。backendOptions の accessProgram に保存する） */
  accessProgram: string;
  /** バックエンド固有設定の入力値（OptionSpec.key → 値） */
  optionValues: OptionValues;
  /** 保存する形の固有設定（バックエンドの一覧が届いていない・途切れたときは、これをそのまま保存する） */
  storedOptions: Record<string, unknown>;
  /** storedOptions を optionValues に写したか（一覧が届く前に編集画面を開くと false。届いたら写す） */
  optionsLoaded: boolean;
  permissions: Agent['permissions'];
  explicitPermissions: NonNullable<Agent['explicitPermissions']>;
  /** この画面で権限のスイッチを操作したか（複製で引き継いだだけの explicitPermissions と区別する） */
  permissionsEdited: boolean;
  /** 複製の元の人の権限。役割の初期値をこの範囲に絞る（権限のスイッチと「役割の初期値に戻す」では広げられる） */
  permissionLimit: Agent['permissions'] | null;
  legacyPermissions: boolean;
  unmentioned: Agent['unmentioned'];
  consultable: boolean;
  canDelegate: boolean;
  autonomyEnabled: boolean;
  /** 入力中は文字列で持つ */
  autonomyIntervalMin: string;
  autonomyChannelId: string | null;
  autonomyMode: Agent['autonomyMode'];
  /** 4層ペルソナのうち、仕事ルール・思考コンパス・呼称・濃さ・場面の使い分け・音色 */
  persona: Agent['persona'];
}

export type DraftUpdate = <K extends keyof AgentDraft>(key: K, value: AgentDraft[K]) => void;
