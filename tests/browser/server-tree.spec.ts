import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import type { BlockRequest } from '../../packages/plugin-pivot/src/engine/server';

type Request = Omit<BlockRequest, 'signal'>;
const endpoint = '**/__opengrid/server-tree';
const row = (grid: Locator, text: string) => grid.getByRole('gridcell', { name: new RegExp(`${text}$`) }).locator('..');

function response({ groupPath, query, range: [start, end] }: Request) {
  const groups = query.filter ? [['North', 'north']]
    : groupPath.length === 0 ? [['East', 'east'], ['West', 'west'], ['South', 'south']]
      : groupPath.length === 1 && groupPath[0] === 'east' ? [['Coast', 'coast'], ['Inland', 'inland']] : undefined;
  if (groups) return {
    total: groups.length,
    rows: groups.slice(start, end).map(([name, group]) => ({ id: name, name, group, amount: 0 })),
  };
  const coast = groupPath[1] === 'coast';
  const total = coast ? 500_000 : 3;
  return {
    total,
    rows: Array.from({ length: Math.max(0, Math.min(end, total) - start) }, (_, index) => {
      const number = start + index + 1;
      return { id: String(number), name: (coast ? 'Coast account ' : 'Delayed account ') + number, amount: number * 2 };
    }),
  };
}

function gate() {
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  return { ready, release };
}

