# 契約の実例（ゴールデンフィクスチャ）

- `ipc/*.json` … React ⇄ Rust の値の実例（型の正は `src/shared/types/domain/`）。
  - Rust: guild-domain のテストが各ファイルを対応する型に読み込み、書き戻した JSON が元と**値として一致**することを検査する。
    さらに `snapshot.json` の `templates` は guild-domain のテンプレート表と説明文まで含めて完全に一致すること。
  - TS: vitest のテストが各ファイルを読み、対応する型に `satisfies` で合うことを検査する。
- `runner/*.jsonl` … Rust ⇄ ランナーのプロトコルの実例（型の正は `agent-runner/src/protocol.ts`）。1行1メッセージ。
  - runner-client と agent-runner の両方のテストが同じファイルを読む。
- `behavior/*.json` … Rust と TS の両方に実装がある規則の実例（入力と、期待する結果）。正は Rust の guild-domain で、
  TS 側（画面の `src/shared/lib/` と、ブラウザ用のモック `src/shared/api/mock/`）が同じ結果を出すことを検査する。
  - Rust: guild-domain のテスト（`tests/domain/behavior.rs`）が各例を実行し、結果が一致することを検査する。
  - TS: vitest のテスト（`*.behavior.test.ts` と `mock/notices.test.ts`）が同じファイルを読んで同じ検査をする。

| ファイル | 型 |
|---|---|
| ipc/snapshot.json | Snapshot（エージェントと me の frame、生成したアイコンの枠 frames を含む。frames の要素は generate_avatar_frame の戻り値 CustomFrame と同じ形。kind が svg なら svg を持ち、png なら絵は get_frame_image で取る） |
| ipc/templates-ko.json | AgentTemplate[]（韓国語で取得した役割テンプレート） |
| ipc/agent-input.json | AgentInput（自発活動の種類 autonomyMode と、4層ペルソナ persona を含む） |
| ipc/messages.json | Message[]（リアクション reactions の付いた発言を含む。react_to_message の戻り値と message-updated のペイロードも Message） |
| ipc/skill.json / ipc/skill-linked.json / ipc/skill-builtin.json / ipc/skill-input.json | Skill（アプリ内）/ Skill（ライブラリにリンク）/ Skill（内蔵スキルを参照）/ SkillInput |
| ipc/builtin-skills.json | BuiltinSkill[]（list_builtin_skills） |
| ipc/skill-library.json | SkillLibrary |
| ipc/delegation.json | Delegation（list_delegations の要素・delegation-changed のペイロード） |
| ipc/activity-state.json | ActivityState（activity-changed のペイロード） |
| ipc/skills-changed.json | { agentId }（skills-changed のペイロード） |
| ipc/storage-info.json | StorageInfo |
| ipc/cli-update-report.json | CliUpdateReport（update_backend_cli の結果。status は updated / latest / failed / busy） |
| ipc/update-status.json | UpdateStatus（check_update） |
| ipc/boot-status-recovery.json | BootStatus |
| ipc/command-error.json | CommandError（validation の例。field はどの入力のことか） |
| ipc/theme-candidate.json | `generate_theme` が返す JSON 文字列の中身。guild-application とフロントエンドの候補検証で共用 |
| ipc/mascot-images.json | マスコット画像の生成・一覧・取得の引数と戻り値。生成の戻り値と取得の引数は UUID。取得の戻り値は PNG data URL。 |
| ipc/run-limits.json | RunLimits（実行時間と同時実行数。null は制限なし） |
| ipc/worktree-home.json | WorktreeHome（git worktree の置き場。path が null なら既定の defaultPath） |
| ipc/desktop-notifications.json | boolean（通知の有効／無効。Rust と TS の IPC 契約テスト） |
| ipc/open-local-path.json | Markdown のローカルリンク、クリックで渡す `open_local_path` の引数、成功時の `null` |
| ipc/memory-ledger.json | MemoryLedger（get_memory_ledger。本人の刻印・エピソード・氷室と、各層の容量、MEMORY.md の字数） |
| ipc/memory-board.json | MemoryCard[]（list_board。チャンネルの黒板。人間が書いたものは agentId が null） |
| ipc/memory-card-input.json / ipc/memory-card-patch.json | MemoryCardInput（add_memory の input）/ MemoryCardPatch（update_memory の patch。null の項目は変えない） |
| ipc/memory-changed.json | { agentId, channelId }（memory-changed のペイロード） |
| ipc/prompt-gauge.json | PromptGauge（measure_agent_prompt） |
| ipc/agent-expressions.json | AgentExpressions（get_agent_expressions・set_agent_expression・generate_agent_expressions。スロット → data URL） |
| runner/requests.jsonl | RunnerRequest（run / image / login / cancel / probe / setLanguage / shutdown / apiKey / backendAuthMode / background / backgroundCancel / theme / approvalResponse） |
| runner/events.jsonl | RunnerEvent（ready / backends / activity / post / result / error）。ready の BackendInfo は permissionRules・midRunPost と、バックエンドごとの違いの申告（toolsOption・local・frameGeneration・backgroundGeneration・themeGeneration・setup）を含む |

