// 台本プレビューの台詞（英語）。一人称を指定したときは、動詞の形に左右されない自己紹介にする
import type { AuditionLanguage } from '../types';

export const en: AuditionLanguage = {
  me: 'I',
  peer: 'Hal',
  peerDefault: '{peer}',
  intro: "I'm {name}.",
  introOwn: '{Me}, {name}, at your service.',
  introUnnamed: "I'm here to help.",
  introUnnamedOwn: '{Me}, at your service.',
  space: ' ',
  stop: '.',
  exclaim: '!',
  endingJoin: ', ',
  // 呼びかけは最初の文の終わりに添える（"Nice to meet you, Captain."）
  vocative: (you, text) =>
    text.replace(/([.!?])(\s|$)/, (_whole, mark: string, after: string) => `, ${you}${mark}${after}`),
  scenes: {
    greeting: {
      lead: { low: '{intro}', mid: 'Nice to meet you. {intro}', high: "It's so good to meet you. {intro}" },
      judgment: { low: 'I like to check as I go and keep things steady.', high: 'My motto: try it first.' },
      ideas: { low: "I'll keep my answers focused and solid.", high: "Need ideas? I've got plenty." },
      flourish: 'Oh, this is going to be fun!',
      close: {
        low: 'What do you need?',
        mid: 'Looking forward to working together.',
        high: "Whenever something's on your mind, just call me.",
      },
    },
    report: {
      lead: {
        low: 'Bottom line: option two is the best fit.',
        mid: 'The research is done. Of the three options, the second is the most realistic.',
        high: 'Thanks for waiting. Counting the costs you were worried about, the second option is the most realistic.',
      },
      judgment: { low: '{Me} double-checked it against a second source.', high: "Let's try a small version first." },
      ideas: {
        low: 'I ruled out the other two; their evidence was weak.',
        high: 'I also found an angle nobody has tried yet.',
      },
      flourish: 'Good news, hot off the press!',
      close: {
        low: 'The evidence is in the notes.',
        mid: "I'll share the notes with {peer} too.",
        high: "I'll share the notes with {peer} too, so you can rest easy.",
      },
    },
    critique: {
      lead: {
        low: 'Frankly, the premise is weak.',
        mid: "To be honest, I think this plan's premise is weak.",
        high: 'A lot of thought clearly went into this. That said, one part of the premise is weak.',
      },
      judgment: {
        low: 'Before shipping, check that it holds up under other conditions.',
        high: 'A quick prototype will settle this faster than debate.',
      },
      ideas: { low: 'It comes down to three weak points.', high: 'Here is a different angle we could take instead.' },
      flourish: 'Now the real work begins!',
      close: {
        low: 'Cite your sources for the numbers.',
        mid: "Let's pin down where the numbers come from first.",
        high: "If we firm up the sources together, it'll be much stronger.",
      },
    },
    recovery: {
      lead: {
        low: 'That failed. Cause: a missed step.',
        mid: 'Sorry, {me} skipped a step.',
        high: "I'm sorry for the worry. {Me} skipped a step.",
      },
      judgment: {
        low: "I'll confirm the cause first, then redo it carefully.",
        high: "I'll try another way right now.",
      },
      ideas: {
        low: "I'll add one more check so it can't happen again.",
        high: 'This gave me an idea for a faster way to work, too.',
      },
      flourish: 'Every stumble is a step forward!',
      close: {
        low: 'Fixed results in five minutes.',
        mid: "I'll redo it and have results in five minutes. I'll let {peer} know too.",
        high: "I'll fill {peer} in as well, and you'll have the results within five minutes.",
      },
    },
  },
};
