// HTTP harness for differential conformance gates. Serves the two built page
// sets (OpenGrid and reference), the quarantined vendor UMD bundles, and the
// SSRM wire endpoint while recording every block request per session so the
// two grid sides can be compared as request sequences.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { resolve, sep, extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Buffer } from 'node:buffer';
import { createDataset, queryRows } from './protocol.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.map': 'application/json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
};

// Harness bounds: a legitimate gate scrolls through at most a few dozen
// blocks per session, so these caps only trigger on runaway or hostile clients.
const MAX_BODY_BYTES = 262144;
const MAX_LOG_ENTRIES_PER_SESSION = 500;
const MAX_SESSIONS = 128;

export function safeResolve(root, relative) {
  const path = resolve(root, relative);
  if (!path.startsWith(root + sep) && path !== root) throw new Error('outside fixture root');
  return path;
}

// Resolves symlinks before the prefix check so a link planted inside the
// fixture cannot serve a file that physically lives outside the root.
export function safeRealpath(root, relative) {
  const path = realpathSync(safeResolve(root, relative));
  if (!path.startsWith(root + sep) && path !== root) throw new Error('symlink escapes fixture root');
  return path;
}

export function startConformanceServer(options) {
  const dataset = createDataset(options.datasetSize ?? 20_000);
  const logs = new Map();
  // Normalize roots once at startup so callers may pass relative paths.
  const root = realpathSync(options.root);
  const vendorRoot = realpathSync(options.vendorRoot);

  const server = createServer(async (req, res) => {
    try {
      // URL parsing must stay inside the try: a malformed request target on a
      // raw socket (fetch clients reject it before sending) would otherwise
      // reject the async handler and crash the process as unhandledRejection.
      const url = new URL(req.url ?? '/', 'http://conformance.local');
      const pathname = url.pathname;
      if (pathname === '/ssrm/log' && req.method === 'GET') {
        const session = url.searchParams.get('session') ?? 'default';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(logs.get(session) ?? []));
        return;
      }
      if (pathname === '/ssrm/log' && req.method === 'DELETE') {
        logs.delete(url.searchParams.get('session') ?? 'default');
        res.writeHead(204).end();
        return;
      }
      if (pathname === '/ssrm') {
        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
          }).end();
          return;
        }
        if (req.method !== 'POST') {
          res.writeHead(405).end();
          return;
        }
        const session = url.searchParams.get('session') ?? 'default';
        const chunks = [];
        let bodyBytes = 0;
        for await (const chunk of req) {
          bodyBytes += Buffer.byteLength(chunk);
          if (bodyBytes > MAX_BODY_BYTES) {
            // Flush the response before tearing down the socket so the client
            // observes a real 413 instead of an undifferentiated reset.
            res.writeHead(413, { Connection: 'close' });
            res.end(() => req.destroy());
            return;
          }
          chunks.push(chunk);
        }
        const request = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        // Compute before allocating anything: a malformed request returns a
        // clean 400 without consuming a MAX_SESSIONS slot, and the critical
        // section below only ever sees validated requests.
        const payload = queryRows(dataset, request);
        // Synchronous critical section. Node runs this whole block in one turn,
        // so concurrent same-session posts always share the map's own array:
        // no duplicate seq=0, no last-writer clobbering, and a DELETE cannot be
        // undone by a request that captured an old array reference.
        if (!logs.has(session)) {
          if (logs.size >= MAX_SESSIONS) {
            res.writeHead(429, { 'Content-Type': 'application/json' })
              .end(JSON.stringify({ error: 'session limit reached' }));
            return;
          }
          logs.set(session, []);
        }
        const history = logs.get(session);
        if (history.length >= MAX_LOG_ENTRIES_PER_SESSION) {
          res.writeHead(429, { 'Content-Type': 'application/json' })
            .end(JSON.stringify({ error: 'session log limit reached' }));
          return;
        }
        history.push({ ...request, seq: history.length, at: Date.now() });
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(JSON.stringify(payload));
        return;
      }

      const base = pathname.startsWith('/vendor/')
        ? { root: vendorRoot, relative: pathname.slice('/vendor/'.length) }
        : { root, relative: pathname.slice(1) };
      const path = safeRealpath(base.root, base.relative.endsWith('/') ? join(base.relative, 'index.html') : base.relative);
      const data = await readFile(path);
      res.writeHead(200, { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' });
      res.end(data);
    } catch (error) {
      // Defensive: any future write-before-throw path must terminate the
      // socket instead of attempting a second status line and hanging.
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const code = error?.code;
      // A directory path (e.g. GET /) is a missing resource, not a bad request.
      const status = code === 'ENOENT' || code === 'EISDIR' ? 404 : 400;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: error.message }));
    }
  });

  server.listen(options.port, '127.0.0.1');
  return { server, logs };
}

const invokedDirectly = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  const port = Number(process.env.OPENGRID_CONFORMANCE_PORT ?? 8130);
  startConformanceServer({
    root: resolve('artifacts/conformance-fixture/pages'),
    vendorRoot: resolve('artifacts/conformance-fixture/vendor'),
    port,
    datasetSize: Number(process.env.OPENGRID_CONFORMANCE_ROWS ?? 20_000),
  });
  console.log(`conformance server on http://127.0.0.1:${port}`);
}
