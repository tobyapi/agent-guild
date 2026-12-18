// 台本プレビューの台詞（韓国語）。一人称の助詞（은/는・이/가）は最後の音節の終声で選ぶ（저 → 제가 などの形も）
import type { AuditionLanguage } from '../types';

const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;
/** 主語の形が変わる一人称・二人称 */
const SUBJECT_FORMS: Readonly<Record<string, string>> = { 저: '제가', 나: '내가', 너: '네가' };

/** 最後の文字がハングルの音節で、終声（받침）があるか */
function hasFinal(word: string): boolean {
  const code = word.codePointAt(word.length - 1) ?? 0;
  return code >= HANGUL_FIRST && code <= HANGUL_LAST && (code - HANGUL_FIRST) % 28 !== 0;
}

export const ko: AuditionLanguage = {
  me: '저',
  peer: '하루',
  peerDefault: '{peer} 님',
  intro: '{meTopic} {name}입니다.',
  introUnnamed: '{meTopic} 이 팀의 새 에이전트입니다.',
  space: ' ',
  stop: '.',
  exclaim: '!',
  endingJoin: '',
  vocative: (you, text) => `${you}, ${text}`,
  subject: (me) => SUBJECT_FORMS[me] ?? `${me}${hasFinal(me) ? '이' : '가'}`,
  topic: (me) => `${me}${hasFinal(me) ? '은' : '는'}`,
  scenes: {
    greeting: {
      lead: {
        low: '{intro}',
        mid: '처음 뵙겠습니다. {intro}',
        high: '처음 뵙겠습니다. 만나서 정말 반가워요. {intro}',
      },
      judgment: { low: '하나씩 확인하면서 착실하게 진행하는 편이에요.', high: '일단 해 보는 게 제 신조예요.' },
      ideas: { low: '요점을 짚어서 확실한 답을 드릴게요.', high: '아이디어라면 얼마든지 낼 수 있어요.' },
      flourish: '자, 재미있어지기 시작했네요!',
      close: {
        low: '용건부터 말씀하세요.',
        mid: '앞으로 잘 부탁드립니다.',
        high: '신경 쓰이는 일이 있으면 언제든 불러 주세요.',
      },
    },
    report: {
      lead: {
        low: '결론부터 말하면, 두 번째 안이 가장 좋습니다.',
        mid: '조사가 끝났어요. 세 가지 안 중에서 두 번째가 가장 현실적이에요.',
        high: '기다리게 해서 죄송해요. 걱정하시던 비용까지 함께 비교해 보니, 두 번째 안이 가장 현실적이에요.',
      },
      judgment: { low: '혹시 몰라 다른 자료로도 한 번 더 확인했어요.', high: '우선 작게 시도해서 감을 잡아 봐요.' },
      ideas: {
        low: '나머지 두 안은 근거가 약해서 제외했어요.',
        high: '덤으로 아직 아무도 시도하지 않은 방향도 찾았어요.',
      },
      flourish: '좋은 소식을 가져왔어요!',
      close: {
        low: '근거는 자료에 정리해 두었습니다.',
        mid: '자료는 {peer}에게도 공유해 둘게요.',
        high: '{peer}에게도 공유해 둘 테니 안심하세요.',
      },
    },
    critique: {
      lead: {
        low: '솔직히 말해서, 이 안은 전제가 약합니다.',
        mid: '솔직히 말씀드리면, 이 안은 전제가 조금 약한 것 같아요.',
        high: '정말 공들여 다듬으신 게 느껴져요. 다만 전제에 약한 부분이 한 군데 있어요.',
      },
      judgment: {
        low: '실제로 적용하기 전에 다른 조건에서도 버티는지 확인해야 해요.',
        high: '고민하기보다 시제품으로 확인하는 편이 빨라요.',
      },
      ideas: { low: '문제는 세 가지로 좁혀집니다.', high: '대신 이런 방향은 어떨까요?' },
      flourish: '이제부터가 실력을 보여 줄 차례예요!',
      close: {
        low: '수치의 출처를 밝혀 주세요.',
        mid: '먼저 수치의 출처부터 확실히 해 둬요.',
        high: '출처를 함께 보강하면 훨씬 탄탄해질 거예요.',
      },
    },
    recovery: {
      lead: {
        low: '실패했습니다. 원인은 빠뜨린 단계입니다.',
        mid: '죄송해요, {meSubject} 단계를 하나 빠뜨렸어요.',
        high: '걱정을 끼쳐 드려 죄송해요. {meSubject} 단계를 하나 빠뜨리고 말았어요.',
      },
      judgment: { low: '원인을 확인한 뒤에 신중하게 다시 할게요.', high: '바로 다른 방법으로 해 볼게요.' },
      ideas: {
        low: '같은 일이 없도록 확인 단계를 하나 더 넣을게요.',
        high: '이번 기회에 더 빠르게 진행할 방법도 생각해 봤어요.',
      },
      flourish: '실패는 성공의 어머니예요!',
      close: {
        low: '수정해서 5분 뒤에 결과를 내겠습니다.',
        mid: '다시 해서 5분 뒤에 결과를 드릴게요. {peer}에게도 알려 둘게요.',
        high: '{peer}에게도 사정을 전하고, 5분 안에 결과를 전해 드릴게요.',
      },
    },
  },
};
