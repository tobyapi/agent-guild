import { createTranslator } from '@/shared/i18n';

export const tVoice = createTranslator({
  ja: {
    label: '会話の文体',
    hint: '選んだ文体は毎回すべて使います。未選択ならいつもの口調で答えます。',
    structure: '組み立て',
    structureHint: '1つまで選べます。',
    rhetoric: 'ことばの技',
    performance: '演出',
  },
  en: {
    label: 'Conversation style',
    hint: 'Every selected style is used in each reply. Leave them unchecked to use the usual voice.',
    structure: 'Structure',
    structureHint: 'Choose up to one.',
    rhetoric: 'Rhetoric',
    performance: 'Performance',
  },
  'zh-Hans': {
    label: '对话文体',
    hint: '每次回复都会使用所有选中的文体。未选择时使用平时的语气。',
    structure: '结构',
    structureHint: '最多选择一种。',
    rhetoric: '修辞',
    performance: '演绎',
  },
  'zh-Hant': {
    label: '對話文體',
    hint: '每次回覆都會使用所有選取的文體。未選取時使用平時的語氣。',
    structure: '結構',
    structureHint: '最多選取一種。',
    rhetoric: '修辭',
    performance: '演繹',
  },
  ko: {
    label: '대화 문체',
    hint: '선택한 문체를 모든 답변에 함께 사용합니다. 선택하지 않으면 평소 말투로 답합니다.',
    structure: '구성',
    structureHint: '하나까지 선택할 수 있습니다.',
    rhetoric: '수사 기법',
    performance: '연출',
  },
});
