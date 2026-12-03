import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';

const base = resolve('artifacts/matrix');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const path = resolve(base, '.' + pathname, ...(pathname.endsWith('/') ? ['index.html'] : []));
    if (!path.startsWith(base + sep)) throw new Error('outside fixture');
    const data = await readFile(path);
    response.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream');
    response.end(data);
  } catch {
    response.writeHead(404).end();
  }
}).listen(4173, '127.0.0.1');
