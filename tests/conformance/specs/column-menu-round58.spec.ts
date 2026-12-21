import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  colId?: string;
  groupId?: string;
  field?: string;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  hide?: boolean;
  pinned?: unknown;
  sort?: unknown;
  sortIndex?: number | null;
  marryChildren?: boolean;
  children?: Def[];
}

interface Column {
  getColId?(): string;
  getColDef?(): Def;
}

interface Round58Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumn(key: unknown): Column | null;
    getColumnDef(key: unknown): Def | null;
    getColumnDefs(): Def[];
    moveColumns(keys: unknown[], toIndex: number): void;
    applyColumnState(params: Record<string, unknown>): boolean;
    showColumnMenu(key: unknown): void;
    hidePopupMenu(): void;
    setColumnWidths(entries: unknown[]): void;
    autoSizeColumns(keys: unknown[]): void;
  };
}

const sides: Side[] = ['reference', 'opengrid'];

test('M7 round-58 getColumnDefs isolates copies and materializes live state', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round58Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const rawLeaf: Def = { colId: 'a', headerName: 'A', width: 50, minWidth: 90 };
      const rawGroup: Def = {
        headerName: 'G',
        children: [
          rawLeaf,
          { colId: 'b', headerName: 'B', width: 300, maxWidth: 120, hide: true },
        ],
      };
      api.setGridOption('columnDefs', [rawGroup]);
      await wait(100);

      const read = () => {
        const leaves: Def[] = [];
        const walk = (nodes: Def[]) => nodes.forEach((def) => {
          if (Array.isArray(def.children)) walk(def.children);
          else leaves.push(def);
        });
        walk(api.getColumnDefs());
        return leaves.map(def => ({
          colId: def.colId,
          width: def.width,
          pinned: def.pinned,
          hide: Object.prototype.hasOwnProperty.call(def, 'hide')
            ? def.hide === undefined ? '__undefined__' : def.hide
            : 'missing',
          sort: def.sort,
          sortIndex: def.sortIndex,
        }));
      };

      const initial = read();
      const first = api.getColumnDefs();
      const second = api.getColumnDefs();
      const firstGroup = first[0]!;
      const firstLeaf = firstGroup.children![0]!;
      const single = api.getColumnDef('a');
      const columnDef = api.getColumn('a')?.getColDef?.();
      const identity = {
        freshArray: first !== second,
        freshGroup: firstGroup !== second[0],
        freshLeaf: firstLeaf !== second[0]!.children![0],
        singleNotRaw: single !== rawLeaf,
        singleEqualsColumnDef: single === columnDef,
        projectedNotSingle: firstLeaf !== single,
      };
      firstGroup.headerName = 'Mutated group';
      firstLeaf.headerName = 'Mutated leaf';
      const third = api.getColumnDefs();
      const mutation = {
        rawGroup: rawGroup.headerName,
        rawLeaf: rawLeaf.headerName,
        nextGroup: third[0]!.headerName,
        nextLeaf: third[0]!.children![0]!.headerName,
        single: api.getColumnDef('a')?.headerName,
      };

      api.applyColumnState({
        state: [
          { colId: 'a', width: 150, hide: true, pinned: 'left', sort: 'asc' },
          { colId: 'b', sort: 'desc' },
        ],
      });
      const afterState = read();
      return { initial, identity, mutation, afterState };
    });

    expect(result.initial, side).toEqual([
      { colId: 'a', width: 90, pinned: null, hide: '__undefined__', sort: null, sortIndex: null },
      { colId: 'b', width: 120, pinned: null, hide: true, sort: null, sortIndex: null },
    ]);
    expect(result.identity, side).toEqual({
      freshArray: true,
      freshGroup: true,
      freshLeaf: true,
      singleNotRaw: true,
      singleEqualsColumnDef: true,
      projectedNotSingle: true,
    });
    expect(result.mutation, side).toEqual({
      rawGroup: 'G', rawLeaf: 'A', nextGroup: 'G', nextLeaf: 'A', single: 'A',
    });
    expect(result.afterState, side).toEqual([
      {
        colId: 'a', width: 150, pinned: 'left', hide: true, sortIndex: 0,
        sort: { direction: 'asc', type: 'default' },
      },
      {
        colId: 'b', width: 120, pinned: null, hide: true, sortIndex: 1,
        sort: { direction: 'desc', type: 'default' },
      },
    ]);
  }
});

