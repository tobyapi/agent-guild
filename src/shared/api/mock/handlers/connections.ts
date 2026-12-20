import type { BackendInfo } from '@/shared/types/domain';
import { emitStateChanged, fail } from '../runtime';
import { MOCK_BACKENDS } from '../seedCatalog';
import type { HandlerGroup, MockRuntime } from './types';

type Commands =
  'backend_api_key' | 'get_backend_auth_modes' | 'set_backend_auth_mode' | 'login_backend' | 'refresh_backends';

function find(runtime: MockRuntime, id: string) {
  return runtime.state.backends.find((item) => item.id === id) ?? fail('not_found', 'Unknown tool');
}

// キー自体は受け取らず、保存済みかどうかだけをメモリに持つ。
function update(runtime: MockRuntime, backend: BackendInfo) {
  const { state } = runtime;
  const signedIn = state.signedIn?.includes(backend.id);
  const key = state.keys?.includes(backend.id);
  const mode = backend.setup.authMode;
  const ready = (mode !== 'api' && signedIn) || (mode !== 'desktop' && key);
  return { ...backend, status: ready ? ('ready' as const) : ('needs_auth' as const), statusMessage: '' };
}

function refresh(runtime: MockRuntime, backend: BackendInfo) {
  runtime.state.backends = runtime.state.backends.map((item) =>
    item.id === backend.id ? update(runtime, backend) : item,
  );
  emitStateChanged(runtime);
}

export const connectionHandlers: HandlerGroup<Commands> = {
  get_backend_auth_modes: (_, { state }) =>
    Object.fromEntries(
      state.backends.flatMap(({ id, setup }) => (setup.authMode ? [[id, setup.authMode] as const] : [])),
    ),
  set_backend_auth_mode({ backendId, mode }, runtime) {
    const backend = find(runtime, backendId);
    const original = MOCK_BACKENDS.find(({ id }) => id === backendId);
    if (!original?.setup.authMode) fail('validation', 'Invalid auth mode');
    refresh(runtime, {
      ...backend,
      setup: { ...backend.setup, authMode: mode, login: mode === 'desktop' ? original.setup.login : null },
    });
    return null;
  },
  backend_api_key({ backendId, action }, runtime) {
    const backend = find(runtime, backendId);
    if (!backend.setup.apiKey) fail('validation', 'No API key');
    const keys = new Set(runtime.state.keys);
    if (action !== 'status') {
      if (action === 'set') keys.add(backendId);
      else keys.delete(backendId);
      runtime.state.keys = [...keys];
      refresh(runtime, backend);
    }
    return JSON.stringify({ source: keys.has(backendId) ? 'saved' : 'unset', supported: true });
  },
  login_backend({ backendId }, runtime) {
    if (!find(runtime, backendId).setup.login) fail('validation', 'No sign-in');
    return new Promise<null>((resolve) => {
      runtime.env.schedule(1500, () => {
        runtime.state.signedIn = [...new Set([...(runtime.state.signedIn ?? []), backendId])];
        refresh(runtime, find(runtime, backendId));
        resolve(null);
      });
    });
  },
  refresh_backends(_, runtime) {
    const { state } = runtime;
    if (state.runtime.state !== 'ready') fail('unavailable', 'エージェントの実行環境が起動していません');
    return new Promise<null>((resolve) => {
      runtime.env.schedule(800, () => {
        // 端末側でログインを済ませた状態を再現する。API キーは入力が必要。
        const accounts = state.backends.filter((b) => b.setup.authMode === 'desktop').map((b) => b.id);
        state.signedIn = [...new Set([...(state.signedIn ?? []), ...accounts])];
        state.backends = state.backends.map((b) => (b.setup.apiKey ? update(runtime, b) : b));
        emitStateChanged(runtime);
        resolve(null);
      });
    });
  },
};
