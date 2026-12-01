// 信頼モードの出口のプロキシ（docs/command-sandbox.md「信頼モード」の守ることと1対1）。ソケットを使わずに検査する。
import { connect } from 'node:net';
import { duplexPair, type Duplex } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { createEgressHandler, startEgressProxy } from './egress-proxy.ts';
import { ALLOWED_HOSTS, isBlockedAddress } from './egress-rules.ts';

const PUBLIC_IP = '140.82.112.3';

/** 応答の頭（空行まで）か、相手が閉じるまでを読む */
function readHead(stream: Duplex): Promise<string> {
  return new Promise((resolveHead) => {
    let text = '';
    const done = (): void => {
      stream.off('data', onData);
      resolveHead(text);
    };
    const onData = (data: Buffer): void => {
      text += data.toString('latin1');
      if (text.includes('\r\n\r\n')) done();
    };
    stream.on('data', onData);
    stream.once('end', done);
    stream.once('close', done);
  });
}

function setup(addresses: string[] = [PUBLIC_IP]) {
  const lookup = vi.fn((host: string) => Promise.resolve(host === '' ? [] : addresses));
  const lines: string[] = [];
  const upstreams: Duplex[] = [];
  const connectUpstream = vi.fn((...target: [address: string, port: number]) => {
    expect(target[1]).toBe(443);
    const [proxySide, remoteSide] = duplexPair();
    upstreams.push(remoteSide);
    setImmediate(() => proxySide.emit('connect'));
    return proxySide;
  });
  const handler = createEgressHandler({ lookup, connect: connectUpstream, log: (line) => lines.push(line) });
  const send = async (head: string): Promise<{ response: string; client: Duplex }> => {
    const [client, server] = duplexPair();
    handler.handle(server);
    const response = readHead(client);
    client.write(head);
    return { response: await response, client };
  };
  return { lookup, lines, upstreams, connectUpstream, handler, send };
}

const connectLine = (target: string): string => `CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`;

describe('egress-proxy の許可リスト', () => {
  it('許可するホストは決まった7つちょうど（crates.io と api.github.com は入れない）', () => {
    expect(ALLOWED_HOSTS).toEqual([
      'github.com',
      'codeload.github.com',
      'objects.githubusercontent.com',
      'raw.githubusercontent.com',
      'index.crates.io',
      'static.crates.io',
      'static.rust-lang.org',
    ]);
    expect(Object.isFrozen(ALLOWED_HOSTS)).toBe(true);
  });
});

describe('egress-proxy の CONNECT', () => {
  it('許可したホストの 443 は、1回だけ名前解決して、その IP につなぎ、双方向に中継する', async () => {
    const { lookup, connectUpstream, upstreams, lines, send } = setup();
    const { response, client } = await send(connectLine('github.com:443'));
    expect(response).toMatch(/^HTTP\/1\.1 200 /);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith('github.com');
    expect(connectUpstream).toHaveBeenCalledWith(PUBLIC_IP, 443);
    expect(lines).toContain('egress-proxy allow github.com');
    const remote = upstreams[0]!;
    const toRemote = new Promise<string>((done) => remote.once('data', (data: Buffer) => done(data.toString())));
    client.write('ping');
    expect(await toRemote).toBe('ping');
    const toClient = new Promise<string>((done) => client.once('data', (data: Buffer) => done(data.toString())));
    remote.write('pong');
    expect(await toClient).toBe('pong');
    client.destroy();
  });

  it('大文字と末尾の `.` は直して完全一致で照合する（GitHub.COM. は通す）', async () => {
    const { lookup, send } = setup();
    const { response, client } = await send(connectLine('GitHub.COM.:443'));
    expect(response).toMatch(/^HTTP\/1\.1 200 /);
    expect(lookup).toHaveBeenCalledWith('github.com');
    client.destroy();
  });

  it.each([
    'crates.io:443',
    'api.github.com:443',
    'example.com:443',
    'evilgithub.com:443',
    'github.com.attacker.example:443',
    'x1.attacker.example:443',
    'localhost:443',
  ])('許可していないホスト %s は、名前解決をせずに 403', async (target) => {
    const { lookup, connectUpstream, lines, send } = setup();
    const { response } = await send(connectLine(target));
    expect(response).toMatch(/^HTTP\/1\.1 403 /);
    expect(lookup).not.toHaveBeenCalled();
    expect(connectUpstream).not.toHaveBeenCalled();
    expect(lines.some((line) => line.startsWith('egress-proxy deny ') && line.includes('no DNS lookup'))).toBe(true);
  });

  it.each([
    '127.0.0.1:443',
    '1.1.1.1:443',
    '[::1]:443',
    '[::ffff:127.0.0.1]:443',
    '0x7f.1:443',
    '2130706433:443',
    '127.1:443',
  ])('IP の書き方 %s はどの形でも 403（名前解決しない）', async (target) => {
    const { lookup, connectUpstream, send } = setup();
    const { response } = await send(connectLine(target));
    expect(response).toMatch(/^HTTP\/1\.1 403 /);
    expect(lookup).not.toHaveBeenCalled();
    expect(connectUpstream).not.toHaveBeenCalled();
  });

  it.each(['github.com:80', 'github.com:22', 'github.com:4430', 'github.com'])(
    '443 以外 %s は 403（名前解決しない）',
    async (target) => {
      const { lookup, send } = setup();
      const { response } = await send(connectLine(target));
      expect(response).toMatch(/^HTTP\/1\.1 403 /);
      expect(lookup).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['127.0.0.1'],
    ['10.0.0.5'],
    ['172.16.3.4'],
    ['192.168.1.1'],
    ['169.254.169.254'],
    ['100.64.0.1'],
    ['0.0.0.0'],
    ['::1'],
    ['fe80::1'],
    ['fd00::1'],
    ['::ffff:127.0.0.1'],
    [PUBLIC_IP, '10.0.0.1'],
    [],
  ])('解決した IP %j がループバック・プライベート・リンクローカルなら 403（つながない）', async (...addresses) => {
    const { lookup, connectUpstream, send } = setup(addresses);
    const { response } = await send(connectLine('github.com:443'));
    expect(response).toMatch(/^HTTP\/1\.1 403 /);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(connectUpstream).not.toHaveBeenCalled();
  });
});

