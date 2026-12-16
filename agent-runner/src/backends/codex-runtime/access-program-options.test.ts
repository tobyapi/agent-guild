import { describe, expect, it } from 'vitest';
import { request, WORKER } from './options.test-support.ts';
import { accessProgramOf } from './options.ts';

describe('accessProgramOf（このターンの Cyber の利用枠）', () => {
  const spec = (id: string, accessPrograms?: string[]) => ({
    id,
    label: id,
    description: '',
    efforts: [],
    defaultEffort: null,
    ...(accessPrograms ? { accessPrograms } : {}),
  });
  const catalog = {
    defaultModel: 'gpt-6-sol',
    models: [
      spec('gpt-6-sol', ['standard', 'daybreak_blue']),
      spec('gpt-daybreak-blue-latest', ['daybreak_blue']),
      spec('gpt-6.2-sol', ['standard']),
      spec('gpt-old'),
    ],
  };
  const daybreak = { accessProgram: 'daybreak_blue' };

  it('選んだ枠を、モデルが受け付けるときだけ渡す（空のモデルは既定のモデルで考える）', () => {
    expect(accessProgramOf(request(WORKER, daybreak, 'gpt-6-sol'), catalog)).toBe('daybreak_blue');
    expect(accessProgramOf(request(WORKER, daybreak, ''), catalog)).toBe('daybreak_blue');
    expect(
      accessProgramOf(request(WORKER, daybreak, 'gpt-6.2-sol'), catalog),
      'サーバーが 403 で拒否する',
    ).toBeUndefined();
    expect(accessProgramOf(request(WORKER, daybreak, 'gpt-old'), catalog)).toBeUndefined();
    expect(accessProgramOf(request(WORKER, daybreak, '一覧に無いモデル'), catalog)).toBeUndefined();
    expect(accessProgramOf(request(WORKER, { accessProgram: 'unknown' }, 'gpt-6-sol'), catalog)).toBeUndefined();
  });

  it('選ばなければ渡さない（サーバーの既定）。ただし standard を受け付けない専用のモデルはその枠を明示する', () => {
    expect(accessProgramOf(request(WORKER, {}, 'gpt-6-sol'), catalog)).toBeUndefined();
    expect(accessProgramOf(request(WORKER, {}, 'gpt-daybreak-blue-latest'), catalog)).toBe('daybreak_blue');
    expect(accessProgramOf(request(WORKER, { accessProgram: 'standard' }, 'gpt-daybreak-blue-latest'), catalog)).toBe(
      'daybreak_blue',
    );
  });

  it('一覧が分からないとき（Muse など）は何も渡さない', () => {
    expect(accessProgramOf(request(WORKER, daybreak, 'gpt-6-sol'))).toBeUndefined();
  });
});
