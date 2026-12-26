// claude update の失敗の文。出力の見本の文言は、Claude Code 2.1.358 の実行ファイルに入っているもの（並びは推測）。
import { describe, expect, it } from 'vitest';
import { notStarted, unchanged } from './update-failure.ts';

const HOME = 'C:\\Users\\Lan';
const RETRY = 'ほかで開いている Claude Code を閉じてから、もう一度押してください。';
const DOCTOR = 'Try running "claude doctor" for diagnostics';
const message = (output: string, home = HOME) => unchanged('2.1.319', output, home).message;
const because = (detail: string) => `版が 2.1.319 から変わりませんでした（${detail}）。${RETRY}`;

describe('理由の行', () => {
  it.each([
    "Couldn't install the update",
    "Couldn't check for updates (no usable answer from npm).",
    "Couldn't get the latest version from the npm registry",
    'No permission to install the update',
    'Another Claude process is updating',
    'Error: network is down',
    'Failed to install new version of claude (running executable is locked)',
  ])('あとに案内が続いても理由を選ぶ: %s', (reason) => {
    expect(message(`Current version: 2.1.319\nChecking for updates\n${reason}\n${DOCTOR}\n`)).toBe(because(reason));
  });

  it('理由らしい行がなければ最後の行、何もなければその旨にする', () => {
    expect(message('Checking for updates\n\u001b[33mSomething odd\u001b[0m\r\n\n')).toBe(because('Something odd'));
    expect(message('\n')).toBe(because('理由は表示されませんでした'));
  });

  it('長い行は200字で切る', () => {
    expect(message(`Error: ${'x'.repeat(500)}`)).toBe(because(`Error: ${'x'.repeat(193)}`));
  });
});

describe('押し直しても直らないもの', () => {
  it('winget の管理下なら、winget の更新方法だけを案内する', () => {
    const output =
      '\u001b[33mClaude is managed by winget.\u001b[0m\nTo update, run:\n  winget upgrade Anthropic.ClaudeCode\n';
    expect(message(output)).toBe(
      'winget で入れた Claude Code は、アプリからは更新できません。ターミナルで `winget upgrade Anthropic.ClaudeCode` を実行してください。',
    );
  });

  it.each(['Homebrew', 'apk', 'a package manager'])('%s の管理下では、winget も押し直しも案内しない', (manager) => {
    const text = message(`Claude is managed by ${manager}.\nTo update, run:\n  some command\n`);
    expect(text).toContain(`（Claude is managed by ${manager}.）。そのツールで更新してください。`);
    expect(text).not.toMatch(/winget|もう一度/);
  });

  it.each([
    "Development builds can't be updated",
    'This copy of Claude Code updates with the Claude app. Open the app to get the latest version.',
  ])('更新できない入れ方では、その行だけを出す: %s', (line) => {
    expect(message(`${line}\n`)).toBe(`版が 2.1.319 から変わりませんでした（${line}）。`);
  });
});

describe('パスを出さない', () => {
  it.each([
    ['C:\\Users\\Lan\\.local\\bin', '~\\.local\\bin'],
    ['c:/users/LAN/.local/bin', '~/.local/bin'],
    ['C:\\\\Users\\\\Lan\\\\bin', '~\\\\bin'],
    ["'C:\\Users\\Lan'", "'~'"],
    ['C:\\Users\\Lando\\bin', 'C:\\Users\\Lando\\bin'],
  ])('ホームを ~ にする: %s', (path, shown) => {
    expect(message(`Error: EACCES ${path}`)).toBe(because(`Error: EACCES ${shown}`));
  });

  it('macOS の形・末尾の区切り・ルートだけのホーム', () => {
    expect(message('Error: /Users/lan/.claude', '/Users/lan/')).toBe(because('Error: ~/.claude'));
    expect(message('Error: /opt/claude', '/')).toBe(because('Error: /opt/claude'));
  });

  it('200字の境目にあるパスも、切る前に置き換える', () => {
    expect(message(`Error: ${'x'.repeat(180)} ${HOME}\\bin`)).not.toMatch(/Users/);
  });

  it('起動の失敗はエラーコードだけを出す', () => {
    const error = Object.assign(new Error(`spawn ${HOME}\\claude.exe EACCES`), { code: 'EACCES' });
    expect(notStarted(error).message).toBe(`Claude Code を起動できませんでした（EACCES）。${RETRY}`);
    expect(notStarted(new Error(HOME)).message).toBe(`Claude Code を起動できませんでした（unknown）。${RETRY}`);
  });
});
