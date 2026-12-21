import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  children?: Def[];
  [key: string]: unknown;
}

interface State {
  colId: string;
  width: number;
}

interface Round62Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
    getColumnDef(key: unknown): Def | null;
    getColumnState(): State[];
    applyColumnState(params: Record<string, unknown>): boolean;
  };
}

const sides: Side[] = ['reference', 'opengrid'];

test('M7 round-62 reserves depth-aware hidden ids for explicit and nested trees', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round62Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      const leaf = (colId: string) => ({ colId, width: 100 });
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
      const ids = () => {
        const result: Record<string, string> = {};
        const visit = (defs: Def[]) => {
          for (const node of defs) {
            if (!node.children) continue;
            result[node.headerName ?? ''] = node.groupId ?? '';
            visit(node.children);
          }
        };
        visit(api.getColumnDefs());
        return result;
      };
      const explicit = (auto: boolean) => auto
        ? [group('ExpG', [leaf('a')], 'exp1'), group('AutoNew', [leaf('b')]), leaf('e'), leaf('f')]
        : [group('ExpG', [leaf('a'), leaf('b')], 'exp1'), leaf('e'), leaf('f')];

      await reset(explicit(false));
      await update(explicit(true));
      const twoRoots = ids();
      await reset([group('ExpG', [leaf('a'), leaf('b')], 'exp1'), leaf('e')]);
      await update([group('ExpG', [leaf('a')], 'exp1'), group('AutoNew', [leaf('b')])]);
      const removeRoot = ids();
      await reset([group('ExpG', [leaf('a'), leaf('b')], 'exp1'), leaf('e')]);
      await update([
        group('ExpG', [leaf('a')], 'exp1'), group('AutoNew', [leaf('b')]), group('NewE', [leaf('e')]),
      ]);
      const groupRoot = ids();

      await reset([group('Outer', [
        group('Inner', [leaf('a'), leaf('b')]), leaf('e'),
      ])]);
      await update([group('Outer', [
        group('Inner', [leaf('a')]), group('InnerNew', [leaf('b'), leaf('e')]),
      ])]);
      const nestedGrouped = ids();
      await update([group('Outer', [
        group('Inner', [leaf('a')]), group('InnerNew', [leaf('b'), leaf('e')]),
        group('InnerNew2', [leaf('c')]),
      ])]);
      const nestedReleased = ids();

      await reset([
        group('Outer', [group('Inner', [leaf('a'), leaf('b')])]), leaf('e'),
      ]);
      await update([
        group('Outer', [group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')])]), leaf('e'),
      ]);
      const rootDepthTwo = ids();
      return { twoRoots, removeRoot, groupRoot, nestedGrouped, nestedReleased, rootDepthTwo };
    });

    expect(result, side).toEqual({
      twoRoots: { ExpG: 'exp1', AutoNew: '2' },
      removeRoot: { ExpG: 'exp1', AutoNew: '0' },
      groupRoot: { ExpG: 'exp1', AutoNew: '1', NewE: '2' },
      nestedGrouped: { Outer: '0', Inner: '1', InnerNew: '3' },
      nestedReleased: { Outer: '0', Inner: '1', InnerNew: '3', InnerNew2: '2' },
      rootDepthTwo: { Outer: '0', Inner: '1', InnerNew: '4' },
    });
  }
});

test('M7 round-62 deep merges leaf objects and preserves seed mutation undefined keys', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round62Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      api.setGridOption('columnDefs', []);
      api.setGridOption('defaultColDef', {
        cellStyle: { color: 'red' },
        customObj: { nested: { x: 1, z: 3 }, keep: 'yes' },
      });
      api.setGridOption('defaultColGroupDef', { groupObj: { a: 1 } });
      api.setGridOption('columnDefs', [{
        headerName: 'G',
        groupObj: { b: 2 },
        children: [{
          colId: 'a',
          cellStyle: { fontWeight: 'bold' },
          customObj: { nested: { y: 2, z: undefined }, top: undefined },
        }],
      }]);
      await wait();
      const pick = (value: unknown, keys: string[]) => {
        const object = (value ?? {}) as Record<string, unknown>;
        return Object.fromEntries(keys.map(key => [key, !Object.hasOwn(object, key)
          ? '__ABSENT__' : object[key] === undefined ? '__UNDEF__' : object[key]]));
      };
      const projectedGroup = api.getColumnDefs()[0]!;
      const projectedLeaf = projectedGroup.children![0]!;
      const seed = api.getColumnDef('a')!;
      const readLeaf = (leaf: Def) => ({
        style: pick(leaf.cellStyle, ['color', 'fontWeight']),
        nested: pick((leaf.customObj as Record<string, unknown>).nested, ['x', 'y', 'z']),
        top: pick(leaf.customObj, ['keep', 'top']),
      });
      const projected = {
        groupObj: pick(projectedGroup.groupObj, ['a', 'b']),
        ...readLeaf(projectedLeaf),
      };
      const single = readLeaf(seed);
      seed.addedUndef = undefined;
      const reread = api.getColumnDefs()[0]!.children![0]!;
      return {
        projected,
        single,
        seedMutation: {
          projectedHasAdded: Object.hasOwn(reread, 'addedUndef'),
          projectedAdded: reread.addedUndef,
        },
      };
    });

    const leaf = {
      style: { color: 'red', fontWeight: 'bold' },
      nested: { x: 1, y: 2, z: 3 },
      top: { keep: 'yes', top: '__ABSENT__' },
    };
    expect(result, side).toEqual({
      projected: { groupObj: { a: '__ABSENT__', b: 2 }, ...leaf },
      single: leaf,
      seedMutation: { projectedHasAdded: true, projectedAdded: undefined },
    });
  }
});

test('M7 round-62 explicit null widths shadow defaultState without writing', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round62Window).__api;
      const wait = () => new Promise(resolve => setTimeout(resolve, 60));
      const reset = async () => {
        api.setGridOption('columnDefs', []);
        await wait();
        api.setGridOption('columnDefs', [
          { colId: 'a', width: 120, minWidth: 80, maxWidth: 200 },
          { colId: 'b', width: 130, minWidth: 80, maxWidth: 200 },
        ]);
        await wait();
      };
      const widths = () => api.getColumnState().map(entry => [entry.colId, entry.width]);

      await reset();
      api.applyColumnState({
        state: [{ colId: 'a', width: null }], defaultState: { width: 160 },
      });
      await wait();
      const nullOnly = widths();
      await reset();
      api.applyColumnState({
        state: [{ colId: 'a', width: undefined }], defaultState: { width: 160 },
      });
      await wait();
      const undefinedFallback = widths();
      await reset();
      api.applyColumnState({
        state: [{ colId: 'a', width: 170 }, { colId: 'a', width: null }],
        defaultState: { width: 160 },
      });
      await wait();
      const validThenNull = widths();
      return { nullOnly, undefinedFallback, validThenNull };
    });

    expect(result, side).toEqual({
      nullOnly: [['a', 120], ['b', 160]],
      undefinedFallback: [['a', 160], ['b', 160]],
      validThenNull: [['a', 170], ['b', 160]],
    });
  }
});
