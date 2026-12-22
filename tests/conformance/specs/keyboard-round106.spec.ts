import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import {
  activePoint, addFocusButtons, focusCell, focusHeader, key, setRows, setupRound105,
  sorts, type ActivePoint, type ColumnDef, type RowData,
} from './round105-keyboard-driver';

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true, editable: true,
});
const rows: RowData[] = [
  { id: 'r1', a: 'a1', b: 'b1', c: 'c1', b1: 'b11', b2: 'b21', b3: 'b31', c1: 'c11' },
  { id: 'r2', a: 'a2', b: 'b2', c: 'c2', b1: 'b12', b2: 'b22', b3: 'b32', c1: 'c12' },
];
const flat = [leaf('a'), leaf('b'), leaf('c')];

function label(point: ActivePoint): string {
  if (point.domId === 'before-r105' || point.domId === 'after-r105') return point.domId;
  if (point.inMenu) return `menu:${point.text}`;
  const id = point.colId?.includes('RowNumbersColumn') ? 'rowNumber' : point.colId;
  const row = point.pinnedSide
    ? `${point.pinnedSide === 'top' ? 't' : 'b'}-${point.rowIndex}`
    : point.rowIndex;
  return `${point.role}:${id}:${row ?? 'h'}`;
}

async function activeLabel(page: Page): Promise<string> {
  return label(await activePoint(page));
}

async function runSides(
  page: Page,
  run: (side: Side) => Promise<void>,
): Promise<void> {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step(side, () => run(side));
  }
}

