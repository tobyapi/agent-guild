// コマンドの戻り値とイベントのペイロードの検証表（開発時に、受け取った値が契約に合うかを確かめる）。
// 型は { [C in CommandName]: Validator } なので、コマンドを足して検証を書き忘れるとコンパイルエラーになる。
import {
  anyOf,
  arrayOf,
  boolean,
  nullable,
  nullValue,
  number,
  objectOf,
  recordOf,
  oneOf,
  string,
} from '@/shared/types/schema';
import type { Validator } from '@/shared/types/schema';
import { operationApprovalSchema } from '@/shared/types/schemas/operationApproval';
import { cliUpdateReportSchema } from '@/shared/types/schemas/backendSetup';
import { delegationSchema } from '@/shared/types/schemas/delegation';
import { customFrameSchema, guildProfileSchema } from '@/shared/types/schemas/guild';
import { agentSchema, channelSchema, messageSchema, profileSchema } from '@/shared/types/schemas/entities';
import {
  builtinSkillSchema,
  skillLibrarySchema,
  skillSchema,
  skillsChangedSchema,
} from '@/shared/types/schemas/skills';
import { memoryCardSchema, memoryChangedSchema, memoryLedgerSchema } from '@/shared/types/schemas/memory';
import { agentExpressionsSchema, expressiveness, promptGaugeSchema } from '@/shared/types/schemas/persona';
import { channelStatisticsSchema } from '@/shared/types/schemas/statistics';
import { worktreeHomeSchema } from '@/shared/types/schemas/worktreeHome';
import {
  activityStateSchema,
  bootStatusSchema,
  runLimitsSchema,
  snapshotSchema,
  storageInfoSchema,
  updateStatusSchema,
} from '@/shared/types/schemas/system';
import type { CommandName, EventName } from './contract';

const agent = objectOf(agentSchema);
const channel = objectOf(channelSchema);
const message = objectOf(messageSchema);
const skill = objectOf(skillSchema);
const skillLibrary = objectOf(skillLibrarySchema);
const delegation = objectOf(delegationSchema);
const memoryCard = objectOf(memoryCardSchema);
const localImage = anyOf(
  objectOf({ status: oneOf({ ok: true }), mime: string, base64: string }),
  objectOf({ status: oneOf({ notFound: true }) }),
  objectOf({ status: oneOf({ unsupported: true }) }),
);

export const RESULT_VALIDATORS: { readonly [C in CommandName]: Validator } = {
  get_boot_status: objectOf(bootStatusSchema),
  get_snapshot: objectOf(snapshotSchema),
  get_run_limits: objectOf(runLimitsSchema),
  set_run_limits: nullValue,
  get_global_instructions: string,
  set_global_instructions: nullValue,
  get_worktree_home: objectOf(worktreeHomeSchema),
  set_worktree_home: nullValue,
  get_desktop_notifications: boolean,
  set_desktop_notifications: nullValue,
  create_agent: agent,
  update_agent: agent,
  delete_agent: nullValue,
  run_autonomous: nullValue,
  private_search_panel: nullValue,
  open_agent_workspace: nullValue,
  list_skills: arrayOf(skill),
  save_skill: skill,
  delete_skill: nullValue,
  list_builtin_skills: arrayOf(objectOf(builtinSkillSchema)),
  add_builtin_skill: skill,
  get_skill_library: skillLibrary,
  set_skill_library_dirs: skillLibrary,
  add_library_skill: skill,
  reveal_skill_folder: nullValue,
  create_channel: channel,
  get_channel_statistics: objectOf(channelStatisticsSchema),
  update_channel: channel,
  set_channel_role: channel,
  delete_channel: nullValue,
  add_channel_member: nullValue,
  remove_channel_member: nullValue,
  get_skill_record_truncated: boolean,
  list_messages: arrayOf(message),
  list_choice_activity: arrayOf(message),
  send_choice_answer: message,
  send_message: message,
  get_attachment: string,
  reveal_attachment: nullValue,
  reveal_local_file: nullValue,
  read_local_image: localImage,
  stop_channel: nullValue,
  list_operation_approvals: arrayOf(operationApprovalSchema),
  respond_to_operation_approval: boolean,
  list_delegations: arrayOf(delegation),
  update_profile: objectOf(profileSchema),
  update_guild: objectOf(guildProfileSchema),
  generate_background_image: string,
  generate_mascot_image: string,
  list_mascot_images: arrayOf(string),
  get_mascot_image: string,
  delete_mascot_image: nullValue,
  generate_theme: string,
  cancel_theme_generation: nullValue,
  cancel_background_generation: nullValue,
  generate_avatar_frame: customFrameSchema,
  get_frame_image: string,
  import_background_image: string,
  list_background_images: arrayOf(string),
  get_background_image: string,
  delete_background_image: nullValue,
  cancel_avatar_frame_generation: nullValue,
  delete_avatar_frame: nullValue,
  backend_api_key: string,
  get_backend_auth_modes: recordOf(oneOf({ desktop: true, api: true })),
  set_backend_auth_mode: nullValue,
  refresh_backends: nullValue,
  refresh_quotas: nullValue,
  install_backend_cli: nullValue,
  update_backend_cli: objectOf(cliUpdateReportSchema),
  start_backend: nullValue,
  login_backend: nullValue,
  get_storage_info: objectOf(storageInfoSchema),
  choose_folder: nullable(string),
  export_text_file: nullable(string),
  change_data_dir: nullValue,
  reveal_data_dir: nullValue,
  restart_app: nullValue,
  complete_setup: nullValue,
  set_language: nullValue,
  open_url: nullValue,
  open_local_path: nullValue,
  check_update: objectOf(updateStatusSchema),
  install_update: nullValue,
  get_memory_ledger: objectOf(memoryLedgerSchema),
  list_board: arrayOf(memoryCard),
  add_memory: memoryCard,
  update_memory: memoryCard,
  delete_memory: nullValue,
  forget_memory_topic: number,
  measure_agent_prompt: objectOf(promptGaugeSchema),
  test_agent_voice: string,
  get_expressiveness: expressiveness,
  set_expressiveness: nullValue,
  get_agent_expressions: agentExpressionsSchema,
  set_agent_expression: agentExpressionsSchema,
  generate_agent_expressions: agentExpressionsSchema,
  cancel_expression_generation: nullValue,
  react_to_message: message,
};

export const EVENT_VALIDATORS: { readonly [E in EventName]: Validator } = {
  'message-created': message,
  'message-updated': message,
  'activity-changed': objectOf(activityStateSchema),
  'state-changed': nullValue,
  'skills-changed': objectOf(skillsChangedSchema),
  'skill-library-changed': nullValue,
  'delegation-changed': delegation,
  'operation-approval-changed': operationApprovalSchema,
  'memory-changed': objectOf(memoryChangedSchema),
  'expressions-changed': objectOf(skillsChangedSchema),
};

/** 契約に合わない値を受け取ったら開発者向けに警告する（動作は止めない） */
export function warnIfOffContract(validate: Validator, value: unknown, label: string): void {
  const problems = validate(value, label);
  if (problems.length > 0) console.warn(`[契約のずれ] ${label}\n${problems.join('\n')}`, value);
}
