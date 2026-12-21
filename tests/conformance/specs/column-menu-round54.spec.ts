import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round54Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumn(key: unknown): unknown;
    setColumnsPinned(keys: unknown[], pinned: 'left' | 'right' | null): void;
    getColumnState(): Array<{ colId: string; width?: number; pinned?: string | null }>;
    getDisplayNameForColumn(key: unknown): string;
    applyColumnState(params: Record<string, unknown>): boolean;
    showColumnChooser(params: { columnLayout: unknown[] }): void;
    hideColumnChooser(): void;
  };
}

const stateDefs = [
  { colId: '', field: 'name', headerName: 'Empty', width: 120 },
  { colId: 'undefined', field: 'city', headerName: 'UndefStr', width: 120 },
  { colId: 'null', field: 'score', headerName: 'NullStr', width: 120 },
  { colId: '123', field: 'id', headerName: 'NumStr', width: 120 },
];

const layoutDefs = [
  { colId: '', field: 'name', headerName: 'EmptyName', width: 120 },
  { field: '', headerName: 'EmptyField', width: 120 },
  { colId: 'city', field: 'city', headerName: 'City', width: 120 },
];

test('M7 round-54 pinning skips a raw empty string but accepts its column object', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async columns => {
      const api = (window as unknown as Round54Window).__api;
      api.setGridOption('columnDefs', columns);
      await new Promise(resolve => setTimeout(resolve, 160));
      api.setColumnsPinned(['', '123'], 'left');
      const afterRaw = api.getColumnState().map(entry => [entry.colId, entry.pinned ?? null]);
      const emptyColumn = api.getColumn('');
      api.setColumnsPinned([emptyColumn], 'left');
      api.setColumnsPinned([''], null);
      const objectStaysPinned = api.getColumnState().find(entry => entry.colId === '')?.pinned ?? null;
      api.setColumnsPinned([emptyColumn], null);
      return {
        afterRaw,
        objectStaysPinned,
        objectUnpinned: api.getColumnState().find(entry => entry.colId === '')?.pinned ?? null,
        nullName: api.getDisplayNameForColumn(null),
        undefinedName: api.getDisplayNameForColumn(undefined),
      };
    }, stateDefs);
    expect(result.afterRaw, side).toEqual([
      ['', null], ['undefined', null], ['null', null], ['123', 'left'],
    ]);
    expect(result.objectStaysPinned, side).toBe('left');
    expect(result.objectUnpinned, side).toBeNull();
    expect(result.nullName, side).toBe('');
    expect(result.undefinedName, side).toBe('');
  }
});

test('M7 round-54 nullish state ids fail only their own entries and the result', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async columns => {
      const api = (window as unknown as Round54Window).__api;
      api.setGridOption('columnDefs', columns);
      await new Promise(resolve => setTimeout(resolve, 160));
      const widths = () => api.getColumnState().map(entry => [entry.colId, entry.width ?? null]);
      const reset = () => api.applyColumnState({
        state: columns.map(def => ({ colId: def.colId, width: 120 })),
      });

      reset();
      const mixed = api.applyColumnState({
        state: [{ width: 201 }, { colId: null, width: 202 }, { colId: 123, width: 203 }],
      });
      const mixedWidths = widths();

      reset();
      const withDefault = api.applyColumnState({
        state: [{ colId: null, width: 202 }], defaultState: { width: 222 },
      });
      const defaultWidths = widths();

      reset();
      const validDefault = api.applyColumnState({
        state: [{ colId: '123', width: 203 }], defaultState: { width: 222 },
      });
      const validDefaultWidths = widths();

      reset();
      const applyOrder = api.applyColumnState({
        applyOrder: true, state: [{ width: 201 }, { colId: '123' }],
      });
      return {
        mixed, mixedWidths, withDefault, defaultWidths, validDefault,
        validDefaultWidths, applyOrder,
        order: api.getColumnState().map(entry => entry.colId),
      };
    }, stateDefs);
    expect(result.mixed, side).toBe(false);
    expect(result.mixedWidths, side).toEqual([
      ['', 120], ['undefined', 120], ['null', 120], ['123', 203],
    ]);
    expect(result.withDefault, side).toBe(false);
    expect(result.defaultWidths, side).toEqual([
      ['', 222], ['undefined', 222], ['null', 222], ['123', 222],
    ]);
    expect(result.validDefault, side).toBe(true);
    expect(result.validDefaultWidths, side).toEqual([
      ['', 222], ['undefined', 222], ['null', 222], ['123', 203],
    ]);
    expect(result.applyOrder, side).toBe(false);
    expect(result.order, side).toEqual(['123', '', 'undefined', 'null']);
  }
});

test('M7 round-54 custom layouts resolve fields to actual ids and omit bare empty ids', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async columns => {
      const api = (window as unknown as Round54Window).__api;
      api.setGridOption('columnDefs', columns);
      await new Promise(resolve => setTimeout(resolve, 160));
      const targets: Array<[string, Record<string, unknown>]> = [
        ['colIdOnly', { colId: '' }],
        ['emptyFieldNull', { colId: '', field: null }],
        ['nullColIdFieldName', { colId: null, field: 'name' }],
        ['nullColIdFieldEmpty', { colId: null, field: '' }],
        ['nullColId', { colId: null }],
        ['colIdFieldEmpty', { colId: '', field: '' }],
        ['colIdFieldName', { colId: '', field: 'name' }],
        ['colIdFieldCity', { colId: '', field: 'city' }],
        ['fieldOnlyEmpty', { field: '' }],
        ['fieldOnlyName', { field: 'name' }],
        ['fieldOnlyCity', { field: 'city' }],
        ['colIdCityFieldName', { colId: 'city', field: 'name' }],
      ];
      const rows = [];
      for (const [name, target] of targets) {
        api.hideColumnChooser();
        await new Promise(resolve => setTimeout(resolve, 60));
        api.showColumnChooser({ columnLayout: [target, { colId: 'city' }] });
        await new Promise(resolve => setTimeout(resolve, 100));
        const labels = [...document.querySelectorAll('[role="treeitem"]')].map(element =>
          (element.textContent ?? '').trim().replace(/^[▾▸]\s*/, ''));
        rows.push({ name, labels });
      }
      api.hideColumnChooser();
      return rows;
    }, layoutDefs);
    expect(result, side).toEqual([
      { name: 'colIdOnly', labels: ['City'] },
      { name: 'emptyFieldNull', labels: ['City'] },
      { name: 'nullColIdFieldName', labels: ['EmptyName', 'City'] },
      { name: 'nullColIdFieldEmpty', labels: ['EmptyName', 'City'] },
      { name: 'nullColId', labels: ['City'] },
      { name: 'colIdFieldEmpty', labels: ['EmptyName', 'City'] },
      { name: 'colIdFieldName', labels: ['EmptyName', 'City'] },
      { name: 'colIdFieldCity', labels: ['City', 'City'] },
      { name: 'fieldOnlyEmpty', labels: ['EmptyName', 'City'] },
      { name: 'fieldOnlyName', labels: ['EmptyName', 'City'] },
      { name: 'fieldOnlyCity', labels: ['City', 'City'] },
      { name: 'colIdCityFieldName', labels: ['City', 'City'] },
    ]);
  }
});
