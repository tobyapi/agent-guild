// @vitest-environment jsdom
// v1.0.14 の AI（Claude）が実際に書いた、まだ答えていない3択（guild.db の写しの seq 12946、2026-11-29 08:12）を
// 新しい版の一覧で押す: 送信は1回だけで中身は「@作者 B. …」、その発言が一覧に入ると B に ✓ と「回答済み」
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Agent, Channel, Message } from '@/shared/types/domain';
import { chatApi } from '../api';
import { useChoiceStore } from '../choiceStore';
import { messageElementId } from '../jump';
import { humanMessage, message } from '../model/choiceFixtures.test-support';
import { useChatStore } from '../store';
import { MessageList } from './MessageList';

const CLAUDE = { id: '0aa59476-05fc-4213-a36c-c47132507555', name: 'Claude', deletedAt: null } as Agent;
const channel = { id: 'c', name: 'agent-guild開発', topic: '', memberIds: [HUMAN_ID, CLAUDE.id] } as Channel;

const log = vi.hoisted(() => ({ messages: [] as Message[], agents: [] as Agent[], channels: [] as Channel[] }));
vi.mock('@/features/frames', () => ({ MemberAvatar: () => null }));
vi.mock('@/features/agents', () => ({
  RoleBadge: () => null,
  useActiveAgents: () => [],
  useTemplates: () => [],
  getAllAgents: () => log.agents,
}));
vi.mock('@/features/channels', () => ({ useChannelsStore: { getState: () => ({ channels: log.channels }) } }));
vi.mock('@/features/runtime', () => ({ BackendTag: () => null }));
vi.mock('@/features/profile', () => ({ useProfile: () => ({ name: 'あなた' }) }));
vi.mock('./MessageBody', () => ({ MessageBody: ({ content }: { content: string }) => <pre>{content}</pre> }));
vi.mock('./MessageAttachments', () => ({ MessageAttachments: () => null }));
vi.mock('./MessageReactions', () => ({ MessageReactions: () => null }));
vi.mock('./TaskCard', () => ({ TaskCard: () => null }));
vi.mock('../hooks/useChannelLog', () => ({
  useChannelLog: () => ({
    messages: log.messages,
    hasMore: false,
    ready: true,
    loadingOlder: false,
    liveAfterSeq: Number.MAX_SAFE_INTEGER,
    requestOlder: () => {},
  }),
}));
vi.mock('../hooks/useChannelDelegations', () => ({
  useChannelDelegations: () => ({ byId: {}, links: new Map() }),
}));
vi.mock('../hooks/useMessageScroll', () => ({
  useMessageScroll: () => ({ onScroll: () => {}, requestOlder: () => {}, showJump: false, jumpToBottom: () => {} }),
}));
vi.mock('../hooks/useMessageRenderer', () => ({ useMessageRenderer: () => (text: string) => text }));
vi.mock('../hooks/useToday', () => ({ useToday: () => 0 }));
// 'me' は HUMAN_ID（vi.mock の中からは import を参照できない）
vi.mock('../hooks/useAuthorResolver', () => ({
  useAuthorResolver: () => (id: string) => ({
    name: id === 'me' ? 'あなた' : 'Claude',
    avatar: '',
    color: '',
    frame: '',
    backend: null,
    human: id === 'me',
    deleted: false,
  }),
  useKnownNames: () => [],
}));