test('M7 round-58 group ids survive prepend and rename and default group defs merge', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round58Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const defs: Def[] = [{
        headerName: 'Outer',
        children: [
          { children: [{ colId: 'a' }, { colId: 'b' }] },
          { headerName: 'Inner2', groupId: 'explicitInner', children: [{ colId: 'c' }] },
        ],
      }, {
        headerName: 'Sibling', children: [{ colId: 'd' }],
      }];
      api.setGridOption('defaultColGroupDef', { headerName: 'DefaultGroup', marryChildren: true });
      api.setGridOption('columnDefs', defs);
      await wait(100);

      const readGroups = () => {
        const groups: Record<string, unknown> = {};
        const walk = (nodes: Def[]) => nodes.forEach((group) => {
          if (!Array.isArray(group.children)) return;
          const leaves: string[] = [];
          const collect = (items: Def[]) => items.forEach((node) => {
            if (Array.isArray(node.children)) collect(node.children);
            else if (node.colId) leaves.push(node.colId);
          });
          collect(group.children);
          groups[leaves.sort().join('+')] = {
            groupId: group.groupId,
            headerName: group.headerName,
            marryChildren: group.marryChildren,
          };
          walk(group.children);
        });
        walk(api.getColumnDefs());
        return groups;
      };

      const initial = readGroups();
      const renamed = defs.map(group => ({
        ...group,
        headerName: `${group.headerName}Renamed`,
        children: group.children?.map(child => ({ ...child, headerName: `${child.headerName ?? ''}R` })),
      }));
      api.setGridOption('columnDefs', [
        { headerName: 'New', children: [{ colId: 'w' }] },
        ...renamed,
      ]);
      await wait(100);
      const afterPrepend = readGroups();

      await wait(20);
      api.setGridOption('columnDefs', []);
      await wait(40);
      const rootDefs: Def[] = [
        { headerName: 'Explicit0', groupId: '0', children: [{ colId: 'x' }] },
        { headerName: 'AutoA', children: [{ colId: 'y' }] },
        { headerName: 'AutoB', children: [{ colId: 'z' }] },
      ];
      api.setGridOption('columnDefs', rootDefs);
      await wait(100);
      api.setGridOption('columnDefs', [
        { headerName: 'NewRoot', children: [{ colId: 'w' }] },
        ...rootDefs.map(group => ({ ...group, headerName: `${group.headerName}R` })),
      ]);
      await wait(100);
      const rootPrepend = readGroups();

      api.setGridOption('columnDefs', []);
      await wait(40);
      api.setGridOption('defaultColGroupDef', undefined);
      api.setGridOption('columnDefs', [
        { headerName: 'Dup1', groupId: 'dupG', children: [{ colId: 'a' }] },
        { headerName: 'Dup2', groupId: 'dupG', children: [{ colId: 'b' }] },
        { headerName: 'Collision', groupId: '0_0', children: [{ colId: 'c' }] },
        { headerName: 'Unkeyed', children: [{ colId: 'd' }] },
      ]);
      await wait(100);
      const duplicates = api.getColumnDefs().map(group => [group.headerName, group.groupId]);
      return { initial, afterPrepend, rootPrepend, duplicates };
    });

    expect(result.initial, side).toEqual({
      'a+b+c': { groupId: '0', headerName: 'Outer', marryChildren: true },
      'a+b': { groupId: '1', headerName: 'DefaultGroup', marryChildren: true },
      c: { groupId: 'explicitInner', headerName: 'Inner2', marryChildren: true },
      d: { groupId: '2', headerName: 'Sibling', marryChildren: true },
    });
    expect(result.afterPrepend, side).toMatchObject({
      'a+b+c': { groupId: '0' },
      'a+b': { groupId: '1' },
      c: { groupId: 'explicitInner' },
      d: { groupId: '2' },
    });
    expect(result.rootPrepend, side).toEqual({
      w: { groupId: '3', headerName: 'NewRoot', marryChildren: true },
      x: { groupId: '0', headerName: 'Explicit0R', marryChildren: true },
      y: { groupId: '1', headerName: 'AutoAR', marryChildren: true },
      z: { groupId: '2', headerName: 'AutoBR', marryChildren: true },
    });
    expect(result.duplicates, side).toEqual([
      ['Dup1', 'dupG'], ['Dup2', 'dupG_1'], ['Collision', '0_0'], ['Unkeyed', '0'],
    ]);
  }
});

