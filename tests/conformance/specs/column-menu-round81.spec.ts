import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface IdDef {
  colId?: unknown;
  groupId?: unknown;
  children?: IdDef[];
}

const sides: Side[] = ['reference', 'opengrid'];

async function open(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

async function reset(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const api = window.__api;
    api.setGridOption('defaultColDef', undefined);
    api.setGridOption('defaultColGroupDef', undefined);
    api.setGridOption('rowData', []);
    api.setGridOption('columnDefs', []);
    await new Promise(resolve => setTimeout(resolve, 70));
  });
}

test('M7 round-81 undefined defaults do not rebuild the current column tree', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    await reset(page);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      let id = 'before';
      const raw = [{ colId: { toString: () => id }, field: 'name', width: 100 }];
      api.setGridOption('columnDefs', raw);
      await wait();
      id = 'after';
      raw[0]!.width = 180;
      api.setGridOption('defaultColDef', undefined);
      api.setGridOption('defaultColGroupDef', undefined);
      const before = api.getColumnState().map(entry => [entry.colId, entry.width]);
      api.setGridOption('defaultColDef', null as never);
      await wait();
      return {
        before,
        after: api.getColumnState().map(entry => [entry.colId, entry.width]),
      };
    });
    expect(actual, side).toEqual({
      before: [['before', 100]],
      after: [['after', 180]],
    });
  }
});

test('M7 round-81 browser coercion keeps mixed, current-group and old-group order', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    await reset(page);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      const calls: string[] = [];
      let sequence = 0;
      const id = (tag: string): { toString: () => string } => ({
        toString: () => {
          calls.push(tag);
          return `${tag}_${++sequence}`;
        },
      });
      const group = (tag: string, field: string): Record<string, unknown> => ({
        headerName: tag,
        groupId: id(tag),
        children: [{ colId: id(`L${tag}`), field, width: 100 }],
      });
      const raw = [group('G1', 'a'), group('G2', 'b')];
      let cursor = 0;
      const take = (): string[] => {
        const added = calls.slice(cursor).map(call => call.split('_')[0]!);
        cursor = calls.length;
        return added;
      };
      api.setGridOption('columnDefs', raw);
      await wait();
      const initial = take();
      api.setGridOption('defaultColDef', { resizable: true });
      await wait();
      const onDefault = take();
      const ids = (api.getColumnDefs() as IdDef[]).map(def => [
        String(def.groupId),
        String(def.children?.[0]?.colId),
      ]);
      return { initial, onDefault, ids };
    });
    expect(actual, side).toEqual({
      initial: ['G1', 'LG1', 'G2', 'LG2', 'G1', 'G2'],
      onDefault: ['G1', 'LG1', 'G2', 'LG2', 'G1', 'G1', 'G2', 'G2'],
      ids: [['G1_11', 'LG1_8'], ['G2_14', 'LG2_10']],
    });
  }
});
