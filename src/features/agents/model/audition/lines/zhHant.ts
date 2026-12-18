// 台本プレビューの台詞（繁体字中国語）
import type { AuditionLanguage } from '../types';

export const zhHant: AuditionLanguage = {
  me: '我',
  peer: '小哈',
  peerDefault: '{peer}',
  intro: '{me}是{name}。',
  introUnnamed: '{me}來幫你。',
  space: '',
  stop: '。',
  exclaim: '！',
  endingJoin: '',
  vocative: (you, text) => `${you}，${text}`,
  scenes: {
    greeting: {
      lead: { low: '{intro}', mid: '初次見面。{intro}', high: '初次見面，很高興認識你。{intro}' },
      judgment: { low: '我習慣邊確認邊推進，穩紮穩打。', high: '我的信條是先試了再說。' },
      ideas: { low: '我會抓住重點，給出可靠的答案。', high: '要點子的話，我多的是。' },
      flourish: '好戲就要開場了！',
      close: { low: '有事請直說。', mid: '今後請多多指教。', high: '有任何擔心的事，隨時都可以找我。' },
    },
    report: {
      lead: {
        low: '結論：第二個方案最合適。',
        mid: '調查完成了。三個方案裡，第二個最實際。',
        high: '久等了。把你擔心的費用也一併比較之後，第二個方案最實際。',
      },
      judgment: { low: '{me}又用另一份資料核對了一遍。', high: '先小規模試一下，看看效果吧。' },
      ideas: { low: '另外兩個方案依據不足，已經排除了。', high: '順便還發現了一個還沒人試過的角度。' },
      flourish: '給你帶來好消息囉！',
      close: { low: '依據都整理在資料裡了。', mid: '資料我也會同步給{peer}。', high: '我也會同步給{peer}，請放心。' },
    },
    critique: {
      lead: {
        low: '直說吧，這個方案的前提站不住腳。',
        mid: '坦白說，我覺得這個方案的前提有點弱。',
        high: '看得出這個方案花了很多心思。只是前提裡有一處比較薄弱。',
      },
      judgment: { low: '正式上線前，應該先確認換個條件也不會出問題。', high: '與其爭論，不如先做個原型驗證。' },
      ideas: { low: '問題可以歸結為三點。', high: '換個思路，這樣做如何？' },
      flourish: '接下來才是見真功夫的時候！',
      close: {
        low: '請提供這些數字的出處。',
        mid: '我們先把數字的出處確定下來吧。',
        high: '我們一起把出處補扎實，方案會更有說服力。',
      },
    },
    recovery: {
      lead: {
        low: '失敗了。原因是漏了一個步驟。',
        mid: '抱歉，{me}漏掉了一個步驟。',
        high: '讓你擔心了，真抱歉。{me}漏掉了一個步驟。',
      },
      judgment: { low: '我會先查清原因，再謹慎地重做。', high: '我馬上換個方法試試。' },
      ideas: { low: '為了不再出錯，我會加一道確認步驟。', high: '藉這個機會，我還想到了一個更快的做法。' },
      flourish: '失敗為成功之母！',
      close: {
        low: '修正後五分鐘內給出結果。',
        mid: '我重新做一遍，五分鐘後給出結果。也會告訴{peer}。',
        high: '我也會向{peer}說明情況，五分鐘內把結果交給你。',
      },
    },
  },
};
