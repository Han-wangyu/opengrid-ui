// HTTP harness for differential conformance gates. Serves the two built page
// sets (OpenGrid and reference), the quarantined vendor UMD bundles, and the
// SSRM wire endpoint while recording every block request per session so the
// two grid sides can be compared as request sequences.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname, join } from 'node:path';
import { createDataset, queryRows } from './protocol.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.map': 'application/json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml',
};

function safeResolve(root, relative) {
  const path = resolve(root, relative);
  if (!path.startsWith(root + sep) && path !== root) throw new Error('outside fixture root');
  return path;
}

export function startConformanceServer(options) {
  const dataset = createDataset(options.datasetSize ?? 20_000);
  const logs = new Map();

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://conformance.local');
    const pathname = url.pathname;
    try {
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
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 262144) {
            res.writeHead(413).end();
            return;
          }
        }
        const request = JSON.parse(body || '{}');
        const session = url.searchParams.get('session') ?? 'default';
        const history = logs.get(session) ?? [];
        history.push({ ...request, seq: history.length, at: Date.now() });
        logs.set(session, history);
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(JSON.stringify(queryRows(dataset, request)));
        return;
      }

      const base = pathname.startsWith('/vendor/')
        ? { root: options.vendorRoot, relative: pathname.slice('/vendor/'.length) }
        : { root: options.root, relative: pathname.slice(1) };
      const path = safeResolve(base.root, base.relative.endsWith('/') ? join(base.relative, 'index.html') : base.relative);
      const data = await readFile(path);
      res.writeHead(200, { 'Content-Type': MIME[extname(path)] ?? 'application/octet-stream' });
      res.end(data);
    } catch (error) {
      const code = error?.code;
      res.writeHead(code === 'ENOENT' ? 404 : 400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: error.message }));
    }
  });

  server.listen(options.port, '127.0.0.1');
  return { server, logs };
}

const invokedDirectly = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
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
