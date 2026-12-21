import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: unknown;
  groupId?: string;
  colId?: string;
  children?: Def[];
  [key: string]: unknown;
}

interface State {
  colId: string;
  width: number;
}

interface Round61Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
    getColumnDef(key: unknown): Def | null;
    getColumnState(): State[];
    applyColumnState(params: Record<string, unknown>): boolean;
    showColumnChooser(): void;
    hideColumnChooser(): void;
    addEventListener(type: string, listener: (event: unknown) => void): void;
  };
}

const sides: Side[] = ['reference', 'opengrid'];

test('M7 round-61 reconciles explicit, displaced and root-leaf group ids', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round61Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 50));
      const leaf = (colId: string) => ({ colId });
      const group = (headerName: string, children: unknown[], groupId?: string) => ({
        headerName, children, ...(groupId === undefined ? {} : { groupId }),
      });
      const update = async (defs: unknown[]) => {
        api.setGridOption('columnDefs', defs);
        await wait();
      };
      const reset = async (defs: unknown[]) => {
        await update([]);
        await update(defs);
      };
      const ids = () => Object.fromEntries(api.getColumnDefs()
        .filter(node => Array.isArray(node.children))
        .map(node => [node.headerName, node.groupId]));

      await reset([group('G1', [leaf('a'), leaf('b')])]);
      await update([
        group('RenamedG1', [leaf('a'), leaf('c')]),
        group('ExplicitZero', [leaf('x')], '0'),
      ]);
      const explicitCollision = ids();

      await reset([
        group('G0', [leaf('x')]), group('G1', [leaf('y')]),
        group('G2', [leaf('a'), leaf('b'), leaf('c')]),
        group('G3', [leaf('d'), leaf('e')]),
      ]);
      await update([
        group('G0', [leaf('x')]),
        group('S1', [leaf('a'), leaf('d')]),
        group('S2', [leaf('b'), leaf('c')]),
      ]);
      const displaced = ids();

      const rootInitial = [
        group('G1', [leaf('a'), leaf('b')]),
        group('G2', [leaf('c'), leaf('d')]), leaf('e'),
      ];
      const rootSplit = [
        group('G1', [leaf('a')]), group('NewB', [leaf('b')]),
        group('G2', [leaf('c'), leaf('d')]), leaf('e'),
      ];
      await reset(rootInitial);
      api.getColumnDefs();
      await update(rootSplit);
      const rootLeaf = ids();

      await reset([group('G1', [leaf('a'), leaf('b')]), leaf('e')]);
      await update([
        group('G1', [leaf('a')]), group('NewB', [leaf('b')]), group('NewE', [leaf('e')]),
      ]);
      const hiddenRelease = ids();
      await update([
        group('G1', [leaf('a')]), group('NewB', [leaf('b')]), group('NewE', [leaf('e')]),
        group('NewF', [leaf('f')]),
      ]);
      const hiddenReleasedLater = ids();

      await reset(rootInitial);
      await update(rootSplit.filter(node => !('colId' in node)));
      const rootRemoved = ids();
      return {
        explicitCollision, displaced, rootLeaf, hiddenRelease, hiddenReleasedLater, rootRemoved,
      };
    });

    expect(result, side).toEqual({
      explicitCollision: { RenamedG1: '1', ExplicitZero: '0' },
      displaced: { G0: '0', S1: '3', S2: '2' },
      rootLeaf: { G1: '0', NewB: '3', G2: '1' },
      hiddenRelease: { G1: '0', NewB: '2', NewE: '3' },
      hiddenReleasedLater: { G1: '0', NewB: '2', NewE: '3', NewF: '1' },
      rootRemoved: { G1: '0', NewB: '2', G2: '1' },
    });
  }
});