test('@m4 opens and closes server groups in their original positions and scrolls a large nested branch by block', async ({ page }) => {
  const east = gate();
  const middle = gate();
  const sent: Request[] = [];
  const midrange = (request: Request) => request.groupPath[1] === 'coast'
    && request.range[0] > 249_000 && request.range[0] < 251_000;
  await page.route(endpoint, async route => {
    const request = route.request().postDataJSON() as Request;
    sent.push(request);
    if (request.groupPath.length === 1 && request.groupPath[0] === 'east'
      && sent.filter(read => read.groupPath[0] === 'east').length === 1) {
      await east.ready;
      return;
    }
    if (midrange(request)) {
      await middle.ready;
      return;
    }
    await route.fulfill({ json: response(request) });
  });
  const failedBlock = (match: (request: Request) => boolean) => page.waitForEvent('requestfailed', {
    predicate: request => request.url().endsWith('/__opengrid/server-tree') && match(request.postDataJSON() as Request),
  });
  await page.goto('/react17-arco262-ts4/dist/?server-tree');
  const grid = page.getByRole('treegrid', { name: 'Server accounts' });
  const eastRow = row(grid, 'East');
  const westRow = row(grid, 'West');
  const expand = eastRow.getByRole('button', { name: 'Expand row' });
  const collapse = eastRow.getByRole('button', { name: 'Collapse row' });
  await expect(grid).toHaveAttribute('aria-rowcount', '4');
  await expect(westRow).toHaveAttribute('aria-rowindex', '3');
  expect(sent.map(request => request.groupPath)).toEqual([[]]);

  await expand.focus();
  await page.keyboard.press('Enter');
  await expect(eastRow).toHaveAttribute('aria-busy', 'true');
  await expect(collapse).toBeFocused();
  await expect(westRow).toBeVisible();
  await expect.poll(() => sent.filter(request => request.groupPath[0] === 'east').length).toBe(1);
  const folded = failedBlock(request => request.groupPath[0] === 'east');
  await collapse.click();
  await folded;
  east.release();
  await expect(westRow).toHaveAttribute('aria-rowindex', '3');
  await expand.click();

  const coast = row(grid, 'Coast');
  await expect(coast).toHaveAttribute('aria-level', '2');
  await expect(westRow).toHaveAttribute('aria-rowindex', '5');
  expect(sent.filter(request => request.groupPath.length === 1 && request.groupPath[0] === 'east')).toHaveLength(2);
  await coast.getByRole('button', { name: 'Expand row' }).click();
  await expect(grid).toHaveAttribute('aria-rowcount', '500006');
  await expect(row(grid, 'Coast account 1')).toHaveAttribute('aria-level', '3');
  await page.getByRole('button', { name: 'Middle row' }).click();
  await expect.poll(() => sent.some(midrange)).toBe(true);
  const superseded = failedBlock(midrange);
  await page.getByRole('button', { name: 'Last row' }).click();
  await superseded;
  middle.release();
  const last = row(grid, 'Coast account 500000');
  await expect(last).toHaveAttribute('aria-rowindex', '500003');
  await expect(last.getByRole('gridcell', { name: '1000000' })).toBeVisible();
  await expect(westRow).toBeVisible();
  await expect(row(grid, 'South')).toBeVisible();
  expect(sent.filter(request => request.groupPath[1] === 'coast' && !midrange(request)).map(request => request.range[0])).toEqual([0, 499984]);
  expect(sent.every(request => request.range[1] - request.range[0] === 16 && request.columns.join() === 'name,amount')).toBe(true);
  expect(await grid.getByRole('row').count()).toBeLessThan(20);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('@m4 retries a failed branch and drops a late response from an earlier server query', async ({ page }) => {
  const west = gate();
  const sent: Request[] = [];
  let attempts = 0;
  const oldDelivered = gate();
  await page.route(endpoint, async route => {
    const request = route.request().postDataJSON() as Request;
    sent.push(request);
    if (request.groupPath[0] === 'west') {
      if (++attempts === 1) {
        await route.fulfill({ status: 503, json: { message: 'Temporarily unavailable' } });
        return;
      }
      await west.ready;
      await route.fulfill({ json: response(request) });
      oldDelivered.release();
      return;
    }
    await route.fulfill({ json: response(request) });
  });
  await page.goto('/react19-arco266-antd529/dist/?server-tree&ignore-abort');
  const grid = page.getByRole('treegrid', { name: 'Server accounts' });
  const westRow = row(grid, 'West');
  await westRow.getByRole('button', { name: 'Expand row' }).click();
  await expect(page.getByRole('alert')).toContainText('Unable to read server rows');
  await expect(row(grid, 'East')).toBeVisible();
  await expect(row(grid, 'South')).toBeVisible();
  expect(attempts).toBe(1);

  const retry = westRow.getByRole('button', { name: 'Retry loading row' });
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(westRow).toHaveAttribute('aria-busy', 'true');
  await expect(westRow.getByRole('button', { name: 'Collapse row' })).toBeFocused();
  await expect.poll(() => attempts).toBe(2);
  await page.getByRole('button', { name: 'Change query' }).click();
  await expect(row(grid, 'North')).toBeVisible();
  await expect(westRow).toHaveCount(0);
  west.release();
  await oldDelivered.ready;
  await expect(row(grid, 'North')).toHaveAttribute('aria-expanded', 'false');
  await expect(grid).toHaveAttribute('aria-rowcount', '2');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(sent.filter(request => request.query.filter)).toHaveLength(1);
  expect(sent.filter(request => request.query.filter)[0]?.query.groups).toEqual(['region', 'segment']);
});

function accounts([start, end]: Request['range']) {
  return {
    total: 8_192,
    rows: Array.from({ length: end - start }, (_, index) => {
      const number = start + index + 1;
      return { id: String(number), name: `Account ${number}`, amount: number * 2 };
    }),
  };
}

test('@m4 rejects a short flat block without shifting account rows and retries the failed block', async ({ page }) => {
  const starts: number[] = [];
  await page.route(endpoint, async route => {
    const { range } = route.request().postDataJSON() as Request;
    const data = accounts(range);
    if (range[0] === 0 && !starts.includes(0)) data.rows.shift();
    starts.push(range[0]);
    await route.fulfill({ json: data });
  });
  await page.goto('/react17-arco262-ts4/dist/?server-flat');
  const grid = page.getByRole('grid', { name: 'Flat server accounts' });
  await expect(page.getByRole('alert')).toContainText('Unable to read accounts');
  await expect(grid.getByRole('gridcell', { name: 'Account 2', exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Retry accounts' }).click();
  await expect(row(grid, 'Account 1')).toHaveAttribute('aria-rowindex', '2');
  await expect(row(grid, 'Account 2')).toHaveAttribute('aria-rowindex', '3');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(starts.sort((a, b) => a - b)).toEqual([0, 0, 128, 256]);
});

test('@m4 releases abandoned flat requests in a selectable ProGrid and preserves projected data', async ({ page }) => {
  const first = gate();
  const held = gate();
  const requests: Request[] = [];
  await page.route(endpoint, async route => {
    const request = route.request().postDataJSON() as Request;
    requests.push(request);
    if (request.range[0] === 0) {
      first.release();
      await held.ready;
      return;
    }
    await route.fulfill({ json: accounts(request.range) });
  });
  await page.goto('/react17-arco262-ts4/dist/?server-flat=selectable');
  await first.ready;
  const grid = page.getByRole('grid', { name: 'Flat server accounts' });
  try {
    await Promise.all([
      page.waitForEvent('requestfailed', { timeout: 5_000, predicate: request => request.url().endsWith('/__opengrid/server-tree')
        && (request.postDataJSON() as Request).range[0] === 0 }),
      page.getByRole('button', { name: 'Last account' }).click(),
    ]);
  } finally {
    held.release();
  }
  await expect(row(grid, 'Account 8192')).toHaveAttribute('aria-rowindex', '8193');
  expect(requests.every(request => request.columns.join() === 'name,amount')).toBe(true);
  await expect(grid.getByRole('columnheader').getByRole('checkbox')).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
