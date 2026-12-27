import { request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { localServer } from './replays/local-server.ts';

it("the replay session's server answers this machine's command line only: no web page, no other host name, no other machine", async () => {
  let answered = 0;
  const server = await new Promise<Server>((ready) => localServer(0, (_req, res) => (answered++, res.end('ok')), ready));
  try {
    const { address, port } = server.address() as AddressInfo;
    expect(address).toBe('127.0.0.1');
    const post = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => request({ host: '127.0.0.1', port, path: '/js', method: 'POST', headers }, (res) => (res.resume(), resolve(res.statusCode!))).on('error', reject).end('1'));
    expect(await post({})).toBe(200);
    expect(await post({ host: `localhost:${port}` })).toBe(200);
    for (const [name, value] of [['origin', 'https://example.com'], ['origin', 'null'], ['host', `example.com:${port}`], ['host', 'localhost']] as const) expect(await post({ [name]: value }), `${name}: ${value}`).toBe(403);
    expect(answered).toBe(2);
  } finally {
    server.close();
  }
});