test('M7 round-58 remaining unknown keys warm the field cache without relaxing applyState', async ({ page }) => {
  for (const side of sides) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round58Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const reset = async (defs: unknown[]) => {
        api.hidePopupMenu();
        api.setGridOption('columnDefs', []);
        await wait(30);
        api.setGridOption('columnDefs', defs);
        await wait(90);
      };
      const firstId = (field: string) => api.getColumn(field)?.getColId?.() ?? null;
      const oldDefs = [{ colId: 'oldCol', field: 'old' }];
      const newDefs = [
        { colId: 'a', field: 'oldCol' },
        { colId: 'b', field: 'oldCol' },
        { colId: 'c', field: 'name' },
        { colId: 'd', field: 'name' },
      ];
      const staleWarming = async (kind: string) => {
        await reset(oldDefs);
        const stale = api.getColumn('oldCol');
        await reset(newDefs);
        if (kind === 'menu') api.showColumnMenu(stale);
        if (kind === 'width') api.setColumnWidths([{ key: stale, newWidth: 150 }]);
        if (kind === 'autoSize') api.autoSizeColumns(['']);
        api.moveColumns(['b', 'd'], 0);
        return { oldCol: firstId('oldCol'), name: firstId('name') };
      };

      const menu = await staleWarming('menu');
      const width = await staleWarming('width');
      const autoSize = await staleWarming('autoSize');

      const defs = [
        { colId: 'alpha', field: 'name' },
        { colId: 'beta', field: 'name' },
        { colId: 'gamma', field: 'city' },
      ];
      await reset(defs);
      api.getColumn('name');
      api.moveColumns(['beta'], 0);
      api.applyColumnState({ state: [{ colId: 'nope', width: 120 }] });
      api.moveColumns(['alpha'], 0);
      const seqA = firstId('name');

      await reset(defs);
      api.applyColumnState({ state: [{ colId: 'nope' }] });
      api.moveColumns(['beta'], 0);
      const seqB = firstId('name');

      await reset(defs);
      api.applyColumnState({
        state: [{ colId: 'gamma', width: 155 }, { colId: 'nope' }],
      });
      api.moveColumns(['beta'], 0);
      const seqD = firstId('name');

      await reset(defs);
      const okE = api.applyColumnState({ state: [{ colId: 'name', width: 155 }] });
      api.moveColumns(['beta'], 0);
      const seqE = firstId('name');
      return { menu, width, autoSize, seqA, seqB, seqD, seqE, okE };
    });

    expect(result, side).toEqual({
      menu: { oldCol: 'a', name: 'c' },
      width: { oldCol: 'a', name: 'c' },
      autoSize: { oldCol: 'a', name: 'c' },
      seqA: 'beta',
      seqB: 'alpha',
      seqD: 'alpha',
      seqE: 'alpha',
      okE: false,
    });
  }
});
