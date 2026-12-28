// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { advance, bootApp, closeApp, openDialog } from './appFlow.test-support';

beforeAll(bootApp, 30_000);
afterAll(closeApp);

const brain = () => fireEvent.click(within(openDialog()).getByRole('tab', { name: 'AI と権限' }));
const switchNamed = (name: string) => within(openDialog()).getByRole('switch', { name });
const permissionSwitches = () =>
  within(within(openDialog()).getByRole('list', { name: 'できること' })).getAllByRole('switch');
const switchValues = (controls: HTMLElement[]) => controls.map((control) => control.getAttribute('aria-checked'));

it(
  '個別の権限を保存して開き直し、作成中に役割とモデルを変えても、保存したあとも保持する',
  { timeout: 30_000 },
  async () => {
    fireEvent.click(screen.getByRole('button', { name: '作業者を作成' }));
    const dialog = within(openDialog());
    brain();
    fireEvent.change(dialog.getByRole('combobox', { name: 'バックエンド' }), { target: { value: 'codex' } });
    // 作業者の初期値は外の読み取りも許すので、Codex で制限できない操作は残らない
    expect(switchNamed('作業フォルダの外も読む').getAttribute('aria-checked')).toBe('true');
    expect(dialog.queryByText(/では制限できません/)).toBeNull();
    fireEvent.click(switchNamed('Web 検索'));
    expect(dialog.queryByText(/実行を開始できません/)).toBeNull();
    // 明示的にオフにすると、Codex では守れないので起動を拒む
    fireEvent.click(switchNamed('作業フォルダの外も読む'));
    expect(dialog.getByText(/実行を開始できません/)).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: '役割の初期値に戻す' }));
    expect(dialog.queryByText(/実行を開始できません/)).toBeNull();
    fireEvent.click(dialog.getByRole('tab', { name: '基本' }));
    fireEvent.click(dialog.getByRole('radio', { name: /^レビュアー/ }));
    brain();
    const switches = permissionSwitches();
    expect(switches).toHaveLength(8);
    const initial = switchValues(switches);
    for (const [index, control] of switches.entries()) {
      fireEvent.click(control);
      expect(switchValues(switches)).toEqual(
        initial.map((checked, position) => (position === index ? String(checked !== 'true') : checked)),
      );
      fireEvent.click(control);
    }
    expect(switchNamed('Web 検索').getAttribute('aria-checked')).toBe('false');
    expect(switchNamed('作業フォルダの外も読む').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(switchNamed('コマンドを実行'));
    expect(switchNamed('コマンドを実行').getAttribute('aria-checked')).toBe('false');
    expect(dialog.getByText(/実行を開始できません/)).toBeTruthy();
    fireEvent.change(dialog.getByRole('combobox', { name: 'バックエンド' }), { target: { value: 'claude' } });
    fireEvent.change(dialog.getByRole('combobox', { name: 'モデル' }), {
      target: { value: 'claude-haiku-4-5-20251001' },
    });
    expect(switchNamed('コマンドを実行').getAttribute('aria-checked')).toBe('false');
    fireEvent.click(switchNamed('ファイルを書く'));
    const savedSwitches = switchValues(switches);
    fireEvent.click(dialog.getByRole('tab', { name: '基本' }));
    fireEvent.change(dialog.getByLabelText('名前'), { target: { value: 'コハク' } });
    fireEvent.click(dialog.getByRole('button', { name: '作成' }));
    await advance(1000);

    expect(within(openDialog()).getByRole('heading', { name: 'コハク を編集' })).toBeTruthy();
    brain();
    expect(switchValues(permissionSwitches())).toEqual(savedSwitches);
    fireEvent.change(within(openDialog()).getByRole('combobox', { name: 'バックエンド' }), {
      target: { value: 'codex' },
    });
    expect(within(openDialog()).getByText(/実行を開始できません/)).toBeTruthy();
    fireEvent.click(within(openDialog()).getByRole('button', { name: '保存' }));
    await advance(1000);
    expect(screen.queryByRole('dialog')).toBeNull();
  },
);
