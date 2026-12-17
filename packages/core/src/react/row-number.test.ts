import { describe, expect, it } from 'vitest';
import {
  createRowNumberColumn,
  DEFAULT_ROW_NUMBER_WIDTH,
  fitRowNumberWidth,
  ROW_NUMBER_COLUMN_ID,
} from './row-number';

describe('createRowNumberColumn', () => {
  it('builds the locked left-pinned synthetic column with v37 non-overridable defaults', () => {
    const column = createRowNumberColumn();
    expect(column.id).toBe(ROW_NUMBER_COLUMN_ID);
    expect(column.pin).toBe('left');
    expect(column.sortable).toBe(false);
    expect(column.reorderable).toBe(false);
    expect(column.width).toBe(DEFAULT_ROW_NUMBER_WIDTH);
    expect(column.minWidth).toBe(DEFAULT_ROW_NUMBER_WIDTH);
    expect(column.maxWidth).toBeUndefined();
    expect(column.cellRole).toBe('rowheader');
    expect(column.cellClass).toBe('og-row-number-cell');
    expect(column.headerClass).toBe('og-row-number-header');
    // v37 ships no headerName: the header stays visually empty and exposes the
    // "Row Number" name only through its aria-label.
    expect(column.header).toBe('');
    expect(column.headerAriaLabel).toBe('Row Number');
    expect(column.tanstack).toEqual({ enableResizing: false });
  });

  it('renders 1-based numbering where index 0 and undefined both produce "1"', () => {
    const column = createRowNumberColumn<{ id: number }>();
    const value = column.value!;
    expect(value({ id: 0 }, 0)).toBe('1');
    expect(value({ id: 4 }, 4)).toBe('5');
    expect(value({ id: 99 }, 99)).toBe('100');
    expect(value({ id: 0 }, undefined as unknown as number)).toBe('1');
  });

  it('honours width, minWidth, maxWidth and a custom value override', () => {
    const column = createRowNumberColumn({
      width: 120,
      minWidth: 72,
      maxWidth: 200,
      value: (_row, index) => `#${index + 1}`,
    });
    expect(column.width).toBe(120);
    expect(column.minWidth).toBe(72);
    expect(column.maxWidth).toBe(200);
    expect(column.value?.({}, 2)).toBe('#3');
  });

  it('drops the resize lock only when resizable is explicitly enabled', () => {
    expect(createRowNumberColumn({ resizable: false }).tanstack).toEqual({ enableResizing: false });
    expect(createRowNumberColumn({ resizable: true }).tanstack).toBeUndefined();
  });

  it('lets callers replace the class and header contracts without touching structure', () => {
    const column = createRowNumberColumn({
      cellClass: 'custom-cell',
      headerClass: 'custom-header',
      header: 'Idx',
    });
    expect(column.cellClass).toBe('custom-cell');
    expect(column.headerClass).toBe('custom-header');
    expect(column.header).toBe('Idx');
    expect(column.cellRole).toBe('rowheader');
  });
});

describe('fitRowNumberWidth', () => {
  it('stays on the 60px default while two digits fit the minWidth floor', () => {
    expect(fitRowNumberWidth(0)).toBe(60);
    expect(fitRowNumberWidth(98)).toBe(60);
  });

  it('matches the v37 Quartz calibrated widths once the value needs more digits', () => {
    expect(fitRowNumberWidth(99)).toBe(62);
    expect(fitRowNumberWidth(999)).toBe(70);
    expect(fitRowNumberWidth(9_999)).toBe(79);
    expect(fitRowNumberWidth(99_999)).toBe(88);
    expect(fitRowNumberWidth(999_999)).toBe(97);
  });

  it('measures formatter output text the same way upstream getLargestRowNumberText does', () => {
    expect(fitRowNumberWidth(24, {}, '[25]')).toBe(64);
    expect(fitRowNumberWidth(100_000, {}, '[100001]')).toBe(99);
    expect(fitRowNumberWidth(24, {}, '[0]')).toBe(60);
  });

  it('is monotonic non-decreasing in row count', () => {
    let previous = 0;
    for (let rowCount = 0; rowCount < 5000; rowCount += 37) {
      const width = fitRowNumberWidth(rowCount);
      expect(width).toBeGreaterThanOrEqual(previous);
      previous = width;
    }
  });

  it('treats an explicit option width as a floor and maxWidth as a ceiling', () => {
    expect(fitRowNumberWidth(10, { width: 200 })).toBe(200);
    expect(fitRowNumberWidth(10, { width: 200, maxWidth: 100 })).toBe(100);
    expect(fitRowNumberWidth(10, { minWidth: 80 })).toBe(80);
  });

  it('clamps negative row counts to zero instead of measuring "-"', () => {
    expect(fitRowNumberWidth(-5)).toBe(60);
  });

  it('raises the effective maxWidth to the v37 ceiling for wide fits', () => {
    const column = createRowNumberColumn({ fitText: '9'.repeat(200) });
    expect(column.width).toBeGreaterThan(960);
    expect(column.maxWidth).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('leaves maxWidth undefined while the fitted width stays under 960 and resize is off', () => {
    expect(createRowNumberColumn({ rowCount: 100_000 }).maxWidth).toBeUndefined();
    expect(createRowNumberColumn({ width: 500 }).maxWidth).toBeUndefined();
  });

  it('unlocks the maxWidth ceiling for resizable columns so drags are not capped at 960', () => {
    expect(createRowNumberColumn({ resizable: true }).maxWidth).toBe(Number.MAX_SAFE_INTEGER);
    expect(createRowNumberColumn({ resizable: true, maxWidth: 240 }).maxWidth).toBe(240);
  });
});
