// @vitest-environment jsdom
// Windows の Claude の Bash の同意は、「コマンドを実行」のすぐ下で切り替える（詳細設定の奥に隠さない）。
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import backends from '../../../../../contracts/runner/api-backends.json';
import bashOption from '../../../../../contracts/behavior/windows-bash.json';
import type { BackendInfo, Permissions } from '@/shared/types/domain';
import { withOptionValue, type OptionValues } from '../../model/backendOptions';
import { BackendOptionsFields } from './BackendOptionsFields';
import { PermissionFields } from './PermissionFields';

const base = (backends as BackendInfo[])[0]!;
const maxTurns = {
  key: 'maxTurns',
  label: '最大ターン数',
  description: '',
  type: 'number',
  choices: [],
  default: null,
};
/** Windows の Claude のように同意の設定を申告し、コマンドに読み取りと外部読み取りを求めるバックエンド */
const windowsClaude: BackendInfo = {
  ...base,
  id: 'windows-claude',
  label: 'Claude',
  capabilities: { ...base.capabilities, readFiles: true, readAnywhere: true, runCommands: true },
  options: [maxTurns, bashOption] as BackendInfo['options'],
  permissionRules: [{ when: 'runCommands', requires: ['readFiles', 'readAnywhere'] }],
  toolsOption: null,
};
vi.mock('@/features/runtime', async (original) => ({
  ...(await original<typeof import('@/features/runtime')>()),
  useBackend: () => windowsClaude,
}));
afterEach(cleanup);

const GRANTS: Permissions = {
  webSearch: false,
  webFetch: false,
  readFiles: true,
  readAnywhere: true,
  writeFiles: true,
  writeAnywhere: false,
  runCommands: true,
  skills: true,
};

function Harness({
  permissions = GRANTS,
  onOptions,
}: {
  permissions?: Permissions;
  onOptions?: (v: OptionValues) => void;
}) {
  const [options, setOptions] = useState<OptionValues>({});
  return (
    <PermissionFields
      backendId={windowsClaude.id}
      model=""
      options={options}
      permissions={permissions}
      legacy={false}
      explicitPermissions={[]}
      onChange={() => {}}
      onOption={(key, value) => {
        const next = withOptionValue(options, key, value);
        setOptions(next);
        onOptions?.(next);
      }}
      onReset={() => {}}
    />
  );
}

describe('Windows の Bash の同意', () => {
  it('コマンドを許していれば、すぐ下に同意のスイッチと警告を出し、切り替えると backendOptions に入る', () => {
    const onOptions = vi.fn();
    render(<Harness onOptions={onOptions} />);
    const consent = screen.getByRole('switch', { name: bashOption.label });
    expect(consent.getAttribute('aria-checked')).toBe('false');
    expect(screen.getByText(bashOption.description)).toBeTruthy();
    expect(screen.getByText('オン・Windows ではすぐ下の同意をオンにすると使えます')).toBeTruthy();
    fireEvent.click(consent);
    expect(onOptions).toHaveBeenLastCalledWith({ [bashOption.key]: true });
    expect(screen.getByRole('switch', { name: bashOption.label }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByText('オン・Windows ではすぐ下の同意をオンにすると使えます')).toBeNull();
    // 同意したら、警告は欄の上の目立つ注意に出す
    expect(screen.getByRole('alert').textContent).toContain(bashOption.description);
  });

  it('コマンドを許していなければ、同意のスイッチは出さない', () => {
    render(<Harness permissions={{ ...GRANTS, runCommands: false }} />);
    expect(screen.queryByRole('switch', { name: bashOption.label })).toBeNull();
  });

  it('Claude の詳細設定には同意を並べない（ほかの項目は残す）', () => {
    render(<BackendOptionsFields backend={windowsClaude} values={{}} errors={{}} onChange={() => {}} />);
    expect(screen.queryByRole('switch', { name: bashOption.label })).toBeNull();
    expect(screen.getByText(maxTurns.label)).toBeTruthy();
  });

  it('同意のほかに項目がなければ、詳細設定そのものを出さない', () => {
    const onlyConsent = { ...windowsClaude, options: [bashOption] as BackendInfo['options'] };
    const view = render(<BackendOptionsFields backend={onlyConsent} values={{}} errors={{}} onChange={() => {}} />);
    expect(view.container.innerHTML).toBe('');
  });
});
