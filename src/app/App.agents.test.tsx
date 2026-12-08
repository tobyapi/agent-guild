// @vitest-environment jsdom
// 画面の振る舞い（エージェントの作成）: 名前の検証で作成が止まることと、作成するとサイドバーに出ること。
// アプリ全体をモックのバックエンドで動かす。テストは同じ起動の続きとして順に動く（appFlow.test-support.tsx）。
import { fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { advance, bootApp, closeApp, openDialog } from './appFlow.test-support';

beforeAll(bootApp);
afterAll(closeApp);

const sidebarText = () => screen.getByRole('navigation', { name: 'チャンネルとエージェント' }).textContent ?? '';
const presetAvatar = 'data:image/webp;base64,UklGRg==';
const nameField = () => within(openDialog()).getByLabelText<HTMLInputElement>('名前');
/** 名前の欄に出ているエラーの文面（出ていなければ空） */
const nameError = () => openDialog().querySelector(`[id="${nameField().id}-error"]`)?.textContent ?? '';

/** 名前を入れて「作成」を押す */
async function submitName(name: string): Promise<void> {
  fireEvent.change(nameField(), { target: { value: name } });
  fireEvent.click(within(openDialog()).getByRole('button', { name: '作成' }));
  await advance(1000);
}

it('名前が空か、ほかのエージェントと同じなら、作成せずに名前の欄で知らせる', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'エージェントを追加' }));
  await advance(500);
  expect(within(openDialog()).getByRole('heading', { name: '新しいエージェント' })).toBeTruthy();

  await submitName('');
  expect(nameField().getAttribute('aria-invalid')).toBe('true');
  expect(nameError()).not.toBe('');

  await submitName('ハル');
  expect(nameField().getAttribute('aria-invalid')).toBe('true');
  expect(nameError()).not.toBe('');
  expect(within(openDialog()).getByRole('heading', { name: '新しいエージェント' })).toBeTruthy();
});