/** 写しから取った本文そのまま（行ごと） */
const REAL_PROPOSAL = [
  '了解や。もうあなたに実際のアプリで試してもらう前提はやめるな。',
  '',
  '**方針の切り替え**',
  '- Opus のコードチェックはそのまま続けてもらう。',
  '- Opus にお願いしてた「あなた向けの試し方の手順」は、やめてもらう。代わりに「**AI の仲間が自分で確かめられる方法**」を考えてもらう。たとえばブラウザを自動で動かしてボタンを押す仕組み（Playwright）や、各 AI に実際に2〜5択を書かせてみる、といった方法や。',
  '',
  '**先に言うとく注意点**',
  '- 自動で確かめられる範囲は、まだ分からへん。このアプリを AI の仲間が自分で起動して操作できるかは、まだ試してへんからや。',
  '- 各 AI（Claude・Codex・Grok・Muse）に2〜5択を書かせる確認は、ネットにつながる必要がある。仲間によってはできへんかもしれん。',
  '- 自動で確かめられへん部分は「未確認のまま」で残る。その場合は、あとで普段使いしながら気づいたら教えてもらう、くらいの扱いになるわ。',
  '',
  '**決めてほしいこと**',
  'Opus の返事が来たら、どこまで進めるかを決めたいねん。',
  '- **A（おすすめ）**: AI の仲間に自動で確かめられるところまでやってもらう。残った部分は、未確認やと分かったうえで取り込むかどうかを決める。',
  '- **B**: 自動の確認もせんと、コードチェックだけで区切る。',
  '- **C**: いったんここで止める。',
  '',
  'あと、前からお願いしてた「待ち時間機能の実機確認5項目」と「v1.0.14 の確認」も、あなたにはやってもらわへん扱いでええかな？ A を選んでくれたら、こっちも同じように AI の仲間で確かめる方向で考えるで。',
  '',
  '@Opus 方針が変わりました。とびゃさんは実機確認をしません。コードレビュー（実機の前に必ず直す／あとでよい／任意 の分類）はそのまま続けてください。とびゃさん向けの実機確認手順は**要りません**。代わりに、同じ確認項目（Enter・Space でそのほか、28rem で縦1列、2・4・5択、古い3択、送信中・回答済みで無効、書きかけ＋@名前、各バックエンドで2〜5択）について、次を返してください。',
  '- **エージェントだけで自動で確かめる方法**: 既存の vitest／jsdom で足りるか、Playwright などで Vite の画面を開いて操作できそうか、Tauri の外で画面が動くか、各バックエンドに実際に書かせる方法。',
  '- **自動では確かめられない項目**とその理由。',
  '',
  '分からないことは「分からない」と書いてください。読むだけにして、変更・コミット・push はしないでください。',
  '',
  '```a2ui',
  '{"version":"1.0","createSurface":{"surfaceId":"s","catalogId":"https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json","dataModel":{"o":[{"t":"A. AIで自動確認できる所まで"},{"t":"B. コードチェックだけで区切る"},{"t":"C. いったん止める"}]},"components":[{"id":"root","component":"Row","children":{"componentId":"b","path":"/o"}},{"id":"b","component":"Button","child":"t","action":{"event":{"name":"pick"}}},{"id":"t","component":"Text","text":{"@path":"t"}}]}}',
  '```',
].join('\n');

/** 一覧（モックの useChannelLog）と、押したときに確かめる履歴（チャットのストア）の両方に入れる */
function setLog(messages: Message[]) {
  log.messages = messages;
  useChatStore.setState({
    logs: { c: { messages, hasMore: false, status: 'ready', loadingOlder: false, liveAfterSeq: 0 } },
  });
}

const articleOf = (item: Message) => document.getElementById(messageElementId(item.id)) as HTMLElement;
const choicesOf = (item: Message) =>
  within(articleOf(item))
    .getAllByRole<HTMLButtonElement>('button')
    .filter((button) => !button.hasAttribute('data-choice-other'));

beforeEach(() => {
  applyLanguage('ja');
  log.agents = [CLAUDE];
  log.channels = [channel];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useChoiceStore.setState({ sending: {} });
  useChatStore.setState({ logs: {} });
});

it('sends "@Claude B. ..." once from a real unanswered v1.0.14 proposal and then shows B as answered', async () => {
  const proposal = message({ authorId: CLAUDE.id, content: REAL_PROPOSAL, depth: 0 });
  setLog([proposal]);
  const view = render(<MessageList channel={channel} />);
  const labels = choicesOf(proposal).map((button) => button.textContent);
  expect(labels).toEqual(['A. AIで自動確認できる所まで', 'B. コードチェックだけで区切る', 'C. いったん止める']);
  expect(choicesOf(proposal).every((button) => !button.disabled)).toBe(true);

  const sent = { ...humanMessage('@Claude B. コードチェックだけで区切る'), replyToId: proposal.id };
  const send = vi.spyOn(chatApi, 'sendChoice').mockResolvedValue(sent);
  // 連打・A のあとの別の選択肢でも送るのは1回だけ
  // 送信が1回で済むのは、押したあとボタンが無効になるから。送信中の重ね押しを止める仕組みは choiceStore.test.ts で確かめている
  fireEvent.click(screen.getByRole('button', { name: 'B. コードチェックだけで区切る' }));
  fireEvent.click(screen.getByRole('button', { name: 'B. コードチェックだけで区切る' }));
  fireEvent.click(screen.getByRole('button', { name: 'C. いったん止める' }));
  await act(() => Promise.resolve());
  await waitFor(() => expect(useChoiceStore.getState().sending.c).toBeUndefined());
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('c', proposal.id, 'B. コードチェックだけで区切る');

  setLog([proposal, sent]);
  view.rerender(<MessageList channel={channel} />);
  const after = choicesOf(proposal);
  expect(after.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  expect(after[1]?.textContent).toContain('✓');
  expect(after.every((button) => button.disabled)).toBe(true);
  expect(within(articleOf(proposal)).getByText('回答済み')).toBeDefined();
});
