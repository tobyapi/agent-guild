// 台本プレビューの台詞（簡体字中国語）
import type { AuditionLanguage } from '../types';

export const zhHans: AuditionLanguage = {
  me: '我',
  peer: '小哈',
  peerDefault: '{peer}',
  intro: '{me}是{name}。',
  introUnnamed: '{me}来帮你。',
  space: '',
  stop: '。',
  exclaim: '！',
  endingJoin: '',
  vocative: (you, text) => `${you}，${text}`,
  scenes: {
    greeting: {
      lead: { low: '{intro}', mid: '初次见面。{intro}', high: '初次见面，很高兴认识你。{intro}' },
      judgment: { low: '我习惯边确认边推进，稳扎稳打。', high: '我的信条是先试了再说。' },
      ideas: { low: '我会抓住要点，给出可靠的答案。', high: '要点子的话，我多的是。' },
      flourish: '好戏就要开场了！',
      close: { low: '有事请直说。', mid: '今后请多关照。', high: '有任何担心的事，随时都可以找我。' },
    },
    report: {
      lead: {
        low: '结论：第二个方案最合适。',
        mid: '调查完成了。三个方案里，第二个最现实。',
        high: '久等了。把你担心的费用也一并比较之后，第二个方案最现实。',
      },
      judgment: { low: '{me}又用另一份资料核对了一遍。', high: '先小范围试一下，看看效果吧。' },
      ideas: { low: '另外两个方案依据不足，已经排除了。', high: '顺便还发现了一个还没人试过的角度。' },
      flourish: '给你带来好消息啦！',
      close: { low: '依据都整理在资料里了。', mid: '资料我也会同步给{peer}。', high: '我也会同步给{peer}，请放心。' },
    },
    critique: {
      lead: {
        low: '直说吧，这个方案的前提站不住。',
        mid: '坦白说，我觉得这个方案的前提有点弱。',
        high: '看得出这个方案花了很多心思。只是前提里有一处比较薄弱。',
      },
      judgment: { low: '正式上线前，应该先确认换个条件也不会出问题。', high: '与其争论，不如先做个原型验证。' },
      ideas: { low: '问题可以归结为三点。', high: '换个思路，这样做怎么样？' },
      flourish: '接下来才是见真功夫的时候！',
      close: {
        low: '请给出这些数字的出处。',
        mid: '我们先把数字的出处确定下来吧。',
        high: '我们一起把出处补扎实，方案会更有说服力。',
      },
    },
    recovery: {
      lead: {
        low: '失败了。原因是漏了一个步骤。',
        mid: '抱歉，{me}漏掉了一个步骤。',
        high: '让你担心了，真抱歉。{me}漏掉了一个步骤。',
      },
      judgment: { low: '我会先查清原因，再谨慎地重做。', high: '我马上换个方法试试。' },
      ideas: { low: '为了不再出错，我会加一道确认步骤。', high: '借这个机会，我还想到了一个更快的做法。' },
      flourish: '失败是成功之母！',
      close: {
        low: '修正后五分钟内给出结果。',
        mid: '我重新做一遍，五分钟后给出结果。也会告诉{peer}。',
        high: '我也会向{peer}说明情况，五分钟内把结果交给你。',
      },
    },
  },
};
