import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface NestedValue {
  nested: { value: string };
}

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  headerClass?: string[];
  columnChooserParams?: NestedValue;
  headerGroupComponentParams?: NestedValue;
  children?: Def[];
}

interface State {
  colId: string;
  width: number;
}

interface Round60Window extends Window {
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

test('M7 round-60 group ids use overlap and incoming definition competition', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round60Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      const leaf = (colId: string) => ({ colId });
      const group = (headerName: string, children: unknown[]) => ({ headerName, children });
      const reset = async (defs: unknown[]) => {
        api.setGridOption('columnDefs', []);
        await wait();
        api.setGridOption('columnDefs', defs);
        await wait();
      };
      const update = async (defs: unknown[]) => {
        api.setGridOption('columnDefs', defs);
        await wait();
      };
      const ids = () => Object.fromEntries(api.getColumnDefs().map(node => [
        node.headerName, node.groupId,
      ]));
      const oldPair = [
        group('G1', [leaf('a'), leaf('b')]),
        group('G2', [leaf('c'), leaf('d')]),
      ];

      await reset(oldPair);
      await update([group('M', [leaf('a'), leaf('c'), leaf('d')])]);
      const merge = ids();
      await reset(oldPair);
      await update([group('M', [leaf('c'), leaf('a')])]);
      const tie = ids();

      const oldSplit = [group('G1', [leaf('a'), leaf('b'), leaf('c')])];
      await reset(oldSplit);
      await update([group('Big', [leaf('a'), leaf('b')]), group('Small', [leaf('c')])]);
      const bigFirst = ids();
      await reset(oldSplit);
      await update([group('Small', [leaf('c')]), group('Big', [leaf('a'), leaf('b')])]);
      const smallFirst = ids();
      return { merge, tie, bigFirst, smallFirst };
    });

    expect(result, side).toEqual({
      merge: { M: '1' },
      tie: { M: '1' },
      bigFirst: { Big: '1', Small: '0' },
      smallFirst: { Small: '1', Big: '0' },
    });
  }
});

test('M7 round-60 direct and apply-state widths coerce values distinctly', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round60Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 50));
      const events: string[][] = [];
      api.addEventListener('columnResized', (value) => {
        const event = value as { columns?: Array<{ getColId(): string }> };
        events.push(event.columns?.map(column => column.getColId()) ?? []);
      });
      const widths = () => api.getColumnState().map(entry => [entry.colId, entry.width]);

      api.setGridOption('columnDefs', [
        { colId: 'a', width: 120, minWidth: 80, maxWidth: 200 },
        { colId: 'b', width: 130, minWidth: 80, maxWidth: 200 },
      ]);
      await wait();
      api.setColumnWidths([{ key: 'a', newWidth: 160 }, { key: 'b', newWidth: null }]);
      await wait();
      const nullRejected = widths();
      api.setColumnWidths([{ key: 'a', width: 180 }]);
      await wait();
      const aliasRejected = widths();
      const rejectionEvents = events.splice(0);

      api.setGridOption('columnDefs', [
        { colId: 'a', width: 120, minWidth: 80, maxWidth: 200 },
        { colId: 'b', width: 130, minWidth: 0, maxWidth: 200 },
      ]);
      await wait();
      api.setColumnWidths([{ key: 'a', newWidth: 160 }, { key: 'b', newWidth: null }]);
      await wait();
      const nullZeroMin = widths();
      api.setColumnWidths([{ key: 'b', newWidth: true }]);
      await wait();
      const boolTrue = widths();
      api.applyColumnState({ state: [
        { colId: 'a', width: 170 }, { colId: 'b', width: '180' },
      ] });
      await wait();
      const numericString = widths();
      api.applyColumnState({ state: [{ colId: 'b', width: false }] });
      await wait();
      const boolFalse = widths();
      return {
        nullRejected, aliasRejected, rejectionEvents,
        nullZeroMin, boolTrue, numericString, boolFalse,
        laterEvents: events,
      };
    });

    expect(result.nullRejected, side).toEqual([['a', 120], ['b', 130]]);
    expect(result.aliasRejected, side).toEqual([['a', 120], ['b', 130]]);
    expect(result.rejectionEvents, side).toEqual([['a', 'b'], ['a']]);
    expect(result.nullZeroMin, side).toEqual([['a', 160], ['b', 0]]);
    expect(result.boolTrue, side).toEqual([['a', 160], ['b', 1]]);
    expect(result.numericString, side).toEqual([['a', 170], ['b', 180]]);
    expect(result.boolFalse, side).toEqual([['a', 170], ['b', 0]]);
    expect(result.laterEvents, side).toEqual([
      ['a', 'b'], ['b'], ['a', 'b'], ['b'],
    ]);
  }
});

test('M7 round-60 nested definition copies preserve leaf/group boundaries', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round60Window).__api;
      const headerClass = ['h1'];
      const leafChooser = { nested: { value: 'leaf-init' } };
      const groupParams = { nested: { value: 'group-init' } };
      const rawLeaf = { colId: 'a', headerClass, columnChooserParams: leafChooser };
      const rawGroup = { headerName: 'G', headerGroupComponentParams: groupParams, children: [rawLeaf] };
      api.setGridOption('columnDefs', [rawGroup]);
      await new Promise(resolve => setTimeout(resolve, 60));
      leafChooser.nested.value = 'leaf-raw';
      groupParams.nested.value = 'group-raw';

      const first = api.getColumnDefs()[0]!;
      const firstLeaf = first.children![0]!;
      const second = api.getColumnDefs()[0]!;
      const single = api.getColumnDef('a')!;
      const initialSingle = single.columnChooserParams!.nested.value;
      const identities = {
        groupParams: first.headerGroupComponentParams === second.headerGroupComponentParams,
        leafChooser: firstLeaf.columnChooserParams === second.children![0]!.columnChooserParams,
        rawLeafArray: firstLeaf.headerClass === headerClass,
        seedArray: single.headerClass === headerClass,
      };
      first.headerGroupComponentParams!.nested.value = 'group-projection';
      firstLeaf.columnChooserParams!.nested.value = 'leaf-projection';
      const reread = api.getColumnDefs()[0]!;
      const afterProjection = {
        group: reread.headerGroupComponentParams!.nested.value,
        leaf: reread.children![0]!.columnChooserParams!.nested.value,
      };
      single.columnChooserParams!.nested.value = 'leaf-seed';
      const afterSeed = api.getColumnDefs()[0]!.children![0]!.columnChooserParams!.nested.value;
      return {
        identities, afterProjection, afterSeed,
        initialSingle,
      };
    });

    expect(result, side).toEqual({
      identities: {
        groupParams: false, leafChooser: false, rawLeafArray: true, seedArray: true,
      },
      afterProjection: { group: 'group-raw', leaf: 'leaf-init' },
      afterSeed: 'leaf-seed',
      initialSingle: 'leaf-init',
    });
  }
});
