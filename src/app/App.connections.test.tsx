// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { advance, bootApp, closeApp, openDialog } from './appFlow.test-support';

beforeAll(bootApp, 30_000);
afterAll(closeApp);

it(
  'エージェントの下書きを残したまま対象ツールを設定し、再度開いても入力したキーは表示しない',
  { timeout: 30_000 },
  async () => {
    fireEvent.click(screen.getByRole('button', { name: 'エージェントを追加' }));
    await advance(500);
    const editor = within(openDialog());
    fireEvent.change(editor.getByLabelText('名前'), { target: { value: '接続テスト' } });
    fireEvent.click(editor.getByRole('tab', { name: 'AI と権限' }));
    fireEvent.change(editor.getByRole('combobox', { name: 'バックエンド' }), { target: { value: 'codex' } });
    const openSettings = async () => {
      fireEvent.click(editor.getByRole('button', { name: 'Codex の接続設定' }));
      await advance(500);
      return within(screen.getByRole('dialog', { name: '設定' }));
    };
    const settings = await openSettings();
    expect(settings.getByRole('tab', { selected: true }).textContent).toBe('AI 接続');
    expect(settings.getByRole('button', { name: /^Codex CLI/, expanded: true })).toBeTruthy();
    fireEvent.click(settings.getByRole('button', { name: 'API キー' }));
    await advance(500);
    const key = settings.getByLabelText<HTMLInputElement>('OpenAI の API キー');
    fireEvent.change(key, { target: { value: 'synthetic-test-input' } });
    fireEvent.click(settings.getByRole('button', { name: '保存' }));
    await advance(500);
    expect(settings.getByText('キーを保存済み')).toBeTruthy();
    expect(key.value).toBe('');
    fireEvent.click(settings.getAllByRole('button', { name: '閉じる' })[0]!);
    await advance(500);
    expect(editor.getByLabelText<HTMLInputElement>('名前').value).toBe('接続テスト');
    const reopened = await openSettings();
    expect(reopened.getByRole('button', { name: 'API キー', pressed: true })).toBeTruthy();
    expect(reopened.getByLabelText<HTMLInputElement>('OpenAI の API キー').value).toBe('');
    expect(reopened.getByText('キーを保存済み')).toBeTruthy();
  },
);
