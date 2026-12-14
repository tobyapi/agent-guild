import { describe, expect, it } from 'vitest';
import { pretendPlatform, runRequest } from '../run.test-support.ts';
import { toolNames, executeTool } from './tools.ts';
import { outputFormat, toolInstructions } from './actions.ts';
import { ollamaAdapter } from '../ollama.ts';

for (const platform of ['darwin', 'win32', 'linux'] as const)
  describe(platform, () => {
    pretendPlatform(platform);
    it('does not offer or dispatch commands even with old grants', async () => {
      const req = { ...runRequest('ollama'), options: { enableTools: true, operationCheck: false } };
      req.permissions.runCommands = true;
      expect(ollamaAdapter.info().capabilities.runCommands).toBe(false);
      expect(toolNames(req)).not.toContain('run_command');
      expect(outputFormat(req).properties.action.enum).not.toContain('run_command');
      await expect(
        executeTool(req, 'run_command', { command: 'echo hello' }, new AbortController().signal),
      ).rejects.toHaveProperty('code', 'unsupported_permission');
    });
    it.each([
      [false, false, false],
      [true, false, true],
      [false, true, true],
      [true, true, false],
    ] as const)('describes only available tools (read %s, write %s, skills %s)', (readFiles, writeFiles, skills) => {
      const req = { ...runRequest('ollama'), options: { enableTools: true } };
      Object.assign(req.permissions, { readFiles, writeFiles, skills, webFetch: true, webSearch: true });
      const prompt = toolInstructions(req);
      const guide = prompt.split('応答のJSON Schema')[0]!;
      const format = outputFormat(req);
      const files = platform !== 'darwin';
      expect(guide.includes('read_file')).toBe(files);
      expect(guide.includes('list_files')).toBe(files && readFiles);
      expect(guide.includes('write_file')).toBe(files);
      expect(guide.includes('result.txt')).toBe(files && writeFiles);
      expect(guide.includes('read_file の path には MEMORY.md だけ')).toBe(files && !readFiles);
      expect(guide.includes('write_file の path には MEMORY.md だけ')).toBe(files && !writeFiles);
      expect(guide.includes('read_skill')).toBe(skills);
      expect(guide.includes('付属ファイル')).toBe(!files && skills);
      expect(guide.includes('search_web')).toBe(!files);
      expect(guide.includes('fetch_url')).toBe(!files);
      expect(format.required.includes('path')).toBe(files || skills);
      expect(format.required.includes('content')).toBe(files);
      if (!files) expect(prompt).not.toMatch(/read_file|list_files|write_file|MEMORY\.md|作業場所/);
      for (const [, example] of guide.matchAll(/例: (\{.*?\})。/g))
        expect(Object.keys(JSON.parse(example!) as object)).toEqual(format.required);
    });

    it('reports file tools consistently', async () => {
      const req = { ...runRequest('ollama'), options: { enableTools: true } };
      req.permissions.writeFiles = true;
      expect(toolNames(req).includes('write_file')).toBe(platform !== 'darwin');
      expect(ollamaAdapter.info().capabilities.writeAnywhere).toBe(false);
      if (platform === 'darwin')
        await expect(
          executeTool(req, 'write_file', { path: 'MEMORY.md', content: 'x' }, new AbortController().signal),
        ).rejects.toHaveProperty('code', 'unsupported_permission');
    });
  });
