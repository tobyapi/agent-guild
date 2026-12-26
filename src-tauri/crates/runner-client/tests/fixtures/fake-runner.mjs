// runner-client のテスト用の偽ランナー。プロトコル（agent-runner/src/protocol.ts）を話し、prompt の中身で振る舞いを変える。
//   echo:<text>  activity と post を1回ずつ送ってから result      pid      自分のプロセス ID を返す
//   inspect      受け取った run 要求を JSON で返す      context  引数・環境変数・作業ディレクトリを返す
//   fail:<code>  その code の error を返す             crash    異常終了する
//   hang         cancel されたら error{cancelled}      stubborn release-stubborn が届くまで cancel を無視する
//   late         cancel されたら 100ms 後に result（中断が間に合わなかった完了）
// image は受け取った要求を JSON で output に書いてから result（text は空）。prompt が fail:<code> ならその code の error。
// login は状態を ready にして backends を送ってから result（text は空）で終える。
// setLanguage は statusMessage を language:<code> にした backends を送り直す（context は GUILD_LANGUAGE も返す）。
// 起動時の振る舞い（版・ready を送るか）は各エントリ（ok.mjs など）が startFakeRunner の引数で決める。

import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

export const BACKEND = {
  id: 'fake',
  label: 'Fake',
  models: [{ id: 'm1', label: 'M1', description: '', efforts: ['low', 'high'], defaultEffort: 'low' }],
  defaultModel: 'm1',
  capabilities: { webSearch: true, webFetch: false, readFiles: true, readAnywhere: false, writeFiles: true, writeAnywhere: false, runCommands: false, skills: true },
  status: 'ready',
  statusMessage: '',
  options: [{ key: 'maxTurns', label: '最大ターン数', description: '', type: 'number', choices: [], default: 30 }],
  permissionRules: [{ when: 'writeFiles', requires: ['runCommands'] }],
  leakRisks: [['webFetch']],
  unrestricted: ['readAnywhere'],
  midRunPost: 'tool',

  toolsOption: null,
  local: false,
  setup: { authMode: JSON.parse(process.env.GUILD_BACKEND_AUTH_MODES ?? '{}').fake, install: null, start: null, login: { label: 'ログイン', waiting: 'ログインを待っています' }, apiKey: null },
  addedLater: true, // 未知のフィールドは無視されるはず
};

const send = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

function startJob(request, waiting) {
  const [command, argument = ''] = request.prompt.split(/:(.*)/s);
  const reply = (text) => send({ type: 'result', id: request.id, text });
  switch (command) {
    case 'echo':
      send({ type: 'activity', id: request.id, detail: `working:${argument}`, addedLater: 1 });
      send({ type: 'post', id: request.id, text: `posted:${argument}` });
      send({ type: 'usage', id: request.id, usage: { model: 'fixture-model', inputTokens: 8, outputTokens: 0 } });
      return reply(argument);
    case 'approvals':
      waiting.set(request.id, command);
      for (const requestId of ['first', 'second']) {
        send({
          type: 'approvalRequested', id: request.id, requestId, operation: 'run_command',
          workspace: request.workspace, detail: 'echo ' + requestId, reason: 'check', timeoutMs: 600_000,
        });
      }
      return;
    case 'pid':
      return reply(String(process.pid));
    case 'inspect':
      return reply(JSON.stringify(request));
    case 'context':
      return reply(
        JSON.stringify({
          args: process.argv.slice(2),
          flag: process.env.FAKE_FLAG ?? null,
          language: process.env.GUILD_LANGUAGE ?? null,
          cwd: process.cwd(),
        }),
      );
    case 'fail':
      return send({ type: 'error', id: request.id, code: argument, message: `失敗: ${argument}` });
    case 'crash':
      return process.exit(3);
    default:
      waiting.set(request.id, command);
      return send({ type: 'activity', id: request.id, detail: 'waiting' });
  }
}

function cancelJob(id, waiting) {
  const mode = waiting.get(id);
  if (mode === 'probe' || mode === 'stubborn') return;
  waiting.delete(id);
  if (mode === 'hang' || mode === 'approvals') send({ type: 'error', id, code: 'cancelled', message: '実行を中断しました' });
  if (mode === 'late') setTimeout(() => send({ type: 'result', id, text: 'too late' }), 100);
}

