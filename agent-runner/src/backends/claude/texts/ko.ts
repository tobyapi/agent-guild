import type { Messages } from '../../../i18n.ts';
import type { ja } from './ja.ts';

export const ko: Messages<typeof ja> = {
  notFound: 'Claude Code을(를) 찾을 수 없습니다.',
  loginAtRun: '로그인 상태는 실행할 때 확인합니다',
  needsLogin: 'Claude를 사용하려면 브라우저에서 Claude 계정에 로그인하십시오.',
  needsLoginTerminal: '터미널에서 `claude auth login`을(를) 실행하세요.',
  needsApiKey: 'API 키를 설정하거나 ANTHROPIC_API_KEY 환경 변수를 사용하세요.',
  loginFailed: 'Claude에 로그인할 수 없습니다. 브라우저를 확인하고 다시 시도하십시오.',
  loginWindowFailed: '로그인 창을 열 수 없습니다({reason})',
  loginIncomplete: 'Claude 로그인이 완료되지 않았습니다. 열린 창과 브라우저에서 로그인을 끝까지 진행하십시오',
  loginLabel: 'Claude Code로 로그인',
  loginWaiting: '열린 창과 브라우저에서 로그인을 진행하십시오. 끝나면 상태가 자동으로 바뀝니다.',
  maxTurnsLabel: '최대 턴 수',
  maxTurnsDescription:
    '한 번의 답변에서 도구를 사용해 주고받을 수 있는 최대 횟수입니다. 비워 두면 횟수 제한이 없습니다.',
  maxTurnsReached: '최대 턴 수({maxTurns})에 도달하여 중지했습니다.',
  operationCheckLabel: '작업 확인',
  windowsBashLabel: '이 에이전트에 Windows Bash 격리 없이 허용',
  windowsBashWarning:
    '경고. Git for Windows와 명령 실행, 파일 읽기, 작업 폴더 외부 읽기 권한이 필요합니다. 길드의 파일 및 통신 제한과 작업 확인은 Bash에 적용되지 않습니다. 명령은 Windows 사용자 권한으로 실행되며 작업 폴더 밖의 파일을 읽고 수정하거나 삭제할 수 있습니다. 기밀 파일과 인증용 환경 변수를 읽어 외부로 전송할 수도 있습니다. 모든 채널의 대화와 다른 에이전트의 설정, 권한, 동의 여부를 포함한 길드 데이터도 읽고 변경할 수 있으므로 이 권한의 영향은 이 에이전트에만 국한되지 않습니다.',
  windowsBashStatus:
    'Windows Bash는 기본적으로 꺼져 있습니다. 에이전트의 "AI 및 권한"에서 "명령 실행" 바로 아래의 동의를 켜면 에이전트별로 격리 없이 사용할 수 있습니다.',
  operationCheckDescription:
    '웹 페이지 열기와 작업 폴더 밖에 쓰기 전에 작은 모델(Haiku)로 요청에 맞는지 확인하고, 의심스러우면 중지합니다(사람에게 묻지 않습니다)',
  runFailed: 'Claude를 실행할 수 없습니다({detail})',
  hintAuth:
    'Claude 인증에 실패했습니다. 터미널에서 `claude`를 실행해 로그인하거나 환경 변수 ANTHROPIC_API_KEY를 설정하십시오.',
  hintAuthWindows:
    'Claude 인증에 실패했습니다. 터미널에서 `claude auth login`을 실행해 로그인하거나 환경 변수 ANTHROPIC_API_KEY를 설정하십시오.',
  hintRateLimit:
    'Claude 사용 한도, 속도 제한 또는 혼잡으로 실행할 수 없습니다. 잠시 기다린 후 다시 메시지를 보내십시오.',
  hintModelNotFound: '지정한 모델을 찾을 수 없습니다. 에이전트 설정의 모델 이름을 확인하십시오.',
  hintDetail: '{hint}({detail})',
  failed: 'Claude에서 오류가 발생했습니다({detail})',
  interrupted: 'Claude 실행이 도중에 끝났습니다({detail})',
  imageType: '지원하지 않는 이미지 형식입니다: {type}',
  imageRead: '첨부 이미지를 읽을 수 없습니다({path})',
  ruleWrite: '작업 공간 밖에 쓰기를 허용하려면 파일 쓰기도 허용하십시오',
  ruleCommand: '명령은 작업 공간 밖도 읽을 수 있으므로, 명령을 허용하려면 파일 읽기와 작업 공간 밖 읽기도 허용하십시오',
  updatePinned:
    'GUILD_CLAUDE_PATH로 Claude Code가 지정되어 있어 앱에서 업데이트하지 않습니다. 지정한 파일을 직접 업데이트하세요.',
  updateNoVersion: 'Claude Code 버전을 확인할 수 없습니다.',
  updateTimedOut: '제한 시간 안에 끝나지 않아 업데이트를 중단했습니다.',
  updateNotStarted: 'Claude Code를 시작할 수 없습니다({reason}).',
  updateUnchanged: '버전이 {version}에서 바뀌지 않았습니다({detail}).',
  updateNoDetail: '이유가 표시되지 않았습니다',
  updateRetry: '{message} 다른 곳에서 열려 있는 Claude Code를 닫은 뒤 다시 눌러 주세요.',
  updateWinget:
    'winget으로 설치한 Claude Code는 앱에서 업데이트할 수 없습니다. 터미널에서 `winget upgrade Anthropic.ClaudeCode`를 실행하세요.',
  updateManaged:
    '이 Claude Code는 설치한 도구가 버전을 관리하므로 앱에서 업데이트할 수 없습니다({detail}). 해당 도구로 업데이트하세요.',
};
