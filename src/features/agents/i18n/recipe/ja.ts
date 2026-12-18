// agents の人格レシピ（書き出し・読み込み・複製）と、編集画面の補助操作の文言（日本語。キーの正）
export const ja = {
  heading: '人格レシピ',
  hint: '名前・見た目・人格・口調を1つのファイルにします。AI・権限・タグ・振る舞いは含みません。',
  export: 'レシピを書き出す',
  exporting: '書き出し中…',
  import: 'レシピを読み込む',
  duplicate: '複製',
  exported: 'レシピを書き出しました: {path}',
  imported: '「{name}」のレシピを当てはめました。保存すると確定します。',
  importedUnnamed: 'レシピを当てはめました。保存すると確定します。',
  duplicating: '{name}の複製を下書きにしました。保存すると、新しいエージェントとして加わります。',
  // 複製の名前
  copyName: '{name}のコピー',
  copyNameNumbered: '{name}のコピー{n}',
  // 読み込めないとき（何が起きたか → どうすればよいか）
  tooLarge: 'ファイルが大きすぎます（{size} KiB まで）。人格レシピのファイルを選んでください。',
  notJson: 'JSON として読めないファイルです。.guild-persona.json のファイルを選んでください。',
  wrongFormat: 'AIギルドの人格レシピではありません。.guild-persona.json のファイルを選んでください。',
  invalid: '{fields}の値が正しくないため、読み込めませんでした。書き出し直したレシピを選んでください。',
  readFailed: 'ファイルを読めませんでした。もう一度選んでください。',
  exportInvalid: '{fields}を直すと、レシピを書き出せます。',
  fieldSeparator: '・',
  // レシピの項目の名前（読み込めない項目の案内に使う）
  fieldName: '名前',
  fieldAvatar: 'アバター',
  fieldColor: '個人色',
  fieldFrame: 'アイコンの枠',
  fieldRole: '担当',
  fieldExpertise: '得意分野',
  fieldPersonality: '性格',
  fieldTone: '口調',
  fieldVoice: '会話の文体',
  fieldInstructions: '個別の仕事ルール',
  fieldPersona: '人格の設定',
  // 編集画面の補助操作
  memoryNotebook: '記憶の手帳',
};
