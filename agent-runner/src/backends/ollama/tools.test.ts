import { describe, expect, it } from 'vitest';
import { pretendPlatform, runRequest } from '../run.test-support.ts';
import { toolNames, executeTool } from './tools.ts';
import { outputFormat } from './actions.ts';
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
