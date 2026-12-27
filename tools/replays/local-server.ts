import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * An HTTP server for this machine's own command line: it listens on 127.0.0.1, and refuses what a web page open here
 * sends (an Origin, or, from a name pointed at 127.0.0.1, another Host).
 */
export function localServer(port: number, answer: RequestListener, ready: (server: Server) => void): Server {
  const server = createServer((req, res) => {
    const own = (server.address() as AddressInfo).port;
    if (req.headers.origin !== undefined || ![`localhost:${own}`, `127.0.0.1:${own}`].includes(req.headers.host ?? '')) return void res.writeHead(403).end();
    answer(req, res);
  });
  return server.listen(port, '127.0.0.1', () => ready(server));
}
