// serve.ts - a tiny static server for the game. Node standard library only.
//
//   /                       game/index.html
//   /src/*.js               game/src/*.js
//   /game/*                 game/*
//   /vendor/makefun-game.ts vendor/makefun-game.ts
//
// It binds localhost by default and sets no-store so a reload always shows the
// file you just edited.

import { createServer, type Server } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ts': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2',
};

export interface ServerOptions {
  port?: number;
  host?: string;
  root?: string;
  quiet?: boolean;
}

export interface RunningServer {
  server: Server;
  url: string;
  port: number;
  host: string;
  close: () => Promise<void>;
}

/** Maps a URL pathname to a file inside the project, or null when it is not served. */
function resolvePath(rawPath: string, root: string): string | null {
  let pathname: string;
  try {
    pathname = decodeURIComponent(rawPath.split('?')[0]!.split('#')[0]!);
  } catch {
    return null;
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  if (pathname === '/vendor/makefun-game.ts') return join(root, 'vendor', 'makefun-game.ts');

  let relative: string;
  if (pathname.startsWith('/game/')) relative = pathname.slice('/game/'.length);
  else relative = pathname.slice(1);

  const normalized = normalize(relative);
  if (normalized.startsWith('..') || normalized.includes(`..${sep}`)) return null;
  if (normalized.includes('\0')) return null;

  // bare paths are game files, unless they point at a real top-level file
  const gameFile = join(root, 'game', normalized);
  if (pathname.startsWith('/game/')) return gameFile;
  if (relative === 'index.html' || relative.startsWith('src/')) return gameFile;
  return gameFile;
}

export function createStaticServer(options: ServerOptions = {}): RunningServer {
  const root = options.root ? resolve(options.root) : ROOT;
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 5173;

  const server = createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', allow: 'GET, HEAD' });
      res.end('method not allowed\n');
      return;
    }
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const file = resolvePath(url.pathname, root);
    if (file === null) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('forbidden\n');
      return;
    }
    try {
      const info = await stat(file);
      if (!info.isFile()) throw new Error('not a file');
      const body = await readFile(file);
      const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
      res.writeHead(200, {
        'content-type': type,
        'content-length': body.byteLength,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      if (req.method === 'HEAD') res.end();
      else res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('not found\n');
    }
  });

  return {
    server,
    host,
    port,
    url: `http://${host}:${port}`,
    close: () =>
      new Promise<void>((done, fail) => {
        server.close((err) => (err ? fail(err) : done()));
      }),
  };
}

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const running = createStaticServer(options);
  await new Promise<void>((done, fail) => {
    running.server.once('error', fail);
    running.server.listen(running.port, running.host, () => {
      running.server.off('error', fail);
      done();
    });
  });
  const address = running.server.address();
  if (address && typeof address === 'object') running.port = address.port;
  running.url = `http://${running.host}:${running.port}`;
  return running;
}
