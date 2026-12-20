// BackendInfo のうち、アダプタが申告するバックエンドごとの違い（アプリからのセットアップ）のスキーマ。
import type { ApiKeySpec, BackendSetup, InstallGuide, LoginSpec, StartSpec } from '../domain';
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

export const backendSetupSchema = {
  authMode: optional(oneOf({ desktop: true, api: true })),
  manualCli: optional(objectOf({ binary: string, docsUrl: string, loginCommand: optional(string) })),
  install: nullable(objectOf(installGuideSchema)),
  start: nullable(objectOf(startSpecSchema)),
  login: nullable(objectOf(loginSpecSchema)),
  apiKey: nullable(objectOf(apiKeySpecSchema)),
} satisfies Schema<BackendSetup>;
