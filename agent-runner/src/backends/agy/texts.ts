// agy（Antigravity CLI）のアダプタの文字列の t()
import { createTranslator } from '../../i18n.ts';

export const t = createTranslator({
  ja: {
    limits: '会話・Web 検索・作業場所のファイルの読み取りに対応。書き込みとコマンドは、この版では使えません。',
    notFound:
      'agy（Antigravity CLI）が見つかりません。公式の手順（https://antigravity.google/docs/cli）でインストールするか、{env} で場所を指定してください。',
    readyAccount:
      'Google アカウント（{tier}）で使えます。会話・Web 検索・作業場所の読み取りだけです（書き込みとコマンドは使えません）',
    readyKey: 'Gemini API キーで使えます。会話・Web 検索・作業場所の読み取りだけです（書き込みとコマンドは使えません）',
    needsLogin:
      'Antigravity（アプリか agy）で Google アカウントにログインするか、{envVar}（Gemini API キー）を設定してください。',
    needsKey: '{envVar}（Gemini API キー）を設定してください。',
    noImages: 'agy: この版では画像を渡せません',
    toolBlocked: 'agy が渡していない道具を使おうとしたため、実行を止めました。',
    readOutside: 'agy が作業場所の外（または確かめられない場所）のファイルを読もうとしたため、実行を止めました。',
    agentNotApplied: 'agy が専用エージェントを使わなかったため、実行を止めました（agy の版を確認してください）。',
    secretLeaked: 'agy の出力に秘密の値が含まれていたため、止めました。',
    exited: 'agy が結果を返さずに終わりました（{code}）: {detail}',
    failed: 'agy: {detail}',
    loginLabel: 'Google アカウントでログイン',
    loginWaiting: '開いた窓の案内に従って Google アカウントでログインしてください。',
    loginIncomplete:
      'ログインを確認できませんでした。Antigravity のアプリでログインしてから、もう一度確認してください。',
    loginWindowFailed: 'ログインの窓を開けませんでした（{reason}）',
  },
  en: {
    limits:
      'Conversation, web search, and reading files in the workspace. Writing and commands are not available in this version.',
    notFound:
      'agy (Antigravity CLI) was not found. Install it with the official steps (https://antigravity.google/docs/cli) or set {env} to its location.',
    readyAccount:
      'Ready with your Google account ({tier}). Conversation, web search, and workspace reads only (no writing or commands)',
    readyKey:
      'Ready with a Gemini API key. Conversation, web search, and workspace reads only (no writing or commands)',
    needsLogin: 'Sign in with your Google account in Antigravity (the app or agy), or set {envVar} (a Gemini API key).',
    needsKey: 'Set {envVar} (a Gemini API key).',
    noImages: 'agy: images are not supported in this version',
    toolBlocked: 'agy tried to use a tool it was not given, so the run was stopped.',
    readOutside:
      'agy tried to read a file outside the workspace (or at a location that could not be checked), so the run was stopped.',
    agentNotApplied: 'agy did not use the dedicated agent, so the run was stopped (check your agy version).',
    secretLeaked: 'The run was stopped because agy printed a secret value.',
    exited: 'agy ended without a result ({code}): {detail}',
    failed: 'agy: {detail}',
    loginLabel: 'Sign in with Google',
    loginWaiting: 'Follow the instructions in the window that opened to sign in with your Google account.',
    loginIncomplete: 'Could not confirm the sign-in. Sign in from the Antigravity app, then check again.',
    loginWindowFailed: 'Could not open the sign-in window ({reason})',
  },
  'zh-Hans': {
    limits: '支持对话、网页搜索和读取工作区的文件。此版本不能写入或运行命令。',
    notFound:
      '找不到 agy（Antigravity CLI）。请按官方步骤（https://antigravity.google/docs/cli）安装，或用 {env} 指定位置。',
    readyAccount: '可使用 Google 账号（{tier}）。仅支持对话、网页搜索和读取工作区（不能写入或运行命令）',
    readyKey: '可使用 Gemini API 密钥。仅支持对话、网页搜索和读取工作区（不能写入或运行命令）',
    needsLogin: '请在 Antigravity（应用或 agy）中登录 Google 账号，或设置 {envVar}（Gemini API 密钥）。',
    needsKey: '请设置 {envVar}（Gemini API 密钥）。',
    noImages: 'agy：此版本不能传入图片',
    toolBlocked: 'agy 试图使用未提供的工具，已停止运行。',
    readOutside: 'agy 试图读取工作区以外（或无法确认位置）的文件，已停止运行。',
    agentNotApplied: 'agy 没有使用专用代理，已停止运行（请检查 agy 的版本）。',
    secretLeaked: 'agy 的输出包含机密值，已停止。',
    exited: 'agy 未返回结果就结束了（{code}）：{detail}',
    failed: 'agy：{detail}',
    loginLabel: '使用 Google 账号登录',
    loginWaiting: '请按打开的窗口中的提示登录 Google 账号。',
    loginIncomplete: '无法确认登录。请先在 Antigravity 应用中登录，然后再次检查。',
    loginWindowFailed: '无法打开登录窗口（{reason}）',
  },
  'zh-Hant': {
    limits: '支援對話、網頁搜尋與讀取工作區的檔案。此版本無法寫入或執行命令。',
    notFound:
      '找不到 agy（Antigravity CLI）。請依官方步驟（https://antigravity.google/docs/cli）安裝，或用 {env} 指定位置。',
    readyAccount: '可使用 Google 帳號（{tier}）。僅支援對話、網頁搜尋與讀取工作區（無法寫入或執行命令）',
    readyKey: '可使用 Gemini API 金鑰。僅支援對話、網頁搜尋與讀取工作區（無法寫入或執行命令）',
    needsLogin: '請在 Antigravity（應用程式或 agy）中登入 Google 帳號，或設定 {envVar}（Gemini API 金鑰）。',
    needsKey: '請設定 {envVar}（Gemini API 金鑰）。',
    noImages: 'agy：此版本無法傳入圖片',
    toolBlocked: 'agy 試圖使用未提供的工具，已停止執行。',
    readOutside: 'agy 試圖讀取工作區以外（或無法確認位置）的檔案，已停止執行。',
    agentNotApplied: 'agy 沒有使用專用代理，已停止執行（請檢查 agy 的版本）。',
    secretLeaked: 'agy 的輸出包含機密值，已停止。',
    exited: 'agy 未傳回結果就結束了（{code}）：{detail}',
    failed: 'agy：{detail}',
    loginLabel: '使用 Google 帳號登入',
    loginWaiting: '請依開啟的視窗中的指示登入 Google 帳號。',
    loginIncomplete: '無法確認登入。請先在 Antigravity 應用程式中登入，然後再次檢查。',
    loginWindowFailed: '無法開啟登入視窗（{reason}）',
  },
  ko: {
    limits: '대화, 웹 검색, 작업 공간의 파일 읽기를 지원합니다. 이 버전에서는 쓰기와 명령을 사용할 수 없습니다.',
    notFound:
      'agy(Antigravity CLI)를 찾을 수 없습니다. 공식 절차(https://antigravity.google/docs/cli)로 설치하거나 {env}로 위치를 지정하세요.',
    readyAccount:
      'Google 계정({tier})으로 사용할 수 있습니다. 대화, 웹 검색, 작업 공간 읽기만 지원합니다(쓰기와 명령은 사용 불가)',
    readyKey: 'Gemini API 키로 사용할 수 있습니다. 대화, 웹 검색, 작업 공간 읽기만 지원합니다(쓰기·명령 불가)',
    needsLogin: 'Antigravity(앱 또는 agy)에서 Google 계정으로 로그인하거나 {envVar}(Gemini API 키)를 설정하세요.',
    needsKey: '{envVar}(Gemini API 키)를 설정하세요.',
    noImages: 'agy: 이 버전에서는 이미지를 전달할 수 없습니다',
    toolBlocked: 'agy가 제공되지 않은 도구를 사용하려 해서 실행을 중지했습니다.',
    readOutside: 'agy가 작업 공간 밖(또는 확인할 수 없는 위치)의 파일을 읽으려 해서 실행을 중지했습니다.',
    agentNotApplied: 'agy가 전용 에이전트를 사용하지 않아 실행을 중지했습니다(agy 버전을 확인하세요).',
    secretLeaked: 'agy의 출력에 비밀 값이 포함되어 중지했습니다.',
    exited: 'agy가 결과 없이 종료되었습니다({code}): {detail}',
    failed: 'agy: {detail}',
    loginLabel: 'Google 계정으로 로그인',
    loginWaiting: '열린 창의 안내에 따라 Google 계정으로 로그인하세요.',
    loginIncomplete: '로그인을 확인하지 못했습니다. Antigravity 앱에서 로그인한 뒤 다시 확인하세요.',
    loginWindowFailed: '로그인 창을 열지 못했습니다({reason})',
  },
});
