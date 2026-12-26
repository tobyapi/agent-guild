// Claude のアダプタが作る、画面に出る文字列（状態の説明・設定項目・ログイン・エラー）。日本語の表が正（キーの一覧）。
export const ja = {
  notFound: 'Claude Code が見つかりません。',
  loginAtRun: 'ログイン状態は実行時に確認します',
  needsLogin: 'Claude を使うには、ブラウザーで Claude のアカウントにログインしてください。',
  needsLoginTerminal: 'ターミナルで `claude auth login` を実行してください。',
  needsApiKey: 'API キーを設定してください。環境変数 ANTHROPIC_API_KEY も使えます。',
  loginFailed: 'Claude にログインできませんでした。ブラウザーを確認して、もう一度お試しください。',
  loginWindowFailed: 'ログインの窓を開けませんでした（{reason}）',
  loginIncomplete: 'Claude のログインが完了しませんでした。開いた窓とブラウザで、ログインを最後まで進めてください',
  loginLabel: 'Claude Code でログイン',
  loginWaiting: '開いた窓とブラウザでログインを進めてください。終わると自動で状態が変わります。',
  maxTurnsLabel: '最大ターン数',
  maxTurnsDescription: '1回の返答でツールを使って往復できる回数の上限。空欄なら上限はありません。',
  maxTurnsReached: '最大ターン数（{maxTurns}）に届いたので止まりました。',
  operationCheckLabel: '操作の確認',
  windowsBashLabel: 'このエージェントで Windows の Bash を隔離なしで許可',
  windowsBashWarning:
    '警告。Git for Windows と、コマンド・ファイルの読み取り・作業場所の外の読み取りの許可が必要です。Bash にはギルドのファイル・通信制限や操作の確認が効きません。コマンドは Windows ユーザーの権限で動き、作業場所の外のファイルを読み書き・削除できます。秘密のファイルや認証用の環境変数を読み取って外部に送信することもできます。全チャンネルの会話や、ほかのエージェントの設定・権限・同意の内容を含むギルドのデータも読み書きできるため、影響はこのエージェントだけにとどまりません。',
  windowsBashStatus:
    'Windows の Bash は既定でオフです。エージェントの「AI と権限」で、「コマンドを実行」のすぐ下の同意をオンにすると、エージェントごとに隔離なしで使えます。',
  operationCheckDescription:
    'Web ページを開く・作業フォルダの外への書き込みの前に、小さいモデル（Haiku）で依頼に沿っているかを確かめ、怪しければ止めます（人間には聞きません）',
  runFailed: 'Claude を実行できませんでした（{detail}）',
  hintAuth:
    'Claude の認証に失敗しました。ターミナルで `claude` を実行してログインするか、環境変数 ANTHROPIC_API_KEY を設定してください。',
  hintAuthWindows:
    'Claude の認証に失敗しました。ターミナルで `claude auth login` を実行してログインするか、環境変数 ANTHROPIC_API_KEY を設定してください。',
  hintRateLimit:
    'Claude の利用上限・レート制限・混雑のため実行できませんでした。少し待ってから再度話しかけてください。',
  hintModelNotFound: '指定したモデルが見つかりません。エージェント設定のモデル名を確認してください。',
  hintDetail: '{hint}（{detail}）',
  failed: 'Claude でエラーが発生しました（{detail}）',
  interrupted: 'Claude の実行が途中で終わりました（{detail}）',
  imageType: '対応していない画像の形式です: {type}',
  imageRead: '添付画像を読めませんでした（{path}）',
  ruleWrite: '作業場所の外への書き込みを許すなら、ファイルの書き込みも許してください',
  ruleCommand:
    'コマンドは作業場所の外も読めるため、コマンドを使うには、ファイルの読み取りと作業場所の外の読み取りも許してください',
  updatePinned:
    'GUILD_CLAUDE_PATH で使う Claude Code が指定されているため、アプリからは更新しません。指定した場所のものを直接更新してください。',
  updateNoVersion: 'Claude Code の版を確かめられませんでした。',
  updateTimedOut: '時間内に終わらなかったので、更新を打ち切りました。',
  updateNotStarted: 'Claude Code を起動できませんでした（{reason}）。',
  updateUnchanged: '版が {version} から変わりませんでした（{detail}）。',
  updateNoDetail: '理由は表示されませんでした',
  updateRetry: '{message}ほかで開いている Claude Code を閉じてから、もう一度押してください。',
  updateWinget:
    'winget で入れた Claude Code は、アプリからは更新できません。ターミナルで `winget upgrade Anthropic.ClaudeCode` を実行してください。',
  updateManaged:
    'この Claude Code は入れたときのツールが版を管理しているので、アプリからは更新できません（{detail}）。そのツールで更新してください。',
};
