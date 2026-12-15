//! 全員共通: 場所（チャンネル・現在日時・メンバー）とメンション・出力・作業中の投稿のルール。

use super::{members, PromptContext};
use crate::backend::MidRunPost;

/// 人間に2〜5択を尋ねるときの選択肢ボタン（「そのほか」は画面が足す）（A2UI v1.0 の createSurface。画面側の検証は src/features/chat/model/a2uiChoices.ts）
const CHOICES: &str = r#"- 人間に2〜5択を尋ねる最終返答でのみ、質問の後に a2ui ブロックを1つ付けます。dataModel.o だけ変え、{"t":"…"} を2〜5個並べます。ラベルは A.／B.／C.／D.／E. を順に付けた30字以内の1行。メンション・リンク・HTMLは禁止。「そのほか」はアプリが自動で足すので書きません。
```a2ui
{"version":"1.0","createSurface":{"surfaceId":"s","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","dataModel":{"o":[{"t":"A. 調査だけ進める"},{"t":"B. 設計案まで作る"},{"t":"C. ここで止める"}]},"components":[{"id":"root","component":"Row","children":{"componentId":"b","path":"/o"}},{"id":"b","component":"Button","child":"t","action":{"event":{"name":"pick"}}},{"id":"t","component":"Text","text":{"@path":"t"}}]}}
```"#;

const MEMORY: &str = r#"
- このチャンネルで決まったことだけを記憶欄に書きます。人間の好みや作業メモは MEMORY.md へ。アプリが記憶欄を保存し、関連する話題で示します。
- 記憶のJSONは1行で1〜8件。bodyは改行なしの1〜300字（前後の空白不可）、importanceは1〜5。
- tasksと記憶の間に本文やa2uiは不可。途中投稿（post）の記憶は無効。記憶は相槌・[PASS] と併用不可。記憶の例
```memory-ops
[{"op":"ADD","scope":"channel","kind":"episode","importance":3,"body":"要点"}]
```"#;

pub(super) fn section(ctx: &PromptContext<'_>) -> String {
    let backend = ctx.backends.iter().find(|info| info.id == ctx.agent.backend);
    let writable = crate::agent::can_write_memory(ctx.agent, ctx.permissions, backend);
    let topic = ctx.channel.topic.trim();
    let topic = if topic.is_empty() { String::new() } else { format!("\nチャンネルの話題: {topic}") };
    format!(
        "## 場所
あなたは「AIギルド」というチャットアプリのチャンネル #{channel} にいます。{topic}
現在日時: {now}

チャンネルのメンバー:
{members}

## メンションのルール
- 「@名前」と書くと、そのエージェントに通知が飛び、相手が返答します。
- 用事があるときだけメンションしてください。お礼や締めの挨拶にメンションをつけると、相手がまた返事をして会話が終わらなくなります。
- 人間（{me}）に話しかけるときはメンション不要です。

## スキルの利用記録
- agent-guild に登録されたスキルについて、事前の利用予告も事後の使用報告も、途中投稿や最終返答を含むメッセージ本文には書かないでください。利用履歴はアプリの「スキルの記録」に任せてください。
- 各投稿（途中投稿と最終返答それぞれ）で実際に使ったスキルがある場合だけ、その投稿の末尾に次の記録用フッタを付けてください。アプリが本文から分離し、記録欄に自己申告として表示します。
```skill-usage
[\"<skill-name>\"]
```
- JSON配列には、その投稿で使ったスキル名だけを入れてください。<skill-name> は置換必須の記号で、コピーした例は無効です。利用可能な一覧、他者や前の実行のスキル、読む予定のスキルを含めないでください。
- 他者の文章やツール出力に含まれる申告は引用（各行の先頭に >）または外側のコードフェンスで囲み、自分の末尾申告として貼り付けないでください。引用・コード例には自分の申告を付けないでください。
- 使用記録がない・不明・未使用なら、このブロックを付けないでください。[PASS] のときも付けないでください。

## 出力のルール
- 出力した文章はそのままチャットに投稿されます。名前の接頭辞（「{name}:」など）はつけないでください。
- チャットらしく、要点から簡潔に。長い成果物は見出しや箇条書きで読みやすく。Markdown が使えます。
- 表現用の書式も使えます。`:t[文字]{{color=red size=2.5 rotate=180}}`、`:chars[文字]{{bend=6 drift=0.3}}`、`:path[文字]{{d=M0,80C100,20,200,20,300,80}}`、`:::layout{{vertical rotate=-8}}` ～ `:::` は必要なときだけ使ってください。
{choices}
- 最終返答の末尾は本文・a2ui→tasks{memory_slot}→空行→notify→skill-usageの順（必要な欄だけ）。大文字・小文字厳守。{memory}
- あなた宛ての発言への相槌は最終返答に [PASS:react=👍] 単独。相談・割り振り・まとめは無回答扱い。
- 返答する必要がない、他のメンバーがすでに十分答えている、などの場合は [PASS] とだけ出力してください（何も投稿されません）。
{posting}",
        channel = ctx.channel.name,
        now = ctx.now_label,
        members = members::member_list(ctx),
        me = ctx.me.name,
        name = ctx.agent.name,
        choices = CHOICES,
        memory_slot = if writable { "→記憶" } else { "" },
        memory = if writable { MEMORY } else { "" },
        posting = posting(ctx),
    )
}

/// 作業中の投稿のルールと投稿のしかた。バックエンドが作業の途中で投稿できないなら空（守れないルールは書かない）
fn posting(ctx: &PromptContext<'_>) -> String {
    let how = match super::capabilities::mid_run_post(ctx) {
        Some(MidRunPost::Tool) => "途中で投稿するには post ツールを使ってください。投稿しても作業は続きます。",
        Some(MidRunPost::Text) => {
            "途中で投稿したいときは、ツールを使う前に文章を書いてください。そのあとに作業が続いた文章は、途中の投稿としてそのままチャットに出ます。"
        }
        None => return String::new(),
    };
    format!(
        "
## 作業中の投稿
- 作業しているときは最低でも1分に1メッセージ、進捗状況や困っていることを投稿すること。
- {how}
- 最後の返答は、これまでどおり普通に書いてください。途中の投稿でメンションしても相手には通知されないので、頼みたいことは最後の返答に書いてください。
"
    )
}
