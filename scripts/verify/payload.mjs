import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const distributions = {
  core: 'packages/core/dist/index.js',
  defaultWorker: 'packages/core/dist/worker.js',
  arcoAdapter: 'packages/arco/dist/index.js',
  antdAdapter: 'packages/antd/dist/index.js',
};
const rows = 500_000;
const gzipLevel = 9;

function sizes(buffer) {
  return { rawBytes: buffer.length, gzipBytes: gzipSync(buffer, { level: gzipLevel }).length };
}

async function firstUse(browser, load, engine) {
  const context = await browser.newContext();
  try {
    const requests = [];
    context.on('requestfinished', request => requests.push(request));
    const page = await context.newPage();
    await load(page, rows, engine);
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    const assets = await Promise.all(requests.map(async request => {
      const response = await request.response();
      assert(response?.ok(), `First-use response failed for ${request.url()}`);
      const { pathname } = new URL(request.url());
      return { path: pathname, ...sizes(await response.body()) };
    }));
    assets.sort((left, right) => left.path.localeCompare(right.path));
    assert(assets.some(({ path }) => /\/[^/]*worker[^/]*\.js$/.test(path)), `Missing ${engine} Worker payload`);
    assert.equal(assets.some(({ path }) => path.endsWith('.wasm')), engine === 'wasm', `Unexpected WASM fetch for ${engine}`);
    const total = assets.reduce((sum, asset) => ({
      rawBytes: sum.rawBytes + asset.rawBytes,
      gzipBytes: sum.gzipBytes + asset.gzipBytes,
    }), { rawBytes: 0, gzipBytes: 0 });
    return { total, assets };
  } finally {
    await context.close();
  }
}

export async function benchmarkPayload(browser, load, { includeWasm, runtime }) {
  const distribution = Object.fromEntries(await Promise.all(Object.entries(distributions).map(async ([name, path]) =>
    [name, { path, ...sizes(await readFile(path)) }])));
  const js = await firstUse(browser, load, 'js');
  const wasm = includeWasm ? await firstUse(browser, load, 'wasm') : undefined;
  return {
    compression: { algorithm: 'gzip', level: gzipLevel, runtime, zlib: process.versions.zlib },
    distribution,
    firstUse: { rows, chromium: browser.version(), js, ...(wasm && { wasm }) },
  };
}
