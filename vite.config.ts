import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Tauri の devUrl は http://localhost:1420
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/agent-runner/**', '**/data/**', '**/packages/*/target/**'] },
  },
  build: { target: 'es2022', outDir: 'dist' },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'agent-runner/src/**/*.test.ts'],
    environment: 'node',
    // Node 25 から組み込みの localStorage が既定で有効になり、--localstorage-file がないと中身のない（clear などの
    // 関数がない）オブジェクトを返す。それが globalThis に先にあるので、jsdom の環境でも jsdom の Storage に
    // 置き換わらず「localStorage.clear is not a function」になる。テストの worker では組み込みのほうを切る
    // （CI の Node 24 では既定で無効なので、付けても変わらない）
    execArgv: ['--no-experimental-webstorage'],
  },
});
