// @vitest-environment jsdom
// 役割はチャンネルごと（左の一覧で変える）: 編集画面には役割につながる欄を出さず、作成画面では最初の役割を選べる。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyRuntimeSnapshot, currentActivityRevision } from '@/features/runtime';
import { applyLanguage } from '@/shared/i18n';
import { backendInfo } from '@/shared/lib/backends.test-support';
import { WINDOWS_BASH_OPTION } from '@/shared/lib/permissionPolicy';
import type { Agent } from '@/shared/types/domain';
import { agentsApi } from '../api';
import { agentFixture, allCapabilities, TEMPLATES } from '../model/fixtures.test-support';
import { applyAgentsSnapshot, closeAgentEditor, openAgentCreator, openAgentEditor } from '../store';
import { AgentEditorDialog } from './AgentEditorDialog';

const granted = { ...allCapabilities, readAnywhere: true };
const claude = backendInfo({
  id: 'claude',
  label: 'Claude',
  capabilities: granted,
  options: [
    { key: WINDOWS_BASH_OPTION, type: 'boolean', label: '隔離なし Bash', description: '', choices: [], default: false },
  ],
});

function open(agents: Agent[], start: () => void) {
  applyAgentsSnapshot(agents, TEMPLATES);
  applyRuntimeSnapshot(
    { runtime: { state: 'ready', message: '' }, backends: [claude], activity: { activities: [], queues: [] } },
    currentActivityRevision(),
  );
  start();
  render(<AgentEditorDialog channels={[]} onOpenSkillLibrarySettings={() => {}} />);
}

const tab = (name: RegExp) => fireEvent.click(screen.getByRole('tab', { name }));
const toggle = (name: string) => screen.getByRole('switch', { name });
const isOn = (name: string) => toggle(name).getAttribute('aria-checked') === 'true';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  applyLanguage('ja');
});
afterEach(() => {
  cleanup();
  closeAgentEditor();
  applyAgentsSnapshot([], []);
  vi.restoreAllMocks();
});

describe('編集画面', () => {
  it('タグ欄・役割カード・「役割の初期値に戻す」がなく、保存してもタグが同じ', async () => {
    // いまの入力規則に合わないタグ（# と空白）が残っている人でも保存できる
    const agent = agentFixture({ tags: ['専門家', '#古い タグ'], permissions: granted });
    const update = vi.spyOn(agentsApi, 'update').mockImplementation((_, input) => {
      const { permissions = agent.permissions, ...rest } = input;
      return Promise.resolve({ ...agent, ...rest, permissions });
    });
    open([agent], () => openAgentEditor(agent.id));
    expect(screen.queryByRole('textbox', { name: /タグ/ })).toBeNull();
    expect(screen.queryByText('#古い タグ')).toBeNull();
    expect(screen.queryAllByRole('radio', { name: /レビュアー|専門家|作業者|発案者|マネージャー/ })).toHaveLength(0);
    tab(/AI と権限/);
    expect(toggle('コマンドを実行')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '役割の初期値に戻す' })).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
      await Promise.resolve();
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]?.[1].tags).toEqual(agent.tags);
  });

  it('コマンドをオフからオンに戻すと、同意はオフ', () => {
    const agent = agentFixture({ permissions: granted, backendOptions: { [WINDOWS_BASH_OPTION]: true } });
    open([agent], () => openAgentEditor(agent.id));
    tab(/AI と権限/);
    expect(isOn('隔離なし Bash')).toBe(true);
    fireEvent.click(toggle('コマンドを実行'));
    expect(screen.queryByRole('switch', { name: '隔離なし Bash' })).toBeNull();
    fireEvent.click(toggle('コマンドを実行'));
    expect(isOn('コマンドを実行')).toBe(true);
    expect(isOn('隔離なし Bash')).toBe(false);
  });
});

describe('作成画面', () => {
  it('タグ欄はなく役割カードが使え、選び直すと同意が消える', () => {
    open([], () => openAgentCreator('worker'));
    expect(screen.queryByRole('textbox', { name: /タグ/ })).toBeNull();
    const card = (name: RegExp) => screen.getByRole('radio', { name });
    expect(card(/作業者/).getAttribute('aria-checked')).toBe('true');
    tab(/AI と権限/);
    expect(screen.getByRole('button', { name: '役割の初期値に戻す' })).toBeTruthy();
    fireEvent.click(toggle('隔離なし Bash'));
    expect(isOn('隔離なし Bash')).toBe(true);

    tab(/基本/);
    fireEvent.click(card(/レビュアー/));
    expect(card(/レビュアー/).getAttribute('aria-checked')).toBe('true');
    tab(/AI と権限/);
    expect(isOn('コマンドを実行')).toBe(true);
    expect(isOn('隔離なし Bash')).toBe(false);
  });
});
