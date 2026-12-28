import { expect, it } from 'vitest';
import { parseSidebarGroups, serializeSidebarGroups } from './sidebarGroups';

it('保存した開閉をそのまま読み戻す', () => {
  for (const channels of [true, false])
    for (const members of [true, false])
      expect(parseSidebarGroups(serializeSidebarGroups({ channels, members }))).toEqual({ channels, members });
});

it('値がない・壊れている・知らない値は開いている扱い', () => {
  for (const stored of [null, '', '{', 'null', '1', '[]', '{"channels":"no"}'])
    expect(parseSidebarGroups(stored), String(stored)).toEqual({ channels: true, members: true });
  expect(parseSidebarGroups('{"members":false}')).toEqual({ channels: true, members: false });
});