test('M7 round-61 handles explicit undefined leaf and group properties differently', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round61Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('defaultColDef', { minWidth: undefined });
      api.setGridOption('defaultColGroupDef', { headerName: 'DefGrp', marryChildren: true });
      api.setGridOption('columnDefs', [{
        headerName: undefined,
        marryChildren: undefined,
        customGroupUndef: undefined,
        children: [{ colId: 'a', headerName: undefined, customUndef: undefined }],
      }]);
      await wait();
      const single = api.getColumnDef('a')!;
      const projectedGroup = api.getColumnDefs()[0]!;
      const projectedLeaf = projectedGroup.children![0]!;
      const read = (def: Def) => ({
        header: def.headerName === undefined ? '__UNDEFINED__' : def.headerName,
        hasHeader: Object.hasOwn(def, 'headerName'),
        hasCustom: Object.hasOwn(def, 'customUndef'),
        hasMinWidth: Object.hasOwn(def, 'minWidth'),
        hasMarry: Object.hasOwn(def, 'marryChildren'),
        marry: def.marryChildren === undefined ? '__UNDEFINED__' : def.marryChildren,
        hasGroupCustom: Object.hasOwn(def, 'customGroupUndef'),
      });
      const seeds = { single: read(single), leaf: read(projectedLeaf), group: read(projectedGroup) };
      api.setGridOption('columnDefs', [{
        headerName: undefined,
        marryChildren: undefined,
        customGroupUndef: undefined,
        children: [{ colId: 'a', headerName: 'A' }],
      }]);
      await wait();
      api.showColumnChooser();
      await new Promise(resolve => setTimeout(resolve, 100));
      const chooserItems = [...document.querySelectorAll('[role="treeitem"]')]
        .map(element => (element.textContent ?? '').trim().replace(/^[▾▸]\s*/, ''));
      api.hideColumnChooser();
      return { seeds, chooserItems };
    });

    expect(result.seeds, side).toEqual({
      single: {
        header: '__UNDEFINED__', hasHeader: false, hasCustom: false, hasMinWidth: false,
        hasMarry: false, marry: '__UNDEFINED__', hasGroupCustom: false,
      },
      leaf: {
        header: '__UNDEFINED__', hasHeader: false, hasCustom: false, hasMinWidth: false,
        hasMarry: false, marry: '__UNDEFINED__', hasGroupCustom: false,
      },
      group: {
        header: '__UNDEFINED__', hasHeader: true, hasCustom: false, hasMinWidth: false,
        hasMarry: true, marry: '__UNDEFINED__', hasGroupCustom: true,
      },
    });
    expect(result.chooserItems, side).toEqual(['', 'A']);
  }
});

test('M7 round-61 lets valid duplicate apply-state widths replace invalid entries', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round61Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      const events: string[][] = [];
      api.addEventListener('columnResized', (value) => {
        const event = value as { columns?: Array<{ getColId(): string }> };
        events.push(event.columns?.map(column => column.getColId()) ?? []);
      });
      api.setGridOption('columnDefs', [
        { colId: 'a', width: 120, minWidth: 80, maxWidth: 200 },
        { colId: 'b', width: 130, minWidth: 80, maxWidth: 200 },
      ]);
      await wait();
      const widths = () => api.getColumnState().map(entry => [entry.colId, entry.width]);
      api.applyColumnState({ state: [{ colId: 'a', width: 50 }, { colId: 'a', width: 170 }] });
      await wait();
      const belowMin = { widths: widths(), events: events.splice(0) };
      api.applyColumnState({ state: [{ colId: 'a', width: 120 }] });
      await wait();
      events.splice(0);
      api.applyColumnState({ state: [{ colId: 'a', width: 'abc' }, { colId: 'a', width: 170 }] });
      await wait();
      const nanThenValid = { widths: widths(), events: events.splice(0) };
      return { belowMin, nanThenValid };
    });

    for (const entry of [result.belowMin, result.nanThenValid]) {
      expect(entry.widths, side).toEqual([['a', 170], ['b', 130]]);
      expect(entry.events, side).toEqual([['a']]);
    }
  }
});