describe('egress-proxy の CONNECT 以外', () => {
  it('GET の転送は断り、記録はメソッドとホスト名だけ（パスとクエリは残さない）', async () => {
    const { lookup, connectUpstream, lines, send } = setup();
    const { response } = await send('GET http://example.com/p?t=SECRET HTTP/1.1\r\nHost: example.com\r\n\r\n');
    expect(response).toMatch(/^HTTP\/1\.1 405 /);
    expect(lookup).not.toHaveBeenCalled();
    expect(connectUpstream).not.toHaveBeenCalled();
    expect(lines).toEqual(['egress-proxy not CONNECT GET example.com']);
    expect(lines.join('\n')).not.toContain('/p');
    expect(lines.join('\n')).not.toContain('SECRET');
  });

  it('パスだけの形でも Host ヘッダーのホスト名だけを記録する', async () => {
    const { lines, send } = setup();
    const { response } = await send('POST /upload?token=SECRET HTTP/1.1\r\nHost: crl.example.test:80\r\n\r\n');
    expect(response).toMatch(/^HTTP\/1\.1 405 /);
    expect(lines).toEqual(['egress-proxy not CONNECT POST crl.example.test']);
  });
});

describe('isBlockedAddress', () => {
  it('公開の IP は通し、読めないものは断る', () => {
    expect(isBlockedAddress(PUBLIC_IP)).toBe(false);
    expect(isBlockedAddress('2606:50c0:8000::153')).toBe(false);
    expect(isBlockedAddress('not-an-ip')).toBe(true);
  });
});

describe('startEgressProxy', () => {
  it('127.0.0.1 のランダムなポートで待ち受け、中断で止まる', async (context) => {
    const controller = new AbortController();
    const proxy = await startEgressProxy({ signal: controller.signal, log: () => {} }).catch(() => null);
    // ループバックの待ち受けが禁じられた環境（隔離の中など）では確かめられない
    if (proxy === null) return context.skip();
    expect(proxy.url).toBe(`http://127.0.0.1:${proxy.port}`);
    controller.abort();
    await proxy.close();
    const refused = await new Promise<boolean>((done) => {
      const socket = connect({ host: '127.0.0.1', port: proxy.port });
      socket.once('connect', () => {
        socket.destroy();
        done(false);
      });
      socket.once('error', () => done(true));
    });
    expect(refused).toBe(true);
  });

  it('中断済みなら起動しない', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(startEgressProxy({ signal: controller.signal })).rejects.toThrow();
  });
});