it('キャラ図鑑から全15種の顔を読み込み、選んだ顔をアバターにする', async () => {
  const headers = { 'content-type': 'image/webp' };
  const fetchImage = vi.fn<typeof fetch>(() => Promise.resolve(new Response('image', { headers })));
  vi.stubGlobal('fetch', fetchImage);
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 900, height: 1600, close: vi.fn() }));
  const context = { drawImage: vi.fn() } as unknown as CanvasRenderingContext2D;
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(presetAvatar);
  try {
    fireEvent.click(within(openDialog()).getByRole('button', { name: 'キャラ図鑑' }));
    await advance(100);
    const gallery = within(screen.getByRole('dialog', { name: 'キャラクターアイコン' }));
    expect(gallery.getByRole('button', { name: '図鑑を開く' })).toBeTruthy();
    expect(gallery.getByText('利用条件は 設定 → アプリ → ライセンス表記')).toBeTruthy();
    expect(gallery.getAllByRole('listitem')).toHaveLength(15);
    const cdn = 'https://media.genderswapai.com/public-media/v1/';
    const urls = fetchImage.mock.calls.map(([url]) => url);
    expect(new Set(urls.filter((url) => typeof url === 'string' && url.startsWith(cdn))).size).toBe(15);
    fireEvent.click(gallery.getByRole('button', { name: 'JEV' }));
    expect(screen.queryByRole('dialog', { name: 'キャラクターアイコン' })).toBeNull();
    expect(within(openDialog()).getByLabelText('アバター').getAttribute('placeholder')).toBe('画像');
  } finally {
    encode.mockRestore();
    canvas.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('Ollama のモデルと選んだアバターを保存し、サイドバーに出す', async () => {
  expect(sidebarText()).not.toContain('ミナ');
  fireEvent.click(within(openDialog()).getByRole('tab', { name: 'AI と権限' }));
  fireEvent.change(within(openDialog()).getByRole('combobox', { name: 'バックエンド' }), {
    target: { value: 'ollama' },
  });
  const modelField = within(openDialog()).getByRole<HTMLSelectElement>('combobox', { name: 'モデル' });
  expect(Array.from(modelField.options, (option) => option.value)).toEqual(['', 'deepseek-r1:8b', 'gemma4:26b']);
  fireEvent.change(modelField, { target: { value: 'gemma4:26b' } });
  expect(within(openDialog()).getByText('画像と文章に対応 · JSON 操作（試作）')).toBeTruthy();
  expect(enabledPermissions()).toEqual([]);
  fireEvent.click(within(openDialog()).getByRole('switch', { name: '道具の利用を有効にする' }));
  expect(enabledPermissions()).toContain('スキルを使う');
  await submitName('ミナ');
  expect(sidebarText()).toContain('ミナ');
  fireEvent.click(within(openDialog()).getByRole('tab', { name: 'AI と権限' }));
  const sidebar = screen.getByRole('navigation', { name: 'チャンネルとエージェント' });
  expect(sidebar.querySelector(`img[src="${presetAvatar}"]`)).toBeTruthy();
  expect(nameField().hasAttribute('aria-invalid')).toBe(false);
  expect(
    within(openDialog()).getByRole('switch', { name: '道具の利用を有効にする' }).getAttribute('aria-checked'),
  ).toBe('true');
  expect(enabledPermissions()).toContain('スキルを使う');
  expect(within(openDialog()).getByRole<HTMLSelectElement>('combobox', { name: 'モデル' }).value).toBe('gemma4:26b');
});

it('keeps the auto-selected basics tab after the validation error is fixed', async () => {
  fireEvent.click(screen.getByRole('button', { name: '作業者を作成' }));
  await advance(500);
  const dialog = within(openDialog());
  const tabs = dialog.getAllByRole('tab');
  fireEvent.click(tabs[3]!);
  fireEvent.change(nameField(), { target: { value: '' } });
  const form = openDialog().querySelector('form');
  if (!form) throw new Error('Agent editor form was not found');
  fireEvent.submit(form);
  await advance(100);

  expect(dialog.getAllByRole('tab')[0]?.getAttribute('aria-selected')).toBe('true');
  fireEvent.change(nameField(), { target: { value: 'Tab persistence test' } });
  expect(dialog.getAllByRole('tab')[0]?.getAttribute('aria-selected')).toBe('true');
});

const permissionRows = () =>
  within(within(openDialog()).getByRole('list', { name: 'できること', hidden: true })).getAllByRole('listitem', {
    hidden: true,
  });
const enabledPermissions = () =>
  permissionRows()
    .filter((item) => item.querySelector('[id$="-hint"]')?.textContent === 'オン・使用可能')
    .map((item) => item.querySelector('[id$="-label"]')?.textContent);
const brain = () => fireEvent.click(within(openDialog()).getByRole('tab', { name: 'AI と権限' }));
const switchNamed = (name: string) => within(openDialog()).getByRole('switch', { name });
const permissionSwitches = () =>
  within(within(openDialog()).getByRole('list', { name: 'できること' })).getAllByRole('switch');
const switchValues = (controls: HTMLElement[]) => controls.map((control) => control.getAttribute('aria-checked'));

it('個別の権限を保存して開き直し、役割とモデルを変えても保持する', async () => {
  fireEvent(openDialog(), new Event('cancel', { cancelable: true }));
  fireEvent.click(screen.getByRole('button', { name: '作業者を作成' }));
  const dialog = within(openDialog());
  brain();
  fireEvent.change(dialog.getByRole('combobox', { name: 'バックエンド' }), { target: { value: 'codex' } });
  expect(switchNamed('作業フォルダの外も読む').getAttribute('aria-checked')).toBe('false');
  expect(dialog.getByText(/では制限できません/)).toBeTruthy();
  fireEvent.click(switchNamed('Web 検索'));
  expect(dialog.queryByText(/実行を開始できません/)).toBeNull();
  fireEvent.click(switchNamed('作業フォルダの外も読む'));
  fireEvent.click(switchNamed('作業フォルダの外も読む'));
  expect(dialog.getByText(/実行を開始できません/)).toBeTruthy();
  fireEvent.click(dialog.getByRole('button', { name: '役割の初期値に戻す' }));
  expect(dialog.queryByText(/実行を開始できません/)).toBeNull();
  fireEvent.click(dialog.getByRole('tab', { name: '基本' }));
  fireEvent.click(dialog.getByRole('radio', { name: /^専門家/ }));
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
  await submitName('コハク');
  expect(within(openDialog()).getByRole('heading', { name: 'コハク を編集' })).toBeTruthy();
  fireEvent.click(within(openDialog()).getByRole('radio', { name: /^作業者/ }));
  brain();
  expect(switchValues(permissionSwitches())).toEqual(savedSwitches);
  fireEvent.change(within(openDialog()).getByRole('combobox', { name: 'バックエンド' }), {
    target: { value: 'codex' },
  });
  expect(within(openDialog()).getByText(/実行を開始できません/)).toBeTruthy();
  fireEvent.click(within(openDialog()).getByRole('button', { name: '保存' }));
  await advance(1000);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('役割は4つで、発案者は呼ばれたときだけ答える設定で作成・保存できる', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'エージェントを追加' }));
  const roles = within(openDialog()).getByRole('radiogroup', { name: 'どんな役割を任せますか' });
  const cards = within(roles).getAllByRole('radio');
  expect(cards.map((card) => card.querySelector('b')?.textContent)).toEqual([
    '作業者',
    '発案者',
    '専門家',
    'マネージャー',
  ]);
  fireEvent.click(within(roles).getByRole('radio', { name: /^発案者/ }));
  fireEvent.click(within(openDialog()).getByRole('tab', { name: '振る舞い' }));
  expect(within(openDialog()).getByRole<HTMLInputElement>('radio', { name: /^答えない/ }).checked).toBe(true);
  expect(switchNamed('相談相手になる').getAttribute('aria-checked')).toBe('true');
  expect(switchNamed('タスクを割り振れる').getAttribute('aria-checked')).toBe('false');
  fireEvent.click(within(openDialog()).getByRole('tab', { name: '基本' }));
  fireEvent.change(within(openDialog()).getByRole('combobox', { name: /^人格の例/ }), {
    target: { value: 'idea-maker' },
  });
  expect(nameField().value).toBe('ヒラメ');
  await submitName('ヒラメ');
  expect(within(openDialog()).getByRole('heading', { name: 'ヒラメ を編集' })).toBeTruthy();
  const chosenRole = within(openDialog()).getByRole('radio', { name: /^発案者/ });
  expect(chosenRole.getAttribute('aria-checked')).toBe('true');
  expect(screen.getByRole('button', { name: '発案者を作成' })).toBeTruthy();
  expect(enabledPermissions()).toEqual([
    'Web 検索',
    'Web ページを読む',
    'ファイルを読む',
    'ファイルを書く',
    'コマンドを実行',
    'スキルを使う',
  ]);
});