test.describe('M7 round-106 keyboard parity', () => {
  test('row-number rowheader participates in Tab and body arrows but not header arrow left', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows, { rowNumbers: true });
      await focusHeader(page, 'c');
      await key(page, 'Tab');
      expect(await activeLabel(page)).toBe('rowheader:rowNumber:0');

      await focusHeader(page, 'a');
      await key(page, 'ArrowLeft');
      expect(await activeLabel(page)).toBe('columnheader:a:h');
      await key(page, 'Alt+ArrowDown');
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      await page.keyboard.press('Escape');

      await focusCell(page, 0, 'a');
      await key(page, 'ArrowLeft');
      expect(await activeLabel(page)).toBe('rowheader:rowNumber:0');
      await focusCell(page, 0, 'a');
      await key(page, 'Shift+Tab');
      expect(await activeLabel(page)).toBe('rowheader:rowNumber:0');
    });
  });

  test('fullRow Alt+Down opens and activates the column menu', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows, { editType: 'fullRow' });
      await focusHeader(page, 'b');
      await key(page, 'Alt+ArrowDown');
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      expect(await activeLabel(page)).toBe('menu:Sort Ascending');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      expect(await sorts(page)).toEqual(['b:asc']);
    });
  });

  test('late row data does not let stale ArrowDown retry steal an open menu', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, []);
      await focusHeader(page, 'b');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Alt+ArrowDown');
      await page.waitForTimeout(20);
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      expect(await activeLabel(page)).toBe('menu:Sort Ascending');
      await setRows(page, rows);
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      expect(await activeLabel(page)).toBe('menu:Sort Ascending');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      expect(await sorts(page)).toEqual(['b:asc']);
    });
  });

  test('pinned top and bottom rows join arrows and the flat Tab sequence', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows, {
        pinnedTopRowData: [{ id: 'pt', a: 'topA', b: 'topB', c: 'topC' }],
        pinnedBottomRowData: [{ id: 'pb', a: 'bottomA', b: 'bottomB', c: 'bottomC' }],
      });
      await addFocusButtons(page);
      await focusHeader(page, 'a');
      const down: string[] = [];
      for (let index = 0; index < 5; index++) {
        await key(page, 'ArrowDown');
        down.push(await activeLabel(page));
      }
      expect(down).toEqual([
        'gridcell:a:t-0', 'gridcell:a:0', 'gridcell:a:1', 'gridcell:a:b-0', 'gridcell:a:b-0',
      ]);
      const up: string[] = [];
      for (let index = 0; index < 5; index++) {
        await key(page, 'ArrowUp');
        up.push(await activeLabel(page));
      }
      expect(up).toEqual([
        'gridcell:a:1', 'gridcell:a:0', 'gridcell:a:t-0', 'columnheader:a:h', 'columnheader:a:h',
      ]);

      await page.focus('#before-r105');
      const tab: string[] = [];
      for (let index = 0; index < 16; index++) {
        await key(page, 'Tab');
        tab.push(await activeLabel(page));
      }
      expect(tab).toEqual([
        'columnheader:a:h', 'columnheader:b:h', 'columnheader:c:h',
        'gridcell:a:t-0', 'gridcell:b:t-0', 'gridcell:c:t-0',
        'gridcell:a:0', 'gridcell:b:0', 'gridcell:c:0',
        'gridcell:a:1', 'gridcell:b:1', 'gridcell:c:1',
        'gridcell:a:b-0', 'gridcell:b:b-0', 'gridcell:c:b-0', 'after-r105',
      ]);
    });
  });

  test('three-level uneven headers repeat b3 and c1 at each logical Tab position', async ({ page }) => {
    const grouped: ColumnDef[] = [
      { colId: 'b', headerName: 'Group B', children: [
        { colId: 'sub', headerName: 'Sub B', children: [leaf('b1'), leaf('b2')] },
        leaf('b3'),
      ] },
      leaf('c1'),
    ];
    await runSides(page, async side => {
      await setupRound105(page, side, grouped, rows);
      await addFocusButtons(page);
      await page.focus('#before-r105');
      const sequence: Array<string | null> = [];
      for (let index = 0; index < 9; index++) {
        await key(page, 'Tab');
        sequence.push((await activePoint(page)).colId);
      }
      expect(sequence.map((id, index) => index === 0 ? 'groupB' : index === 2 ? 'subB' : id))
        .toEqual(['groupB', 'c1', 'subB', 'b3', 'c1', 'b1', 'b2', 'b3', 'c1']);
    });
  });

  test('tab guards recover fresh reverse entry, horizontal unmount and row shrink', async ({ page }) => {
    const manyColumns = Array.from({ length: 16 }, (_, index) => leaf(`c${index}`));
    await runSides(page, async side => {
      await setupRound105(page, side, manyColumns, rows);
      await addFocusButtons(page);
      await page.evaluate(() => {
        const scroller = document.querySelector('.ag-body-horizontal-scroll-viewport, .og-scroll');
        if (scroller) scroller.scrollLeft = 2000;
      });
      await page.waitForTimeout(180);
      await page.focus('#after-r105');
      await key(page, 'Shift+Tab');
      expect(await activeLabel(page)).toBe('gridcell:c15:1');
      await page.focus('#before-r105');
      await key(page, 'Tab');
      expect(await activeLabel(page)).toBe('columnheader:c0:h');
    });

    const manyRows = Array.from({ length: 50 }, (_, index) => ({
      id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
    }));
    await runSides(page, async side => {
      await setupRound105(page, side, flat, manyRows);
      await addFocusButtons(page);
      await page.evaluate(() => {
        const scroller = document.querySelector('.ag-body-vertical-scroll-viewport, .og-scroll');
        if (scroller) scroller.scrollTop = 1500;
      });
      await page.waitForTimeout(160);
      const cell = page.locator('[row-index="45"] [col-id="b"], [data-og-row-index="45"] [data-og-col-id="b"]').first();
      await cell.click();
      expect(await activeLabel(page)).toBe('gridcell:b:45');
      await setRows(page, rows);
      expect(await activeLabel(page)).toBe('gridcell:b:1');
      await page.focus('#before-r105');
      await key(page, 'Tab');
      expect(await activeLabel(page)).toBe('columnheader:a:h');
    });
  });
});
