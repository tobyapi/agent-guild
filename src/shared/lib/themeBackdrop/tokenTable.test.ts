import { describe, expect, it } from 'vitest';
import { buildTokenTable, readTokenUnit } from './tokenTable';
import { compositeColor, resolveTokenColor } from './tokenColors';
import { liveTokenTable as table, sourceFiles } from './tokenTable.test-support';

describe('static text/surface token inventory', () => {
  it('picks up newly added tokens and component color/opacity declarations', () => {
    const changed = sourceFiles.map((file) =>
      file.file.endsWith('/tokens.css')
        ? { ...file, text: file.text.replace(':root {', ':root {\n--text-new: #123456;') }
        : file,
    );
    changed.push({ file: 'src/new.css', text: '.new { color: #123456; opacity: 0.4; }' });
    const expressions = buildTokenTable(changed).inventory.map((source) => source.expression);
    expect(expressions).toContain('--text-new: #123456;');
    expect(expressions).toContain('.new { color: #123456; opacity: 0.4; }');
    expect(table.inventory.map((source) => source.expression)).not.toContain('--text-new: #123456;');
  });
  it('reads six units without mutation and keeps uncertainty visible', () => {
    expect(table.units).toHaveLength(6);
    const before = JSON.stringify(table);
    for (const unit of table.units) {
      expect(readTokenUnit(table, unit.name)).toBe(unit);
      expect(unit.rows.some((row) => row.status === 'unresolved')).toBe(true);
      expect(unit.rows.some((row) => row.status === 'dynamic')).toBe(true);
      expect(unit.rows.every((row) => row.sources.length > 0 && row.sources.every((s) => s.line > 0))).toBe(true);
    }
    expect(JSON.stringify(table)).toBe(before);
    expect(() => readTokenUnit(table, 'unknown')).toThrow('Unknown token unit');
  });
  it('resolves nested variables with fallback and refuses cycles or unsupported CSS', () => {
    const defs = {
      '--a': { file: 'test', line: 1, expression: 'var(--b, var(--c))' },
      '--c': { file: 'test', line: 2, expression: '#ff0000' },
    };
    expect(resolveTokenColor('var(--a)', defs)).toEqual({ rgb: [1, 0, 0], alpha: 1 });
    expect(
      resolveTokenColor('var(--cycle)', { '--cycle': { file: 'test', line: 1, expression: 'var(--cycle)' } }),
    ).toBeNull();
    for (const value of ['currentColor', 'inherit', 'oklch(50% 0.2 10)', 'rgba(256,0,0,1)'])
      expect(resolveTokenColor(value, {})).toBeNull();
  });
  it('mixes sRGB using premultiplied alpha and composites overlays in paint order', () => {
    const defs = { '--a': { file: 'test', line: 1, expression: '#ff0000' } };
    expect(resolveTokenColor('color-mix(in srgb, var(--a) 25%, transparent)', defs)).toEqual({
      rgb: [1, 0, 0],
      alpha: 0.25,
    });
    const black = { rgb: [0, 0, 0] as const, alpha: 1 };
    expect(compositeColor({ rgb: [1, 0, 0], alpha: 0.5 }, black)).toEqual({ rgb: [0.5, 0, 0], alpha: 1 });
    expect(
      compositeColor({ rgb: [0, 1, 0], alpha: 0.5 }, compositeColor({ rgb: [1, 0, 0], alpha: 0.5 }, black)),
    ).toEqual({ rgb: [0.25, 0.5, 0], alpha: 1 });
  });
});
