import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const ko: Messages<typeof ja> = {
  heading: '대본 미리보기',
  scenesLabel: '장면',
  sceneGreeting: '인사',
  sceneReport: '보고',
  sceneCritique: '지적',
  sceneRecovery: '만회',
  titleGreeting: '첫인사',
  titleReport: '조사 완료 보고',
  titleCritique: '전문가의 솔직한 지적',
  titleRecovery: '실수 후의 만회',
  directionTone: '(말투: {text})',
  directionPersonality: '(성격: {text})',
  style: '연출: {title}',
  styleMore: '연출: {title} 외 {count}개',
  plain: 'Smart Work Mode라서 이 장면에서는 개성을 줄이고 간결하게 말합니다.',
  madeByApp: '앱이 조합한 예시입니다. AI는 사용하지 않습니다.',
  test: '실제 목소리 테스트',
  testing: '목소리 테스트 중…',
  testHint: '선택한 AI가 이 장면의 한마디를 실제로 말해 봅니다. 저장하지 않습니다.',
  testBusy: '{backend}에게 말해 달라고 요청하고 있습니다. 최대 2분 정도 걸릴 수 있습니다.',
  testNoBackend: '"{tab}"에서 AI를 선택하면 실제 목소리를 들어 볼 수 있습니다.',
  testUnready: '{backend}을(를) 지금은 사용할 수 없습니다({status}).',
  testAnswer: '{backend}의 답변(저장하지 않음)',
};
