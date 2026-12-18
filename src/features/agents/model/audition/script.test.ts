// 台本プレビュー: 呼称・思考コンパス・個性の濃さ・場面の使い分けが台詞に出て、どの言語でも空にならない
import { describe, expect, it } from 'vitest';
import { defaultPersona } from '@/shared/lib/persona';
import { voiceModesIn } from '@/shared/lib/voice';
import type { Language, Persona } from '@/shared/types/domain';
import { AUDITION_SCENES, auditionScript, type AuditionSource } from './script';

type PersonaPatch = Partial<Omit<Persona, 'axes' | 'address'>> & {
  axes?: Partial<Persona['axes']>;
  address?: Partial<Persona['address']>;
};

function source(persona: PersonaPatch = {}, overrides: Partial<AuditionSource> = {}): AuditionSource {
  const base = defaultPersona();
  return {
    name: 'ルナ',
    personality: '',
    tone: '',
    voice: { styles: [] },
    persona: {
      ...base,
      ...persona,
      axes: { ...base.axes, ...persona.axes },
      address: { ...base.address, ...persona.address },
    },
    ...overrides,
  };
}

const LANGUAGES: Language[] = ['ja', 'en', 'zh-Hans', 'zh-Hant', 'ko'];

describe('auditionScript', () => {
  it('既定の人格では、名前と既定の一人称で挨拶し、締めを弾ませる', () => {
    expect(auditionScript(source(), 'greeting', 'ja').text).toBe(
      'はじめまして。わたしはルナです。これからよろしくお願いします！',
    );
  });

  it('思考コンパスの軸は、両端でそれぞれ違う台詞になり、指定なしでは何も足さない', () => {
    for (const axis of ['boldness', 'empathy', 'divergence'] as const) {
      const low = auditionScript(source({ axes: { [axis]: -2 } }), 'report', 'ja').text;
      const mid = auditionScript(source(), 'report', 'ja').text;
      const high = auditionScript(source({ axes: { [axis]: 2 } }), 'report', 'ja').text;
      expect(new Set([low, mid, high]).size, axis).toBe(3);
    }
    expect(auditionScript(source({ axes: { boldness: -1 } }), 'report', 'ja').text).toContain('裏を取りました');
    expect(auditionScript(source({ axes: { boldness: 2 } }), 'report', 'ja').text).toContain('小さく試して');
    expect(auditionScript(source({ axes: { empathy: -2 } }), 'report', 'ja').text).toMatch(/^結論から言うと/);
    expect(auditionScript(source({ axes: { divergence: 2 } }), 'critique', 'ja').text).toContain('切り口');
  });

  it('呼称の一人称・呼びかけ・仲間の呼び方・口癖を台詞に入れる', () => {
    const address = { firstPerson: 'ボク', user: 'マスター', peers: '〜先輩', catchphrase: 'よろしくね' };
    const text = auditionScript(source({ address, modulation: 'always' }), 'recovery', 'ja').text;
    expect(text).toMatch(/^マスター、すみません、ボクが手順を1つ飛ばしていました。/);
    expect(text).toContain('ハル先輩にも伝えておきます');
    expect(text.endsWith('よろしくね。')).toBe(true);
  });

  it('「〜」で始まる口癖は語尾として文につなぎ、濃いめなら書き出しにも付ける', () => {
    const address = { catchphrase: '〜なのだ' };
    expect(auditionScript(source({ address }), 'greeting', 'ja').text).toBe(
      'はじめまして。わたしはルナです。これからよろしくお願いしますなのだ！',
    );
    const rich = auditionScript(source({ address, intensity: 'rich' }), 'greeting', 'ja').text;
    expect(rich).toContain('ルナですなのだ。');
    expect(rich).toContain('さあ、楽しくなってきました！');
  });

  it('個性の濃さで、締めの弾み・一言足しが変わる', () => {
    const faint = auditionScript(source({ intensity: 'faint' }), 'greeting', 'ja').text;
    const standard = auditionScript(source({ intensity: 'standard' }), 'greeting', 'ja').text;
    const rich = auditionScript(source({ intensity: 'rich' }), 'greeting', 'ja').text;
    expect(faint.endsWith('お願いします。')).toBe(true);
    expect(standard.endsWith('お願いします！')).toBe(true);
    expect(new Set([faint, standard, rich]).size).toBe(3);
  });

  it('Smart Work Mode では、挨拶と完了の報告で個性を出し、ダメ出しとリカバリーは簡潔に話す', () => {
    const persona: PersonaPatch = { address: { catchphrase: 'よろしくね' }, intensity: 'rich' };
    for (const scene of ['critique', 'recovery'] as const) {
      const plain = auditionScript(source(persona), scene, 'ja');
      expect(plain.plain, scene).toBe(true);
      expect(plain.text, scene).not.toContain('よろしくね');
      expect(plain.text, scene).not.toContain('！');
    }
    for (const scene of ['greeting', 'report'] as const) {
      const rich = auditionScript(source(persona), scene, 'ja');
      expect(rich.plain, scene).toBe(false);
      expect(rich.text, scene).toContain('よろしくね');
    }
    const always = auditionScript(source({ ...persona, modulation: 'always' }), 'recovery', 'ja');
    expect(always.plain).toBe(false);
    expect(always.text).toContain('よろしくね');
  });

  it('空の呼称は既定の言葉に戻し、名前がなくても文が崩れない', () => {
    for (const language of LANGUAGES) {
      for (const scene of AUDITION_SCENES) {
        const { text } = auditionScript(source({}, { name: '  ' }), scene, language);
        expect(text, `${language} ${scene}`).not.toMatch(/\{|\}|undefined|^\s|\s$/);
      }
    }
    expect(auditionScript(source(), 'report', 'ja').text).toContain('ハルさんにも共有しておきます');
    expect(auditionScript(source({}, { name: '' }), 'greeting', 'ja').text).toContain('わたしがお手伝いします。');
  });

  it('5つの言語で、どの場面も空でなく、言語ごとに違う台詞になる', () => {
    for (const scene of AUDITION_SCENES) {
      const texts = LANGUAGES.map((language) => auditionScript(source(), scene, language).text);
      expect(texts.every((text) => text.length > 0)).toBe(true);
      expect(new Set(texts).size).toBe(LANGUAGES.length);
    }
  });

  it('英語は呼びかけを最初の文に添え、韓国語は一人称の助詞を合わせる', () => {
    const captain = source({ address: { user: 'Captain' } }, { name: 'Luna' });
    expect(auditionScript(captain, 'greeting', 'en').text).toMatch(/^Nice to meet you, Captain\. I'm Luna\./);
    const own = source({ address: { firstPerson: 'Yours truly' } }, { name: 'Luna' });
    expect(auditionScript(own, 'greeting', 'en').text).toContain('Yours truly, Luna, at your service.');
    expect(auditionScript(source({}, { name: '루나' }), 'greeting', 'ko').text).toContain('저는 루나입니다.');
    expect(auditionScript(source(), 'recovery', 'ko').text).toContain('제가 단계를');
    expect(auditionScript(source({ address: { firstPerson: '나' } }), 'recovery', 'ko').text).toContain('내가 단계를');
    expect(auditionScript(source({ address: { firstPerson: '소인' } }), 'recovery', 'ko').text).toContain(
      '소인이 단계를',
    );
  });

  it('ト書きは口調を優先し、なければ性格。長ければ切って … を付ける', () => {
    expect(auditionScript(source({}, { tone: 'フランクな丁寧語' }), 'greeting', 'ja').direction).toEqual({
      kind: 'tone',
      text: 'フランクな丁寧語',
    });
    const long = 'あ'.repeat(40);
    expect(auditionScript(source({}, { personality: long }), 'greeting', 'ja').direction).toEqual({
      kind: 'personality',
      text: `${'あ'.repeat(28)}…`,
    });
    expect(auditionScript(source(), 'greeting', 'ja').direction).toBeNull();
  });

  it('演出には、選んだ最初の文体の題と、ほかに選んだ数を出す', () => {
    const [first, second] = voiceModesIn('ja');
    if (!first || !second) throw new Error('文体の一覧が空です');
    const styled = source({}, { voice: { styles: [first.id, second.id] } });
    expect(auditionScript(styled, 'greeting', 'ja').style).toEqual({ title: first.title, more: 1 });
    expect(auditionScript(source(), 'greeting', 'ja').style).toBeNull();
  });
});
