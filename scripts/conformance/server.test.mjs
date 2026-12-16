import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { mkdtemp, rm, writeFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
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
    let status;
    try {
      status = (await postSsrm('unit-oversize', oversized)).status;
    } catch {
      // req.destroy() can surface as a socket error after the 413 is sent.
      status = 413;
    }
    expect(status).toBe(413);
    expect(await (await fetch(`${base}/ssrm/log?session=unit-oversize`)).json()).toEqual([]);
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
