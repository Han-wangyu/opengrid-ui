import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  children?: Def[];
}

interface State {
  colId: string;
  width: number;
}

interface Round59Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
    getColumnDef(key: unknown): Def | null;
    getColumnState(): State[];
    setColumnWidths(entries: unknown[]): void;
    applyColumnState(params: Record<string, unknown>): boolean;
    addEventListener(type: string, listener: (event: unknown) => void): void;
  };
}

const sides: Side[] = ['reference', 'opengrid'];

test('M7 round-59 default group ids are ignored and group defaults commit', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round59Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const read = () => api.getColumnDefs().map(group => ({
        headerName: group.headerName ?? null,
        groupId: group.groupId ?? null,
      }));
      api.setGridOption('defaultColGroupDef', {
        headerName: 'Default', groupId: 'defaultGroup', marryChildren: true,
      });
      api.setGridOption('columnDefs', [
        { children: [{ colId: 'a' }] },
        { children: [{ colId: 'b' }] },
      ]);
      await wait(100);
      const initial = read();
      let everything = 0;
      api.addEventListener('columnEverythingChanged', () => { everything += 1; });

      api.setGridOption('defaultColGroupDef', { headerName: 'After' });
      await wait(100);
      const updated = { groups: read(), everything };
      api.setGridOption('defaultColGroupDef', undefined);
      await wait(100);
      const cleared = { groups: read(), everything };

      api.setGridOption('columnDefs', undefined);
      await wait(60);
      api.setGridOption('defaultColGroupDef', { headerName: 'AfterUndef' });
      await wait(100);
      const retained = read();
      return { initial, updated, cleared, retained };
    });

    expect(result.initial, side).toEqual([
      { headerName: 'Default', groupId: '0' },
      { headerName: 'Default', groupId: '1' },
    ]);
    expect(result.updated, side).toEqual({
      groups: [
        { headerName: 'After', groupId: '0' },
        { headerName: 'After', groupId: '1' },
      ],
      everything: 1,
    });
    expect(result.cleared, side).toEqual({
      groups: [
        { headerName: null, groupId: '0' },
        { headerName: null, groupId: '1' },
      ],
      everything: 2,
    });
    expect(result.retained, side).toEqual([
      { headerName: 'AfterUndef', groupId: '0' },
      { headerName: 'AfterUndef', groupId: '1' },
    ]);
  }
});

test('M7 round-59 direct width calls reject invalid known batches atomically', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round59Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      api.setGridOption('columnDefs', [
        { colId: 'a', width: 140, minWidth: 100, maxWidth: 200 },
        { colId: 'b', width: 130, minWidth: 80, maxWidth: 200 },
      ]);
      await wait(100);
      const events: string[][] = [];
      api.addEventListener('columnResized', (value) => {
        const event = value as { columns?: Array<{ getColId(): string }> };
        events.push(event.columns?.map(column => column.getColId()) ?? []);
      });
      const widths = () => api.getColumnState().map(entry => [entry.colId, entry.width]);

      api.setColumnWidths([
        { key: 'a', newWidth: 160 }, { key: 'b', newWidth: 250 },
      ]);
      await wait(60);
      const above = widths();
      api.setColumnWidths([
        { key: 'a', newWidth: 50 }, { key: 'b', newWidth: 150 },
      ]);
      await wait(60);
      const below = widths();
      api.setColumnWidths([
        { key: 'a', newWidth: 160 }, { key: 'missing', newWidth: 180 },
      ]);
      await wait(60);
      const unknown = widths();
      api.setColumnWidths([
        { key: 'a', newWidth: '180' }, { key: 'b', newWidth: 150 },
      ]);
      await wait(60);
      const numericString = widths();
      const directEvents = events.splice(0);

      api.applyColumnState({ state: [
        { colId: 'a', width: 280 }, { colId: 'b', width: 50 },
      ] });
      await wait(60);
      return { above, below, unknown, numericString, directEvents, applyState: widths() };
    });

    expect(result.above, side).toEqual([['a', 140], ['b', 130]]);
    expect(result.below, side).toEqual([['a', 140], ['b', 130]]);
    expect(result.unknown, side).toEqual([['a', 160], ['b', 130]]);
    expect(result.numericString, side).toEqual([['a', 180], ['b', 150]]);
    expect(result.directEvents, side).toEqual([
      ['a', 'b'], ['a', 'b'], ['a'], ['a', 'b'],
    ]);
    expect(result.applyState, side).toEqual([['a', 200], ['b', 150]]);
  }
});

