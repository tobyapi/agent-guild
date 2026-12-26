// BackendInfo のうち、アダプタが申告するバックエンドごとの違い（アプリからのセットアップ）のスキーマ。
import type {
  ApiKeySpec,
  BackendSetup,
  CliUpdateReport,
  InstallGuide,
  LoginSpec,
  StartSpec,
  UpdateSpec,
} from '../domain';
import { nullable, objectOf, oneOf, optional, recordOf, string } from '../schema';
import type { Schema } from '../schema';

const installGuideSchema = {
  cli: string,
  publisher: string,
  scriptUrl: string,
  shell: string,
  binary: string,
  env: recordOf(string),
  docsUrl: string,
  loginCommand: string,
  windowsCommand: optional(string),
} satisfies Schema<InstallGuide>;

const startSpecSchema = { macBundleId: string } satisfies Schema<StartSpec>;
const loginSpecSchema = { label: string, waiting: string } satisfies Schema<LoginSpec>;
const apiKeySpecSchema = {
  envVar: string,
  issuer: optional(string),
  url: optional(string),
} satisfies Schema<ApiKeySpec>;

const updateSpecSchema = { cli: string, signal: string } satisfies Schema<UpdateSpec>;

export const cliUpdateReportSchema = {
  status: oneOf({ updated: true, latest: true, failed: true, busy: true }),
  message: string,
} satisfies Schema<CliUpdateReport>;

export const backendSetupSchema = {
  authMode: optional(oneOf({ desktop: true, api: true })),
  manualCli: optional(objectOf({ binary: string, docsUrl: string, loginCommand: optional(string) })),
  install: nullable(objectOf(installGuideSchema)),
  start: nullable(objectOf(startSpecSchema)),
  login: nullable(objectOf(loginSpecSchema)),
  apiKey: nullable(objectOf(apiKeySpecSchema)),
  update: optional(objectOf(updateSpecSchema)),
} satisfies Schema<BackendSetup>;
