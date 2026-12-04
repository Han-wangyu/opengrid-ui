import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpus, platform, release } from 'node:os';
import { chromium } from '@playwright/test';
import { benchmarkPayload } from './payload.mjs';
import { scrollMarks, summarizeScrollHeap } from './scroll-heap.mjs';

const port = '4175';
const origin = 'http://127.0.0.1:' + port;
const resultsDir = 'artifacts/benchmark';
const budgets = {
  paint50kMs: 30,
  paint500kMs: 120,
  sort500kMs: 350,
  wasmSort500kMs: 80,
  fps: 58,
  blankFrames: 0,
  longTasks: 0,
};

function p95(samples) {
  return [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * .95) - 1];
}

function benchmarkRuns() {
  const runs = Number(process.env.OPENGRID_BENCH_RUNS ?? 10);
  if (!Number.isInteger(runs) || runs < 5) throw new Error('Use at least five valid benchmark runs');
  return runs;
}

async function load(page, rows, engine = 'js') {
  await page.goto(`${origin}/benchmark/?rows=${rows}&engine=${engine}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__opengridBenchmark?.paintMs === 'number');
  return page.evaluate(() => window.__opengridBenchmark);
}

async function scrollSample(page) {
  return page.evaluate(async marks => {
    const scroll = document.querySelector('[data-og-scroll]');
    const header = scroll.querySelector('.og-header');
    const longTasks = [];
    const collectLongTasks = entries => {
      longTasks.push(...entries.filter(entry => entry.duration >= 50).map(entry => entry.duration));
    };
    const observer = new PerformanceObserver(entries => collectLongTasks(entries.getEntries()));
    observer.observe({ type: 'longtask' });
    const timestamps = [];
    let blankFrames = 0;
    await new Promise(resolve => {
      const begin = performance.now();
      function frame(time) {
        const elapsed = time - begin;
        if (elapsed >= 250) {
          if (!timestamps.length) performance.mark(marks.start);
          timestamps.push(time);
          const y = header.getBoundingClientRect().bottom + 4;
          const x = scroll.getBoundingClientRect().left + 12;
          const rendered = document.elementFromPoint(x, y)?.closest('[role="gridcell"]');
          if (!rendered) blankFrames++;
        }
        if (elapsed < 2250) {
          scroll.scrollTop += 36;
          requestAnimationFrame(frame);
        } else {
          performance.mark(marks.end);
          resolve();
        }
      }
      requestAnimationFrame(frame);
    });
    await new Promise(resolve => setTimeout(resolve, 25));
    collectLongTasks(observer.takeRecords());
    observer.disconnect();
    const duration = timestamps.at(-1) - timestamps[0];
    return { fps: (timestamps.length - 1) * 1000 / duration, blankFrames, longTasks, frames: timestamps.length };
  }, scrollMarks);
}

async function traceSample(browser, page, file) {
  const client = await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  await client.send('Tracing.start', {
    categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink.user_timing',
    transferMode: 'ReturnAsStream',
  });
  const result = await scrollSample(page);
  const trace = new Promise(resolve => client.once('Tracing.tracingComplete', resolve));
  await client.send('Tracing.end');
  const { stream, dataLossOccurred } = await trace;
  assert(stream, 'Chromium did not return the scroll trace');
  let contents = '';
  let eof;
  do {
    const chunk = await client.send('IO.read', { handle: stream });
    contents += chunk.base64Encoded ? Buffer.from(chunk.data, 'base64').toString('utf8') : chunk.data;
    eof = chunk.eof;
  } while (!eof);
  await client.send('IO.close', { handle: stream });
  const metrics = (await client.send('Performance.getMetrics')).metrics;
  await client.detach();
  await writeFile(`${resultsDir}/${file}`, contents);
  assert(!dataLossOccurred, 'Chromium dropped events from the scroll trace');
  return {
    ...result,
    heapBytes: metrics.find(metric => metric.name === 'JSHeapUsedSize')?.value,
    rendererHeap: summarizeScrollHeap(JSON.parse(contents).traceEvents),
    chromium: browser.version(),
  };
}

async function withBrowser(endpoint, task) {
  await mkdir(resultsDir, { recursive: true });
  const server = new AbortController();
  const child = spawn('node', ['scripts/verify/serve.mjs'], {
    signal: server.signal, stdio: 'ignore', env: { ...process.env, OPENGRID_VERIFY_PORT: port },
  });
  const stopped = new Promise(resolve => child.once('close', resolve));
  child.on('error', error => { if (error.name !== 'AbortError') console.error(error.message); });
  let browser;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      const response = await fetch(origin + endpoint).catch(() => undefined);
      if (response?.ok) { ready = true; break; }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!ready) throw new Error(`The built fixture is unavailable at ${endpoint}`);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    return await task(browser, page);
  } finally {
    await browser?.close();
    server.abort();
    await stopped;
  }
}

export async function benchmark({ includeWasm = false } = {}) {
  return withBrowser('/benchmark/', async (browser, page) => {
    await load(page, 50_000);
    const samples = { paint50k: [], paint500k: [], intake50k: [], intake500k: [], sort500k: [] };
    const runs = benchmarkRuns();
    for (const [rows, suffix] of [[50_000, '50k'], [500_000, '500k']]) {
      for (let index = 0; index < runs; index++) {
        const timing = await load(page, rows);
        samples['paint' + suffix].push(timing.paintMs);
        samples['intake' + suffix].push(timing.ingestionMs);
        if (rows === 500_000) {
          await page.getByRole('button', { name: 'Revenue' }).click();
          await page.waitForFunction(() => typeof window.__opengridBenchmark?.sortMs === 'number');
          samples.sort500k.push(await page.evaluate(() => window.__opengridBenchmark.sortMs));
        }
      }
    }
    const scroll = await traceSample(browser, page, 'scroll-trace.json');
    const wasmSort = [];
    let wasmScroll;
    if (includeWasm) {
      for (let index = 0; index < runs; index++) {
        await load(page, 500_000, 'wasm');
        await page.getByRole('button', { name: 'Revenue' }).click();
        await page.waitForFunction(() => typeof window.__opengridBenchmark?.sortMs === 'number');
        wasmSort.push(await page.evaluate(() => window.__opengridBenchmark.sortMs));
      }
      wasmScroll = await traceSample(browser, page, 'scroll-wasm-trace.json');
    }
    const runtime = process.versions.bun
      ? { name: 'Bun', version: process.versions.bun }
      : { name: 'Node.js', version: process.versions.node };
    const payload = await benchmarkPayload(browser, load, { includeWasm, runtime });
    await writeFile(`${resultsDir}/payload.json`, JSON.stringify(payload, null, 2) + '\n');
    const report = {
      machine: { os: platform(), osRelease: release(), cpu: cpus()[0]?.model, runtime },
      runs, budgets, samples, payload,
      paint50kMs: p95(samples.paint50k), paint500kMs: p95(samples.paint500k),
      sort500kMs: p95(samples.sort500k), scroll,
      ...(wasmScroll && { wasmSort500kMs: p95(wasmSort), wasmSortSamples: wasmSort, wasmScroll }),
    };
    const scrolls = wasmScroll ? [scroll, wasmScroll] : [scroll];
    const ok = report.paint50kMs < budgets.paint50kMs && report.paint500kMs < budgets.paint500kMs
      && report.sort500kMs < budgets.sort500kMs && (!includeWasm || report.wasmSort500kMs < budgets.wasmSort500kMs)
      && scrolls.every(result => result.fps >= budgets.fps && result.blankFrames === budgets.blankFrames
        && result.longTasks.length === budgets.longTasks);
    await writeFile(`${resultsDir}/report.json`, JSON.stringify({ ...report, ok }, null, 2) + '\n');
    if (!ok) throw new Error(`Benchmark budgets missed. ${JSON.stringify(report)}`);
    return [report];
  });
}

function clickAndRead(page, target) {
  return page.evaluate(({ selector, resultSelector, expected, timeout = 5000 }) => new Promise((resolve, reject) => {
    const action = document.querySelector(selector);
    if (!action) { reject(new Error(`Action ${selector} is unavailable`)); return; }
    const start = performance.now();
    function frame() {
      const elapsed = performance.now() - start;
      const result = document.querySelector(resultSelector);
      if (result && (expected === undefined || result.textContent.trim() === expected)) {
        resolve({ ms: elapsed, text: result.textContent });
      } else if (elapsed > timeout) reject(new Error(`The grid did not render ${resultSelector}`));
      else requestAnimationFrame(frame);
    }
    action.click();
    requestAnimationFrame(frame);
  }), target);
}

export async function localWorkerBenchmark() {
  const endpoint = '/react17-arco262-ts4/dist/?local-worker=500000';
  const sort = '[role="columnheader"][data-og-col-id="amount"] button.og-sort';
  const targets = [
    { metric: 'coldSortMs', selector: sort, row: 1, expected: '1' },
    { metric: 'warmReverseMs', selector: sort, row: 0, expected: '499,999' },
    { metric: 'nextPageMs', selector: 'button[aria-label="Next page"]', row: 0, expected: '499,979' },
  ];
  return withBrowser(endpoint, async (browser, page) => {
    const samples = { coldSortMs: [], warmReverseMs: [], nextPageMs: [] };
    const runs = benchmarkRuns();
    for (let index = 0; index <= runs; index++) {
      await page.goto(origin + endpoint);
      await page.locator('[data-og-row-index="1"] [data-og-col-id="amount"]').waitFor();
      for (const target of targets) {
        const { ms } = await clickAndRead(page, {
          selector: target.selector, expected: target.expected,
          resultSelector: `[data-og-row-index="${target.row}"] [data-og-col-id="amount"]`,
        });
        if (index > 0) samples[target.metric].push(ms);
      }
      if (page.workers().length !== 1) throw new Error('The local grid must query through one Worker');
    }
    const p95Ms = Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, p95(values)]));
    const ok = p95Ms.coldSortMs < budgets.sort500kMs && p95Ms.warmReverseMs < budgets.sort500kMs;
    const report = {
      machine: { os: platform(), osRelease: release(), cpu: cpus()[0]?.model, node: process.version, chromium: browser.version() },
      host: { react: '17.0.2', arco: '2.62.1', rows: 500_000, pageSize: 20, seededShuffledNumericColumn: true },
      measurement: 'Browser event to the next animation frame that contains the expected value. Cold sorts include projection extraction and Worker startup.',
      runs, sortBudgetMs: budgets.sort500kMs, p95Ms, samples, ok,
    };
    await writeFile(`${resultsDir}/pro-local.json`, JSON.stringify(report, null, 2) + '\n');
    if (!ok) throw new Error(`Local query benchmark budgets missed. ${JSON.stringify(p95Ms)}`);
    return [report];
  });
}

export async function engineScaleBenchmark() {
  const endpoint = '/react17-arco262-ts4/dist/?engine-scale=';
  const firstScore = '[data-og-row-index="0"] [data-og-col-id="score"]';
  return withBrowser(endpoint + 500_000, async (browser, page) => {
    const results = [];
    const runs = benchmarkRuns();
    for (const rows of [500_000, 5_000_000]) {
      for (const backend of ['js', 'wasm']) {
        const samples = { ascending: [], filtered: [], descending: [] };
        for (let sample = 0; sample <= runs; sample++) {
          await page.goto(`${origin}${endpoint}${rows}&backend=${backend}`);
          await page.locator(firstScore).waitFor();
          assert.equal(page.workers().length, 1);
          if (backend === 'wasm') assert.match(page.workers()[0].url(), /wasm-worker/);
          for (const [action, expected, total] of [['ascending', '0', rows], ['filtered', '23', rows / 50], ['descending', String(rows - 1), rows]]) {
            const { ms } = await clickAndRead(page, {
              selector: `button[data-engine-action="${action}"]`, resultSelector: firstScore, expected, timeout: 30_000,
            });
            assert.equal(await page.getByRole('grid', { name: 'Numeric scores' }).getAttribute('aria-rowcount'), String(total + 1));
            if (sample > 0) samples[action].push(ms);
          }
        }
        results.push({ rows, backend, p95Ms: Object.fromEntries(Object.entries(samples).map(([name, times]) => [name, p95(times)])), samples });
      }
    }
    const report = {
      machine: { os: platform(), osRelease: release(), cpu: cpus()[0]?.model, node: process.version, chromium: browser.version() },
      host: { react: '17.0.2', arco: '2.62.1' },
      workload: 'Two transferred Int32 columns. Ascending sort on scrambled distinct scores, filter to two of 100 buckets and sort, then full descending sort.',
      measurement: 'Button click to the first animation frame with the expected score. One warmup per backend and row count. The Worker stays mounted through a run.',
      runs, results,
    };
    await writeFile(`${resultsDir}/engine-scale.json`, JSON.stringify(report, null, 2) + '\n');
    return [report];
  });
}

export async function pivotBenchmark() {
  const endpoint = '/react17-arco262-ts4/dist/?native-pivot=';
  return withBrowser(endpoint + 500_000, async (browser, page) => {
    const runs = benchmarkRuns();
    const report = [];
    for (const rows of [500_000, 5_000_000]) {
      const digests = new Map();
      const results = {};
      for (const backend of ['js', 'wasm']) {
        const samples = { cold: [], warm: [] };
        for (let index = 0; index <= runs; index++) {
          await page.goto(`${origin}${endpoint}${rows}&pivot-backend=${backend}`);
          await page.getByRole('button', { name: 'Build pivot' }).waitFor();
          for (const [stage, action, axis] of [
            ['cold', '[data-build-pivot]', 'region'], ['warm', '[data-transpose-pivot]', 'period'],
          ]) {
            const sample = await clickAndRead(page, {
              selector: action, timeout: 30_000,
              resultSelector: `[aria-busy="false"] > [data-pivot-axis="${axis}"][data-pivot-backend="${backend}"]`,
            });
            const digest = createHash('sha256').update(sample.text).digest('hex');
            if (digests.has(axis) && digests.get(axis) !== digest) throw new Error(`Pivot report mismatch at ${rows} rows`);
            digests.set(axis, digest);
            if (index > 0) samples[stage].push(sample.ms);
          }
        }
        results[backend] = { coldP95Ms: p95(samples.cold), warmP95Ms: p95(samples.warm), samples };
      }
      report.push({ rows, digests: Object.fromEntries(digests), ...results });
    }
    const machine = { os: platform(), osRelease: release(), cpu: cpus()[0]?.model, node: process.version, chromium: browser.version() };
    const output = {
      machine, runs, host: { react: '17.0.2', arco: '2.62.1' },
      workload: '32 regions × 8 periods, one decimal column, sum, avg, min, max and count',
      measurement: 'Browser event to the first animation frame containing the confirmed report. Each backend has one warmup. First reports include projection and Worker startup. Transposing reuses projections. JavaScript is selected explicitly.',
      results: report,
    };
    await writeFile(`${resultsDir}/pivot.json`, JSON.stringify(output, null, 2) + '\n');
    return report;
  });
}