test('M7 round-59 committed definition snapshots ignore caller mutation', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(() => {
      const api = (window as unknown as Round59Window).__api;
      const rawLeaf: Def = { colId: 'a', headerName: 'RawLeafInit' };
      const rawGroup: Def = { headerName: 'RawGroupInit', children: [rawLeaf] };
      const defaultLeaf: Def = { headerName: 'DefaultLeafInit' };
      const defaultGroup: Def = { headerName: 'DefaultGroupInit' };
      api.setGridOption('defaultColDef', defaultLeaf);
      api.setGridOption('defaultColGroupDef', defaultGroup);
      api.setGridOption('columnDefs', [rawGroup]);
      rawLeaf.headerName = 'RawLeafMutated';
      rawGroup.headerName = 'RawGroupMutated';
      defaultLeaf.headerName = 'DefaultLeafMutated';
      defaultGroup.headerName = 'DefaultGroupMutated';

      const initial = api.getColumnDefs()[0]!;
      const single = api.getColumnDef('a');
      const nextLeaf: Def = { colId: 'b', headerName: 'NextLeafInit' };
      const nextGroup: Def = { headerName: 'NextGroupInit', children: [nextLeaf] };
      api.setGridOption('columnDefs', [nextGroup]);
      nextLeaf.headerName = 'NextLeafMutated';
      nextGroup.headerName = 'NextGroupMutated';
      const next = api.getColumnDefs()[0]!;
      return {
        initialGroup: initial.headerName,
        initialLeaf: initial.children?.[0]?.headerName,
        single: single?.headerName,
        nextGroup: next.headerName,
        nextLeaf: next.children?.[0]?.headerName,
      };
    });

    expect(result, side).toEqual({
      initialGroup: 'RawGroupInit',
      initialLeaf: 'RawLeafInit',
      single: 'RawLeafInit',
      nextGroup: 'NextGroupInit',
      nextLeaf: 'NextLeafInit',
    });
  }
});

test('M7 round-59 group ids survive changed children and reuse freed numbers', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round59Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const leaf = (colId: string): Def => ({ colId });
      const group = (headerName: string, children: Def[]): Def => ({ headerName, children });
      const reset = async (defs: Def[]) => {
        api.setGridOption('columnDefs', []);
        await wait(50);
        api.setGridOption('columnDefs', defs);
        await wait(100);
      };
      const update = async (defs: Def[]) => {
        api.setGridOption('columnDefs', defs);
        await wait(100);
      };
      const ids = () => Object.fromEntries(api.getColumnDefs().map(node => [
        node.headerName, node.groupId,
      ]));

      await reset([
        group('G1', [leaf('a')]), group('G2', [leaf('b')]), group('G3', [leaf('c')]),
      ]);
      await update([group('G2', [leaf('b')]), group('G3', [leaf('c')])]);
      await update([
        group('G2', [leaf('b')]), group('G3', [leaf('c')]), group('G4', [leaf('d')]),
      ]);
      const reused = ids();

      await reset([group('G1', [leaf('a'), leaf('b'), leaf('c')])]);
      await update([
        group('X', [leaf('a')]), group('Y', [leaf('b')]), group('Z', [leaf('c')]),
      ]);
      const split = ids();
      return { reused, split };
    });

    expect(result.reused, side).toEqual({ G2: '1', G3: '2', G4: '0' });
    expect(result.split, side).toEqual({ X: '1', Y: '2', Z: '0' });
  }
});
