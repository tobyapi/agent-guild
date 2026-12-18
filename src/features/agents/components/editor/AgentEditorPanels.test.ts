// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { editorErrorsByTab } from './AgentEditorPanels';

describe('editorErrorsByTab', () => {
  it('個別の仕事ルールのエラー（保存時の field: persona を含む）は人格タブに出す', () => {
    expect(editorErrorsByTab({ persona: '個別の仕事ルールは 4000 文字以内にしてください' }, {})).toEqual(['persona']);
    expect(editorErrorsByTab({ name: '名前を入力してください', persona: '長すぎます', backend: '未設定' }, {})).toEqual(
      ['basics', 'persona', 'brain'],
    );
    expect(editorErrorsByTab({}, {})).toEqual([]);
  });
});
