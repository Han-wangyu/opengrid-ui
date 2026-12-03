import { mkdir, writeFile } from 'node:fs/promises';
import { cpus, platform, release } from 'node:os';
import { chromium } from '@playwright/test';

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

async function load(page, rows, engine = 'js') {
  await page.goto(`${origin}/benchmark/?rows=${rows}&engine=${engine}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof window.__opengridBenchmark?.paintMs === 'number');
  return page.evaluate(() => window.__opengridBenchmark);
}

async function scrollSample(page) {
  return page.evaluate(async () => {
    const scroll = document.querySelector('[data-og-scroll]');
    const header = scroll.querySelector('.og-header');
    const longTasks = [];
    const observer = new PerformanceObserver(entries => {
      longTasks.push(...entries.getEntries().filter(entry => entry.duration >= 50).map(entry => entry.duration));
    });
    observer.observe({ type: 'longtask' });
    const timestamps = [];
    let blankFrames = 0;
    await new Promise(resolve => {
      const begin = performance.now();
      function frame(time) {
        const elapsed = time - begin;
        if (elapsed >= 250) {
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
          resolve();
        }
      }
      requestAnimationFrame(frame);
    });
    await new Promise(resolve => setTimeout(resolve, 25));
    observer.disconnect();
    const duration = timestamps.at(-1) - timestamps[0];
    return { fps: (timestamps.length - 1) * 1000 / duration, blankFrames, longTasks, frames: timestamps.length };
  });
}

async function traceSample(browser, page) {
  const client = await page.context().newCDPSession(page);
  await client.send('Performance.enable');
  await client.send('Tracing.start', { categories: 'devtools.timeline,blink.user_timing', transferMode: 'ReturnAsStream' });
  const result = await scrollSample(page);
  const trace = new Promise(resolve => client.once('Tracing.tracingComplete', resolve));
  await client.send('Tracing.end');
  const { stream } = await trace;
  let contents = '';
  if (stream) {
    let eof;
    do {
      const chunk = await client.send('IO.read', { handle: stream });
      contents += chunk.base64Encoded ? Buffer.from(chunk.data, 'base64').toString('utf8') : chunk.data;
      eof = chunk.eof;
    } while (!eof);
    await client.send('IO.close', { handle: stream });
  }
  const metrics = Object.fromEntries((await client.send('Performance.getMetrics')).metrics.map(metric => [metric.name, metric.value]));
  await writeFile(`${resultsDir}/scroll-trace.json`, contents);
  return { ...result, heapBytes: metrics.JSHeapUsedSize, chromium: browser.version() };
}

export async function benchmark({ includeWasm = false } = {}) {
  await mkdir(resultsDir, { recursive: true });
  const server = new AbortController();
  const child = await import('node:child_process').then(({ spawn }) => spawn('node', ['scripts/verify/serve.mjs'], {
    signal: server.signal, stdio: 'ignore', env: { ...process.env, OPENGRID_VERIFY_PORT: port },
  }));
  child.on('error', error => { if (error.name !== 'AbortError') console.error(error.message); });
  let browser;
  try {
    for (let attempt = 0; attempt < 40; attempt++) {
      const response = await fetch(`${origin}/benchmark/`).catch(() => undefined);
      if (response?.ok) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 850 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await load(page, 50_000);
    const samples = { paint50k: [], paint500k: [], intake50k: [], intake500k: [], sort500k: [] };
    const runs = Number(process.env.OPENGRID_BENCH_RUNS ?? 10);
    if (!Number.isInteger(runs) || runs < 5) throw new Error('Use at least five valid benchmark runs');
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
    const scroll = await traceSample(browser, page);
    const wasmSort = [];
    if (includeWasm) {
      for (let index = 0; index < runs; index++) {
        await load(page, 500_000, 'wasm');
        await page.getByRole('button', { name: 'Revenue' }).click();
        await page.waitForFunction(() => typeof window.__opengridBenchmark?.sortMs === 'number');
        wasmSort.push(await page.evaluate(() => window.__opengridBenchmark.sortMs));
      }
    }
    const report = {
      machine: { os: platform(), osRelease: release(), cpu: cpus()[0]?.model },
      runs, budgets, samples,
      paint50kMs: p95(samples.paint50k), paint500kMs: p95(samples.paint500k),
      sort500kMs: p95(samples.sort500k), scroll,
      ...(includeWasm && { wasmSort500kMs: p95(wasmSort), wasmSortSamples: wasmSort }),
    };
    const ok = report.paint50kMs < budgets.paint50kMs && report.paint500kMs < budgets.paint500kMs
      && report.sort500kMs < budgets.sort500kMs && scroll.fps >= budgets.fps
      && (!includeWasm || report.wasmSort500kMs < budgets.wasmSort500kMs)
      && scroll.blankFrames === budgets.blankFrames && scroll.longTasks.length === budgets.longTasks;
    await writeFile(`${resultsDir}/report.json`, JSON.stringify({ ...report, ok }, null, 2) + '\n');
    if (!ok) throw new Error(`Benchmark budgets missed. ${JSON.stringify(report)}`);
    return [report];
  } finally {
    await browser?.close();
    server.abort();
  }
}
