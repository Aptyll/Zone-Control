/**
 * The match server for your own machine: real rooms, real connections, no account needed.
 *
 *   npm run match-server            then, in another terminal:
 *   VITE_MATCH_SERVER=http://localhost:8787 npm run dev
 *
 * PORT changes the port. LAG=150 delays every message by 150 ms each way and JITTER=100 adds up to 100 ms more at
 * random, to feel what a bad connection is like. The public server is server/worker.ts; both run server/room.ts.
 */
import { createServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { Room, TURN_MS, type Link } from '../server/room';
import { MAX_MESSAGE, cleanCode } from '../src/net/protocol';

const port = Number(process.env.PORT ?? 8787);
const lag = Number(process.env.LAG ?? 0);
const jitter = Number(process.env.JITTER ?? 0);
const rooms = new Map<string, Room>();

/** Delays messages but keeps their order, like a real connection. */
function delayed(): (run: () => void) => void {
  if (!lag && !jitter) return (run) => run();
  let last = 0;
  return (run) => {
    last = Math.max(last, performance.now() + lag + Math.random() * jitter);
    setTimeout(run, last - performance.now());
  };
}

const http = createServer((_, res) => res.end('Zone Control match server\n'));
new WebSocketServer({ server: http, maxPayload: MAX_MESSAGE }).on('connection', (socket: WebSocket, req) => {
  const code = cleanCode(new URL(req.url ?? '/', 'http://x').searchParams.get('code') ?? '');
  if (!code) return socket.close();
  let room = rooms.get(code);
  if (!room) rooms.set(code, (room = new Room(code)));
  const out = delayed();
  const inn = delayed();
  const link: Link = { send: (text) => out(() => socket.readyState === socket.OPEN && socket.send(text)), close: () => out(() => socket.close()) };
  socket.on('message', (data) => inn(() => room.receive(link, String(data), Date.now())));
  socket.on('close', () => inn(() => room.closed(link, Date.now())));
  socket.on('error', () => socket.close());
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    room.pulse(now);
    if (room.idle(now)) rooms.delete(code);
  }
}, TURN_MS / 2);

http.listen(port, () => console.log(`Match server on http://localhost:${port}`));