| behavior/windows-bash.json | Windows の Claude の追加同意を表す OptionSpec。ランナー・画面・Rust で設定キーを照合し、初期値と同意の扱いを検査する。 |
| behavior/mentions.json | メンション解析（design.md §8）: エージェントと本文 → 呼ばれた相手の ID。Rust `parse_mentions` / TS `parseMentions` |
| behavior/tasks.json・behavior/tasks-agents.json | tasks ブロックの読み取り（design.md §7.1）: 本文 → サブタスク・割り振れなかった名前・上限を超えた名前（ブロックがなければ null）。Rust `parse_tasks` / TS `parseTasks`・`findTasksBlock` |
| behavior/notices.json | システム発言と注記の文面（言語のコードごと: `{ "ja": {...}, "en": {...}, ... }`）。Rust `conversation::notices`・`delegation::SubtaskNote` / TS `mock/notices.ts` |
| behavior/notifies.json | 最終返答の notify ブロックの入力と期待値。解析・実行は Rust のみ。ブラウザモックはOS通知を実装しないため、TSにパーサは複製しない。 |
| behavior/channel-icons.json | チャンネルのアイコンの規則: 入力 → 正規化したアイコン（空は「なし」）、不正なら null。Rust `normalize_channel_icon`（`tests/domain/channel_icon.rs`）/ TS `normalizeChannelIcon`（`shared/lib/channelIcon.ts`。画面とモック） |
| behavior/reactions.json | 相槌と人間のリアクションに使える絵文字の一覧（順番も含めて一致）と、使えない例。Rust `REACTIONS`・`is_reaction_emoji`（`tests/domain/pass_react.rs`）/ TS `REACTION_EMOJIS`・`isReactionEmoji`（`src/shared/lib/reactions.ts`） |
| behavior/persona.json | 人格の正規化: 入力 → 保存する形（仕事ルールが長すぎれば null）。`repeatInstructions` は、その回数だけ文字を並べた仕事ルールに置き換える。Rust `Persona::normalize`（`tests/domain/persona.rs`）/ TS `normalizePersona`（`src/shared/lib/persona.ts`） |

契約を変えたら、この表とフィクスチャを同じ変更で直すこと。規則（メンション・tasks ブロック・お知らせの文面）を変えたら、
`behavior/` の実例と、Rust・TS の両方の実装を同じ変更で直すこと。

`behavior/role-permissions.json` は、役割で決まる権限（`permissions`。同じ役割ならどのバックエンドでも同じ）と、そのバックエンドで実際に使える操作（`usable`。権限の部分集合）の共有実例。Rust の保存・実行、ランナーの絞り込み、TypeScript の編集画面で同じ結果を検査する。
