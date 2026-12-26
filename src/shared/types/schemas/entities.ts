// domain のエンティティ（エージェント・テンプレート・チャンネル・発言・プロフィール）のスキーマ。スキルは skills.ts。
import type {
  Agent,
  AgentInput,
  AgentTemplate,
  Attachment,
  AgentTemplateDefaults,
  Channel,
  ChannelRole,
  Message,
  MessageKind,
  PermissionKey,
  Permissions,
  Profile,
  Reaction,
  UnmentionedPolicy,
  VoiceSettings,
} from '../domain';
import {
  anything,
  arrayOf,
  boolean,
  nullable,
  number,
  objectOf,
  omitKeys,
  oneOf,
  optional,
  recordOf,
  string,
} from '../schema';
import type { Schema } from '../schema';
import { autonomyMode, personaSchema } from './persona';

export const permissionKey = oneOf<PermissionKey>({
  webSearch: true,
  webFetch: true,
  readFiles: true,
  readAnywhere: true,
  writeFiles: true,
  writeAnywhere: true,
  runCommands: true,
  skills: true,
});

export const permissionsSchema = {
  webSearch: boolean,
  webFetch: boolean,
  readFiles: boolean,
  readAnywhere: boolean,
  writeFiles: boolean,
  writeAnywhere: boolean,
  runCommands: boolean,
  skills: boolean,
} satisfies Schema<Permissions>;

export const unmentionedPolicy = oneOf<UnmentionedPolicy>({ lead: true, answer: true, fallback: true, ignore: true });

export const agentSchema = {
  id: string,
  name: string,
  avatar: string,
  color: string,
  frame: string,
  tags: arrayOf(string),
  role: string,
  personality: string,
  tone: string,
  voice: objectOf<VoiceSettings>({ styles: arrayOf(string) }),
  expertise: string,
  backend: string,
  model: string,
  backendOptions: recordOf(anything),
  permissions: objectOf(permissionsSchema),
  explicitPermissions: optional(arrayOf(permissionKey)),
  legacyPermissions: optional(boolean),
  unmentioned: unmentionedPolicy,
  consultable: boolean,
  canDelegate: boolean,
  autonomyEnabled: boolean,
  autonomyIntervalMin: number,
  autonomyChannelId: nullable(string),
  autonomyMode,
  persona: objectOf(personaSchema),
  lastAutonomousAt: nullable(number),
  createdAt: number,
  deletedAt: nullable(number),
} satisfies Schema<Agent>;

export const agentInputSchema: Schema<AgentInput> = {
  ...omitKeys(agentSchema, ['id', 'createdAt', 'lastAutonomousAt', 'deletedAt', 'permissions', 'legacyPermissions']),
  permissions: optional(objectOf(permissionsSchema)),
};

const templateDefaultsSchema = {
  tags: arrayOf(string),
  role: string,
  expertise: string,
  permissions: objectOf(permissionsSchema),
  unmentioned: unmentionedPolicy,
  consultable: boolean,
  canDelegate: boolean,
  autonomyEnabled: boolean,
} satisfies Schema<AgentTemplateDefaults>;

export const agentTemplateSchema = {
  id: string,
  label: string,
  description: string,
  accent: nullable(string),
  builtinSkills: arrayOf(string),
  roleTags: arrayOf(string),
  roleTexts: arrayOf(string),
  defaults: objectOf(templateDefaultsSchema),
} satisfies Schema<AgentTemplate>;

export const channelRoleSchema = {
  agentId: string,
  role: nullable(string),
  unmentioned: unmentionedPolicy,
  consultable: boolean,
  canDelegate: boolean,
  notify: boolean,
} satisfies Schema<ChannelRole>;

export const channelSchema = {
  historyAfterSeq: optional(number),
  isLobby: boolean,
  id: string,
  name: string,
  topic: string,
  icon: string,
  memberIds: arrayOf(string),
  createdAt: number,
  roles: arrayOf(objectOf(channelRoleSchema)),
} satisfies Schema<Channel>;

export const attachmentSchema = {
  id: string,
  name: string,
  mediaType: string,
  size: number,
} satisfies Schema<Attachment>;

export const messageSchema = {
  id: string,
  seq: number,
  channelId: string,
  authorId: string,
  content: string,
  skillUsage: (value, path) =>
    value === undefined
      ? []
      : nullable(
          objectOf({
            declared: arrayOf(string),
            loaded: arrayOf(string),
            supported: boolean,
            runId: nullable(string),
            interval: (value, path) =>
              value === undefined
                ? []
                : nullable(
                    objectOf({
                      version: number,
                      agentId: string,
                      start: number,
                      end: number,
                      incomplete: boolean,
                      observations: (value, path) =>
                        value === undefined
                          ? []
                          : arrayOf(objectOf({ name: string, toolCallId: string, sequence: number }))(value, path),
                    }),
                  )(value, path),
          }),
        )(value, path),
  attachments: arrayOf(objectOf(attachmentSchema)),
  kind: oneOf<MessageKind>({ chat: true, autonomous: true, progress: true, system: true, error: true }),
  mentions: arrayOf(string),
  replyToId: nullable(string),
  rootId: string,
  depth: number,
  delegationId: nullable(string),
  reactions: optional(arrayOf(objectOf<Reaction>({ actorId: string, emoji: string, note: nullable(string) }))),
  createdAt: number,
} satisfies Schema<Message>;

export const profileSchema = { name: string, avatar: string, color: string, frame: string } satisfies Schema<Profile>;
