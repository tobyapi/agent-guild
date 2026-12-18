// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { HUMAN_ID } from '@/shared/types/domain';
import { reportError } from '@/shared/ui';
import { chatApi } from '../api';
import { useChatStore } from '../store';
import { answerLikeBackend, seedMessage, StoredReactions } from './MessageReactions.test-support';

vi.mock('@/shared/ui', async (original) => ({ ...(await original<object>()), reportError: vi.fn() }));

const chips = () => within(screen.getByRole('list', { name: 'リアクション' })).getAllByRole('listitem');
/** 札の見出し（ツールチップ。読み上げにも同じ文を出す） */
const titles = () => chips().map((chip) => chip.firstElementChild?.getAttribute('title'));
const quick = (emoji: string) => screen.getByRole('button', { name: `${emoji} でリアクション` });
const ownChip = (emoji: string) => screen.queryByRole('button', { name: `リアクション ${emoji} を外す` });

beforeEach(() => applyLanguage('ja'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(reportError).mockClear();
  useChatStore.setState({ logs: {} });
});

describe('リアクションの札', () => {
  it('付いた順に、だれが・何を・添えた一言を見せる（削除済み・不明な人も名前で）', () => {
    seedMessage([
      { actorId: 'agent-a', emoji: '👀', note: 'ログ確認済み' },
      { actorId: 'agent-gone', emoji: '✨', note: null },
      { actorId: 'agent-x', emoji: '👍', note: null },
    ]);
    render(<StoredReactions />);
    expect(titles()).toEqual([
      'ハル のリアクション 👀：ログ確認済み',
      'ギア（削除済み） のリアクション ✨',
      '（不明なメンバー） のリアクション 👍',
    ]);
    const [hal] = chips();
    expect(within(hal!).getByText('ログ確認済み')).toBeTruthy();
    expect(hal!.textContent).toContain('ハル のリアクション 👀：ログ確認済み');
    // 削除済みの人のアバターは灰色の扱い、エージェントの札は押せない
    expect(chips()[1]!.querySelector('[data-deleted]')).not.toBeNull();
    expect(within(screen.getByRole('list')).queryAllByRole('button')).toHaveLength(0);
  });

  it('長い一言は札の上では切り詰め、全文はツールチップと読み上げに残す', () => {
    const note = 'あ'.repeat(30);
    seedMessage([{ actorId: 'agent-a', emoji: '👀', note }]);
    render(<StoredReactions />);
    const [chip] = chips();
    expect(within(chip!).getByText(`${'あ'.repeat(23)}…`)).toBeTruthy();
    expect(titles()).toEqual([`ハル のリアクション 👀：${note}`]);
  });

  it('リアクションがなければ札の一覧は出さず、付けるバーだけを置く', () => {
    seedMessage(undefined);
    render(<StoredReactions />);
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('toolbar', { name: 'リアクションを付ける' })).toBeTruthy();
  });

  it('自分の札はボタンで、押すと外れる', async () => {
    seedMessage([
      { actorId: 'agent-a', emoji: '👀', note: null },
      { actorId: HUMAN_ID, emoji: '🎉', note: null },
    ]);
    const react = answerLikeBackend();
    render(<StoredReactions />);
    expect(ownChip('🎉')?.querySelector('[data-human]')?.textContent).toBe('🌸');
    fireEvent.click(ownChip('🎉')!);
    await waitFor(() => expect(ownChip('🎉')).toBeNull());
    expect(react).toHaveBeenCalledWith('m1', null);
    expect(titles()).toEqual(['ハル のリアクション 👀']);
  });
});

describe('リアクションを付ける', () => {
  it('バーの絵文字で付け、別の絵文字で付け替え、同じ絵文字をもう一度押すと外す', async () => {
    seedMessage([{ actorId: 'agent-a', emoji: '👀', note: null }]);
    const react = answerLikeBackend();
    render(<StoredReactions />);

    fireEvent.click(quick('👍'));
    await waitFor(() => expect(ownChip('👍')).not.toBeNull());
    expect(react).toHaveBeenLastCalledWith('m1', '👍');
    expect(quick('👍').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(quick('✨'));
    await waitFor(() => expect(ownChip('✨')).not.toBeNull());
    expect(react).toHaveBeenLastCalledWith('m1', '✨');
    expect(ownChip('👍')).toBeNull();
    expect(quick('👍').getAttribute('aria-pressed')).toBe('false');
    expect(chips()).toHaveLength(2);

    fireEvent.click(quick('✨'));
    await waitFor(() => expect(ownChip('✨')).toBeNull());
    expect(react).toHaveBeenLastCalledWith('m1', null);
    expect(chips()).toHaveLength(1);
  });

  it('付けられなかったらトーストで知らせ、札は変えない', async () => {
    seedMessage(undefined);
    vi.spyOn(chatApi, 'react').mockRejectedValue(new Error('unavailable'));
    render(<StoredReactions />);
    fireEvent.click(quick('👍'));
    await waitFor(() => expect(reportError).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('list')).toBeNull();
    expect(quick('👍').getAttribute('aria-pressed')).toBe('false');
  });
});
