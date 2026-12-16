import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { connect } from 'node:net';
import { startConformanceServer, safeResolve } from './server.mjs';

let root;
let outsideRoot;
let server;
let base;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'og-conformance-'));
  outsideRoot = await mkdtemp(join(tmpdir(), 'og-conformance-outside-'));
  await writeFile(join(root, 'index.html'), '<!doctype html>');
  await writeFile(join(outsideRoot, 'secret.txt'), 'secret');
  await symlink(join(outsideRoot, 'secret.txt'), join(root, 'escape.txt'));
  await symlink(join(root, 'index.html'), join(root, 'alias.txt'));
  server = startConformanceServer({ root, vendorRoot: root, port: 0, datasetSize: 1000 });
  await new Promise(resolve => server.server.once('listening', resolve));
  base = `http://127.0.0.1:${server.server.address().port}`;
});

afterAll(async () => {
  await new Promise(resolve => server.server.close(resolve));
  await rm(root, { recursive: true, force: true });
  await rm(outsideRoot, { recursive: true, force: true });
});

async function postSsrm(session, body) {
  return fetch(`${base}/ssrm?session=${session}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

describe('conformance static serving', () => {
  it('serves files from the fixture root', async () => {
    const response = await fetch(`${base}/index.html`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('<!doctype html>');
  });

  it('maps directory requests such as GET / to 404, not 400', async () => {
    const response = await fetch(`${base}/`);
    expect(response.status).toBe(404);
  });

  it('keeps encoded traversal sequences inside the fixture root (404, no escape)', async () => {
    const response = await fetch(`${base}/..%2fpackage.json`);
    expect([400, 404]).toContain(response.status);
  });

  it('answers a malformed request target on a raw socket with 400 instead of crashing', async () => {
    const port = server.server.address().port;
    const raw = connect(port, '127.0.0.1');
    await new Promise(resolve => raw.once('connect', resolve));
    raw.write('GET http://[::1/bad HTTP/1.1\r\nHost: conformance.local\r\nConnection: close\r\n\r\n');
    const chunks = [];
    for await (const chunk of raw) chunks.push(chunk);
    raw.destroy();
    const response = Buffer.concat(chunks).toString('utf8');
    expect(response.split('\r\n')[0]).toMatch(/^HTTP\/1\.1 400/);
    // The server process is still alive and serving after the bad request.
    const followUp = await fetch(`${base}/index.html`);
    expect(followUp.status).toBe(200);
  });

  it('safeResolve rejects paths that resolve outside the root', () => {
    expect(safeResolve(root, 'index.html')).toBe(join(root, 'index.html'));
    expect(() => safeResolve(root, '../../etc/passwd')).toThrow('outside fixture root');
    expect(() => safeResolve(root, join(root, '..', 'secret'))).toThrow('outside fixture root');
  });

  it('blocks symlinks that escape the fixture root but serves in-root links', async () => {
    const escapeResponse = await fetch(`${base}/escape.txt`);
    expect(escapeResponse.status).toBe(400);
    expect(await escapeResponse.text()).not.toContain('secret');

    const aliasResponse = await fetch(`${base}/alias.txt`);
    expect(aliasResponse.status).toBe(200);
    expect(await aliasResponse.text()).toBe('<!doctype html>');
  });
});

describe('SSRM wire endpoint', () => {
  it('stamps per-session seq numbers and exposes the log', async () => {
    const body = JSON.stringify({ startRow: 0, endRow: 100, groupKeys: [] });
    const response = await postSsrm('unit-seq', body);
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(Array.isArray(payload.rowData)).toBe(true);

    const log = await (await fetch(`${base}/ssrm/log?session=unit-seq`)).json();
    expect(log).toHaveLength(1);
    expect(log[0].seq).toBe(0);
    expect(log[0].startRow).toBe(0);

    const deleteResponse = await fetch(`${base}/ssrm/log?session=unit-seq`, { method: 'DELETE' });
    expect(deleteResponse.status).toBe(204);
    expect(await (await fetch(`${base}/ssrm/log?session=unit-seq`)).json()).toEqual([]);
  });

  it('caps request bodies by byte length, not UTF-16 string length', async () => {
    // 90_000 euro signs are 270_000 UTF-8 bytes but only 90_000 string units.
    const oversized = '€'.repeat(90_000);
    const response = await postSsrm('unit-oversize', oversized);
    expect(response.status).toBe(413);
    expect(response.headers.get('connection')).toBe('close');
    expect(await (await fetch(`${base}/ssrm/log?session=unit-oversize`)).json()).toEqual([]);
  });

  it('keeps concurrent same-session posts in one array with contiguous seq', async () => {
    const parallel = 20;
    const responses = await Promise.all(
      Array.from({ length: parallel }, (_, index) =>
        postSsrm('unit-concurrent', JSON.stringify({ startRow: index * 10, endRow: index * 10 + 10 }))),
    );
    expect(responses.every(response => response.ok)).toBe(true);
    const log = await (await fetch(`${base}/ssrm/log?session=unit-concurrent`)).json();
    expect(log).toHaveLength(parallel);
    expect(log.map(entry => entry.seq)).toEqual(Array.from({ length: parallel }, (_, index) => index));
    const starts = new Set(log.map(entry => entry.startRow));
    expect(starts).toEqual(new Set(Array.from({ length: parallel }, (_, index) => index * 10)));
  });

  it('does not resurrect entries logged before a DELETE when a post lands afterward', async () => {
    const body = JSON.stringify({ startRow: 0, endRow: 10 });
    expect((await postSsrm('unit-rebirth', body)).status).toBe(200);
    expect((await fetch(`${base}/ssrm/log?session=unit-rebirth`, { method: 'DELETE' })).status).toBe(204);
    expect((await postSsrm('unit-rebirth', body)).status).toBe(200);
    const log = await (await fetch(`${base}/ssrm/log?session=unit-rebirth`)).json();
    expect(log).toHaveLength(1);
    expect(log[0].seq).toBe(0);
  });

  it('answers a queryRows failure with 400 and leaves the session log clean', async () => {
    const response = await postSsrm('unit-bad-window', JSON.stringify({ startRow: -1, endRow: 10 }));
    expect(response.status).toBe(400);
    // The response must terminate (no hung socket) and carry a JSON error body.
    const body = await response.json();
    expect(body.error).toMatch(/invalid startRow/);
    // The rejected request never entered the session history.
    expect(await (await fetch(`${base}/ssrm/log?session=unit-bad-window`)).json()).toEqual([]);
    // A brand-new session rejected at validation must not hold a map slot:
    // repeated 400s can never exhaust MAX_SESSIONS for legitimate grids.
    expect(server.logs.has('unit-bad-window')).toBe(false);
  });

  it('refuses further entries once the per-session log cap is reached', async () => {
    const body = JSON.stringify({ startRow: 0, endRow: 10 });
    let lastStatus = 200;
    for (let i = 0; i < 501; i += 1) {
      lastStatus = (await postSsrm('unit-cap', body)).status;
    }
    expect(lastStatus).toBe(429);
    const log = await (await fetch(`${base}/ssrm/log?session=unit-cap`)).json();
    expect(log.length).toBe(500);
  }, 30_000);

  it('refuses new sessions once the session cap is reached', async () => {
    const body = JSON.stringify({ startRow: 0, endRow: 10 });
    const statuses = [];
    for (let i = 0; i < 129; i += 1) {
      statuses.push((await postSsrm(`unit-session-${Date.now()}-${i}`, body)).status);
    }
    // Other tests in this file may already hold session slots, so assert the
    // cap shape — a run of successes followed by only rejections — rather
    // than an exact rejection index.
    const firstRejection = statuses.findIndex(status => status === 429);
    expect(firstRejection).toBeGreaterThan(0);
    expect(statuses.slice(0, firstRejection).every(status => status === 200)).toBe(true);
    expect(statuses.slice(firstRejection).every(status => status === 429)).toBe(true);
  }, 30_000);
});
