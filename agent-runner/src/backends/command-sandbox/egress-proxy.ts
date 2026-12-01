// 信頼モードのコマンドが使う、外への通信の出口（HTTP の CONNECT だけを受けるプロキシ）。隔離（MXC）は、外への直接の通信を
// 止めて、このプロキシ（127.0.0.1 のランダムなポート）にだけ通す。ここで宛先のホスト名を決まったものだけに絞る。
// 守ること（docs/command-sandbox.md「信頼モード」）:
// - 許可リストとの照合は名前解決より先（許可していない名前は引かない。名前に埋めた持ち出しにプロキシを使わせない）
// - ホスト名は小文字にして末尾の `.` を落とし、完全一致で照合する。IP の書き方はどの形でも断る
// - 受けるのは CONNECT だけで、ポートは 443 だけ。断った CONNECT 以外の要求は、メソッドとホスト名だけを記録する
// - 名前解決は1回だけで、解決した IP にそのままつなぐ。ループバック・プライベート・リンクローカルなどの IP は断る
// - 待ち受けは 127.0.0.1 だけ。1回のコマンドごとに起動して、終わったら止める

import { lookup as dnsLookup } from 'node:dns/promises';
import { connect as netConnect, createServer } from 'node:net';
import type { Duplex } from 'node:stream';
import { logInfo } from '../../log.ts';
import { checkConnectTarget, isBlockedAddress, logHost, requestHost } from './egress-rules.ts';

/** 要求の頭（1行目とヘッダー）の上限と、届くまで待つ時間 */
const HEAD_LIMIT = 16 * 1024;
const HEAD_TIMEOUT_MS = 10_000;
/** 相手につながるまで待つ時間 */
const CONNECT_TIMEOUT_MS = 15_000;

export interface EgressHandlerOptions {
  /** 名前解決（テストで差し替える）。IP の一覧を返す */
  lookup?: (host: string) => Promise<string[]>;
  /** 相手への接続（テストで差し替える）。つながったら 'connect' を出す */
  connect?: (address: string, port: number) => Duplex;
  /** 記録（既定はランナーのログ） */
  log?: (line: string) => void;
}

export interface EgressHandler {
  /** 受けた接続を1つ処理する */
  handle(client: Duplex): void;
  /** 処理中の接続をすべて切る */
  destroyAll(): void;
}

const defaultLookup = async (host: string): Promise<string[]> =>
  (await dnsLookup(host, { all: true, verbatim: true })).map((entry) => entry.address);

const reply = (socket: Duplex, status: string): void => {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
};

/** 接続の処理（ソケットに依らない部分。startEgressProxy が待ち受けに使う） */
export function createEgressHandler(options: EgressHandlerOptions = {}): EgressHandler {
  const lookup = options.lookup ?? defaultLookup;
  const connect = options.connect ?? ((address, port) => netConnect({ host: address, port }));
  const log = options.log ?? ((line: string) => logInfo(line));
  const streams = new Set<Duplex>();
  const track = (stream: Duplex): void => {
    streams.add(stream);
    stream.on('close', () => streams.delete(stream));
  };

  async function tunnel(client: Duplex, host: string, rest: Buffer): Promise<void> {
    let addresses: string[];
    try {
      // 名前解決は1回だけ。ここで得た IP にそのままつなぐ
      addresses = await lookup(host);
    } catch {
      log(`egress-proxy deny ${host} (lookup failed)`);
      return reply(client, '502 Bad Gateway');
    }
    const address = addresses[0];
    if (address === undefined || addresses.some(isBlockedAddress)) {
      log(`egress-proxy deny ${host} (blocked address)`);
      return reply(client, '403 Forbidden');
    }
    if (client.destroyed) return;
    const upstream = connect(address, 443);
    track(upstream);
    const timer = setTimeout(() => upstream.destroy(), CONNECT_TIMEOUT_MS);
    upstream.once('connect', () => {
      clearTimeout(timer);
      log(`egress-proxy allow ${host}`);
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (rest.length > 0) upstream.write(rest);
      client.pipe(upstream);
      upstream.pipe(client);
    });
    upstream.on('error', () => client.destroy());
    upstream.on('close', () => {
      clearTimeout(timer);
      client.destroy();
    });
    client.on('close', () => upstream.destroy());
  }

  function handle(client: Duplex): void {
    track(client);
    client.on('error', () => client.destroy());
    const timer = setTimeout(() => client.destroy(), HEAD_TIMEOUT_MS);
    client.on('close', () => clearTimeout(timer));
    let head = Buffer.alloc(0);
    const onData = (data: Buffer): void => {
      head = Buffer.concat([head, data]);
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) {
        if (head.length > HEAD_LIMIT) client.destroy();
        return;
      }
      client.off('data', onData);
      clearTimeout(timer);
      const lines = head.subarray(0, end).toString('latin1').split('\r\n');
      const rest = head.subarray(end + 4);
      const [method = '', target = ''] = (lines[0] ?? '').split(' ');
      if (method !== 'CONNECT') {
        // パスとクエリは秘密が入りうるので記録しない（メソッドとホスト名だけ）
        log(`egress-proxy not CONNECT ${logHost(method).slice(0, 16)} ${requestHost(target, lines.slice(1))}`);
        return reply(client, '405 Method Not Allowed');
      }
      const decision = checkConnectTarget(target);
      if (!decision.ok) {
        log(`egress-proxy deny ${logHost(decision.host)} (${decision.reason})`);
        return reply(client, '403 Forbidden');
      }
      client.pause();
      void tunnel(client, decision.host, rest).finally(() => client.resume());
    };
    client.on('data', onData);
  }

  return {
    handle,
    destroyAll: () => {
      for (const stream of streams) stream.destroy();
    },
  };
}

export interface EgressProxyOptions extends EgressHandlerOptions {
  /** 中断したら止める（コマンドの実行と同じ寿命） */
  signal: AbortSignal;
}

export interface EgressProxy {
  port: number;
  /** 隔離に渡す URL（`http://127.0.0.1:<ポート>`。IP で書く） */
  url: string;
  /** 止める（つながっている接続も切る）。何度呼んでもよい */
  close(): Promise<void>;
}

/** 127.0.0.1 のランダムなポートでプロキシを起動する（0.0.0.0 にはしない。LAN から使える公開プロキシになるため） */
export async function startEgressProxy(options: EgressProxyOptions): Promise<EgressProxy> {
  options.signal.throwIfAborted();
  const handler = createEgressHandler(options);
  const server = createServer((socket) => handler.handle(socket));
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolveListen());
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    closing ??= new Promise<void>((resolveClose) => {
      options.signal.removeEventListener('abort', onAbort);
      handler.destroyAll();
      server.close(() => resolveClose());
    });
    return closing;
  };
  const onAbort = (): void => void close();
  options.signal.addEventListener('abort', onAbort, { once: true });
  if (options.signal.aborted) {
    await close();
    options.signal.throwIfAborted();
  }
  return { port, url: `http://127.0.0.1:${port}`, close };
}