export function startFakeRunner({ protocolVersion = 10, sendReady = true, probeMode = 'reply' } = {}) {
  const waiting = new Map();
  const receivedRuns = [];
  const handlers = {
    approvalResponse: ({ id, requestId, decision }) => {
      if (waiting.get(id) !== 'approvals') return;
      send({ type: 'approvalResolved', id, requestId, outcome: decision });
      if (requestId !== 'second') return;
      waiting.delete(id);
      send({ type: 'result', id, text: decision });
    },
    run: (request) => {
      if (request.prompt === 'received-runs') {
        return send({ type: 'result', id: request.id, text: JSON.stringify(receivedRuns) });
      }
      receivedRuns.push(request.id);
      if (request.prompt === 'release-stubborn') {
        for (const [id, mode] of waiting) {
          if (mode !== 'stubborn') continue;
          waiting.delete(id);
          send({ type: 'error', id, code: 'cancelled', message: '実行を中断しました' });
        }
        return send({ type: 'result', id: request.id, text: '' });
      }
      if (request.prompt === 'finish-probes') {
        for (const [id, mode] of waiting) {
          if (mode === 'probe') send({ type: 'result', id, text: '' });
        }
        waiting.clear();
        return send({ type: 'result', id: request.id, text: '' });
      }
      return startJob(request, waiting);
    },
    image: (request) => {
      const [command, code] = request.prompt.split(':');
      if (command === 'fail') return send({ type: 'error', id: request.id, code, message: `失敗: ${code}` });
      send({ type: 'activity', id: request.id, detail: 'drawing' });
      writeFileSync(request.output, JSON.stringify(request));
      return send({ type: 'result', id: request.id, text: '' });
    },
    theme: ({ id, subject }) => send({ type: 'result', id, text: subject }),
    background: ({ id, prompt }) => send({ type: 'result', id, text: prompt }),
    cancel: ({ id }) => cancelJob(id, waiting),
    backendAuthMode: ({ id, mode }) => {
      send({ type: 'backends', backends: [{ ...BACKEND, setup: { ...BACKEND.setup, authMode: mode } }] });
      send({ type: 'result', id, text: '' });
    },
    login: ({ id }) => {
      send({ type: 'backends', backends: [{ ...BACKEND, status: 'ready' }] });
      send({ type: 'result', id, text: '' });
    },
    probe: ({ id }) => {
      if (probeMode === 'exit') process.exit(3);
      if (probeMode === 'silent') return;
      if (probeMode === 'fail') return send({ type: 'error', id, code: 'internal', message: 'probe failed' });
      if (probeMode === 'late') {
        for (const [oldId, mode] of waiting) {
          if (mode === 'probe') send({ type: 'result', id: oldId, text: 'late result' });
        }
        waiting.clear();
        waiting.set(id, 'probe');
        send({ type: 'backends', backends: [BACKEND] });
        return;
      }
      send({ type: 'backends', backends: [{ ...BACKEND, status: 'needs_auth', statusMessage: 'ログインしてください' }] });
      send({ type: 'result', id, text: '' });
    },
    quota: ({ id }) => {
      const reading = { backend: 'fake', account: 'fake:desktop', state: 'ok', detail: '', plan: null, tokens: null };
      const window = { period: 'weekly', label: '', remainingPercent: 18, resetsAt: 1799031600000, limited: false };
      send({ type: 'quota', readings: [{ ...reading, windows: [window], observedAt: 1 }] });
      send({ type: 'result', id, text: '' });
    },
    // 言語が変わったら、その言語の状態の説明で backends を送り直す
    setLanguage: ({ language }) =>
      send({ type: 'backends', backends: [{ ...BACKEND, statusMessage: `language:${language}` }] }),
    shutdown: () => process.exit(0),
  };
  process.stderr.write(`fake-runner: pid ${process.pid}\n`);
  if (sendReady) {
    send({ type: 'from-the-future', payload: 1 }); // 未知の type は無視されるはず
    process.stdout.write('this line is not json\n'); // 壊れた行も無視されるはず
    send({ type: 'ready', protocolVersion, runnerVersion: 'fake-1', backends: [BACKEND] });
  }
  createInterface({ input: process.stdin })
    .on('line', (line) => {
      const request = JSON.parse(line);
      handlers[request.type]?.(request);
    })
    .on('close', () => process.exit(0));
}
