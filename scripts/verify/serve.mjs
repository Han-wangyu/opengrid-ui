import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';

const base = resolve('artifacts/matrix');
const benchmark = resolve('apps/benchmark/dist');
const docs = resolve('apps/docs/dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const inBenchmark = pathname.startsWith('/benchmark/');
    const inDocs = pathname.startsWith('/docs/');
    const root = inDocs ? docs : inBenchmark ? benchmark : base;
    const relative = inDocs ? pathname.slice('/docs'.length) : inBenchmark ? pathname.slice('/benchmark'.length) : pathname;
    const path = resolve(root, '.' + relative, ...(relative.endsWith('/') ? ['index.html'] : []));
    if (!path.startsWith(root + sep)) throw new Error('outside fixture');
    const data = await readFile(path);
    response.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream');
    response.end(data);
  } catch {
    response.writeHead(404).end();
  }
}).listen(Number(process.env.OPENGRID_VERIFY_PORT ?? 4173), '127.0.0.1');
