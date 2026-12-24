import { expect, test } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';
import { leaf, type Column, type MenuEvent, type Round153Window } from './round153-driver';

const v1 = { id: 'b', headerName: 'Bravo V1', width: 220, pinned: 'left', visible: true, displayName: 'Bravo V1' };

test.describe('M7 round-153 detached column lifetimes', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`old and new refs keep their own definitions (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [
        leaf('a', { headerName: 'Alpha', width: 130 }),
        leaf('b', { headerName: 'Bravo V1', width: 220, pinned: 'left' }),
        leaf('c', { headerName: 'Charlie', width: 140 }),
      ], [{ id: 'r0' }]);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as Round153Window).__api;
        const read = (column: Column) => ({ id: column.getColId(),
          headerName: column.getColDef()?.headerName ?? null, width: column.getActualWidth(),
          pinned: column.getPinned(), visible: column.isVisible(),
          displayName: api.getDisplayNameForColumn(column, null) });
        const oldRef = api.getColumn('b');
        if (!oldRef) throw new Error('Missing initial b');
        api.updateGridOptions({ columnDefs: [
          { colId: 'a', field: 'a', headerName: 'Alpha', width: 130, sortable: true },
          { colId: 'c', field: 'c', headerName: 'Charlie', width: 140, sortable: true },
        ] });
        await new Promise(resolve => setTimeout(resolve, 80));
        const whileRemoved = { old: read(oldRef), active: api.getColumn('b') };
        api.updateGridOptions({ columnDefs: [
          { colId: 'a', field: 'a', headerName: 'Alpha', width: 130, sortable: true },
          { colId: 'b', field: 'b', headerName: 'Bravo V2', width: 150, pinned: 'right', hide: true, sortable: true },
          { colId: 'c', field: 'c', headerName: 'Charlie', width: 140, sortable: true },
        ] });
        await new Promise(resolve => setTimeout(resolve, 120));
        const newRef = api.getColumn('b');
        if (!newRef) throw new Error('Missing reinserted b');
        const afterReinsert = { old: read(oldRef), current: read(newRef), sameObject: oldRef === newRef };
        api.setColumnWidths([{ key: 'b', newWidth: 195 }]);
        api.setColumnsVisible(['b'], true);
        return { whileRemoved, afterReinsert, oldAfterMutation: read(oldRef), newAfterMutation: read(newRef) };
      });
      expect(result.whileRemoved).toEqual({ old: v1, active: null });
      expect(result.afterReinsert).toEqual({ sameObject: false, old: v1,
        current: { id: 'b', headerName: 'Bravo V2', width: 150, pinned: 'right', visible: false, displayName: 'Bravo V2' } });
      expect(result.oldAfterMutation).toEqual(v1);
      expect(result.newAfterMutation).toEqual({ id: 'b', headerName: 'Bravo V2', width: 195,
        pinned: 'right', visible: true, displayName: 'Bravo V2' });
    });

    test(`repeated remove/add cycles do not overwrite earlier snapshots (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [
        leaf('a', { headerName: 'Alpha', width: 110 }),
        leaf('b', { headerName: 'B-v1', width: 180, pinned: 'left' }),
      ], [{ id: 'r0' }]);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as Round153Window).__api;
        const read = (column: Column) => ({ headerName: column.getColDef()?.headerName ?? null,
          width: column.getActualWidth(), pinned: column.getPinned(), visible: column.isVisible(),
          displayName: api.getDisplayNameForColumn(column, null) });
        const a = { colId: 'a', field: 'a', headerName: 'Alpha', width: 110, sortable: true };
        const oldRef = api.getColumn('b');
        if (!oldRef) throw new Error('Missing initial b');
        api.updateGridOptions({ columnDefs: [a] });
        await new Promise(resolve => setTimeout(resolve, 80));
        api.updateGridOptions({ columnDefs: [a,
          { colId: 'b', field: 'b', headerName: 'B-v2', width: 240, pinned: 'right', hide: true, sortable: true }] });
        await new Promise(resolve => setTimeout(resolve, 80));
        const secondRef = api.getColumn('b');
        if (!secondRef) throw new Error('Missing second b');
        api.updateGridOptions({ columnDefs: [a] });
        await new Promise(resolve => setTimeout(resolve, 80));
        const afterSecondRemove = { first: read(oldRef), second: read(secondRef) };
        api.updateGridOptions({ columnDefs: [a,
          { colId: 'b', field: 'b', headerName: 'B-v3', width: 130, sortable: true }] });
        await new Promise(resolve => setTimeout(resolve, 80));
        const thirdRef = api.getColumn('b');
        if (!thirdRef) throw new Error('Missing third b');
        return { afterSecondRemove, afterThirdAdd: { first: read(oldRef), second: read(secondRef), third: read(thirdRef) } };
      });
      expect(result.afterSecondRemove).toEqual({
        first: { headerName: 'B-v1', width: 180, pinned: 'left', visible: true, displayName: 'B-v1' },
        second: { headerName: 'B-v2', width: 240, pinned: 'right', visible: false, displayName: 'B-v2' },
      });
      expect(result.afterThirdAdd).toEqual({
        first: { headerName: 'B-v1', width: 180, pinned: 'left', visible: true, displayName: 'B-v1' },
        second: { headerName: 'B-v2', width: 240, pinned: 'right', visible: false, displayName: 'B-v2' },
        third: { headerName: 'B-v3', width: 130, pinned: null, visible: true, displayName: 'B-v3' },
      });
    });

    test(`menu close event keeps removed launcher (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [
        leaf('a', { headerName: 'Alpha', width: 120 }),
        leaf('b', { headerName: 'Bravo V1', width: 220, pinned: 'left' }),
      ], [{ id: 'r0' }]);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as Round153Window).__api;
        const closed: Column[] = [];
        api.addEventListener('columnMenuVisibleChanged', event => {
          if (event.visible === false && event.column) closed.push(event.column);
        });
        api.showColumnMenu('b');
        await new Promise(resolve => setTimeout(resolve, 120));
        closed.length = 0;
        api.updateGridOptions({ columnDefs: [
          { colId: 'a', field: 'a', headerName: 'Alpha', width: 120, sortable: true },
        ] });
        await new Promise(resolve => setTimeout(resolve, 120));
        const read = (column: Column) => ({ id: column.getColId(),
          headerName: column.getColDef()?.headerName ?? null, width: column.getActualWidth(),
          pinned: column.getPinned(), visible: column.isVisible(),
          displayName: api.getDisplayNameForColumn(column, null) });
        const atClose = closed.map(read);
        api.updateGridOptions({ columnDefs: [
          { colId: 'a', field: 'a', headerName: 'Alpha', width: 120, sortable: true },
          { colId: 'b', field: 'b', headerName: 'Bravo V2', width: 145, pinned: 'right', hide: true, sortable: true },
        ] });
        await new Promise(resolve => setTimeout(resolve, 120));
        return { count: closed.length, atClose, afterReinsert: closed.map(read) };
      });
      expect(result.count).toBe(1);
      expect(result.atClose).toEqual([v1]);
      expect(result.afterReinsert).toEqual([v1]);
    });

    test(`chooser close event keeps launcher after reinsert (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [
        leaf('a', { headerName: 'Alpha V1', width: 170, pinned: 'left' }),
        leaf('b', { headerName: 'Bravo', width: 120 }),
      ], [{ id: 'r0' }]);
      const events = await page.evaluate(async () => {
        const api = (window as unknown as Round153Window).__api;
        const events: MenuEvent[] = [];
        api.addEventListener('columnMenuVisibleChanged', event => events.push(event));
        api.showColumnMenu('a');
        await new Promise(resolve => setTimeout(resolve, 120));
        const items = [...document.querySelectorAll('[role="menuitem"], .ag-menu-option')];
        const choose = items.find(element => /choose columns/i.test(element.textContent ?? ''));
        if (!(choose instanceof HTMLElement)) throw new Error('Missing Choose Columns item');
        choose.click();
        await new Promise(resolve => setTimeout(resolve, 150));
        events.length = 0;
        api.updateGridOptions({ columnDefs: [
          { colId: 'b', field: 'b', headerName: 'Bravo', width: 120, sortable: true },
        ] });
        await new Promise(resolve => setTimeout(resolve, 100));
        api.updateGridOptions({ columnDefs: [
          { colId: 'a', field: 'a', headerName: 'Alpha V2', width: 115, pinned: 'right', sortable: true },
          { colId: 'b', field: 'b', headerName: 'Bravo', width: 120, sortable: true },
        ] });
        await new Promise(resolve => setTimeout(resolve, 100));
        api.hideColumnChooser();
        await new Promise(resolve => setTimeout(resolve, 120));
        return events.filter(event => event.visible === false && event.key === 'columnChooser')
          .map(event => ({ col: event.column?.getColId() ?? null,
            header: event.column?.getColDef()?.headerName ?? null,
            width: event.column?.getActualWidth() ?? null,
            displayName: event.column ? api.getDisplayNameForColumn(event.column, null) : null }));
      });
      expect(events).toContainEqual({ col: 'a', header: 'Alpha V1', width: 170, displayName: 'Alpha V1' });
    });
  }
});
