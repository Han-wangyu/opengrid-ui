import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import {
  activePoint, addFocusButtons, focusHeader, key, setRows, setupRound105, sorts,
  type ActivePoint, type ColumnDef, type RowData,
} from './round105-keyboard-driver';

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true, editable: true,
});
const rows: RowData[] = [
  { id: 'r1', a: 'a1', b: 'b1', c: 'c1' },
  { id: 'r2', a: 'a2', b: 'b2', c: 'c2' },
];
const threeRows = [...rows, { id: 'r3', a: 'a3', b: 'b3', c: 'c3' }];
const flat = [leaf('a'), leaf('b'), leaf('c')];

function label(point: ActivePoint): string {
  if (point.inMenu) return `menu:${point.text}`;
  if (point.domId) return point.domId;
  const id = point.text === 'Group B' ? 'grpB' : point.text === 'Sub B' ? 'subB'
    : point.colId?.includes('RowNumbersColumn') ? 'rowNumber' : point.colId;
  const row = point.pinnedSide
    ? `${point.pinnedSide === 'top' ? 't' : 'b'}-${point.rowIndex}`
    : point.rowIndex;
  return `${point.role}:${id}:${row ?? 'h'}`;
}

async function activeLabel(page: Page): Promise<string> {
  return label(await activePoint(page));
}

function cell(page: Page, row: number, colId: string) {
  return page.locator(`[row-index="${row}"] [col-id="${colId}"], `
    + `[data-og-row-index="${row}"] [data-og-col-id="${colId}"]`).first();
}

async function runSides(page: Page, run: (side: Side) => Promise<void>): Promise<void> {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step(side, () => run(side));
  }
}

test.describe('M7 round-107 focus preservation and logical headers', () => {
  test('row shrink never steals focus from outside, a header or the after button', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, threeRows);
      await addFocusButtons(page);

      await cell(page, 2, 'c').click();
      await key(page, 'Tab');
      expect(await activeLabel(page)).toBe('after-r105');
      await setRows(page, [rows[0]!]);
      expect(await activeLabel(page)).toBe('after-r105');

      await setRows(page, threeRows);
      await cell(page, 2, 'b').click();
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.id = 'ext-r107';
        document.body.appendChild(input);
      });
      await page.focus('#ext-r107');
      await setRows(page, [rows[0]!]);
      expect(await activeLabel(page)).toBe('ext-r107');

      await setRows(page, threeRows);
      await cell(page, 2, 'b').click();
      await focusHeader(page, 'a');
      await setRows(page, [rows[0]!]);
      expect(await activeLabel(page)).toBe('columnheader:a:h');
    });
  });

  test('uneven grouped arrows retain the logical placeholder row', async ({ page }) => {
    const grouped: ColumnDef[] = [
      { colId: 'grpB', headerName: 'Group B', children: [
        { colId: 'subB', headerName: 'Sub B', children: [leaf('b1'), leaf('b2')] },
        leaf('b3'),
      ] },
      leaf('c1'),
    ];
    await runSides(page, async side => {
      await setupRound105(page, side, grouped, rows);
      await addFocusButtons(page);
      await page.focus('#before-r105');
      await key(page, 'Tab');
      await key(page, 'ArrowRight');
      expect(await activeLabel(page)).toBe('columnheader:c1:h');
      await key(page, 'ArrowLeft');
      expect(await activeLabel(page)).toBe('columnheader:grpB:h');
      await key(page, 'ArrowDown');
      expect(await activeLabel(page)).toBe('columnheader:subB:h');
      await key(page, 'ArrowRight');
      expect(await activeLabel(page)).toBe('columnheader:b3:h');
      await key(page, 'ArrowLeft');
      expect(await activeLabel(page)).toBe('columnheader:subB:h');

      await page.focus('#before-r105');
      for (let index = 0; index < 4; index++) await key(page, 'Tab');
      expect(await activeLabel(page)).toBe('columnheader:b3:h');
      await key(page, 'ArrowLeft');
      expect(await activeLabel(page)).toBe('columnheader:subB:h');
    });
  });

  test('bottom guard reveal clamps when rows shrink before the target mounts', async ({ page }) => {
    const manyRows = Array.from({ length: 60 }, (_, index) => ({
      id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
    }));
    await runSides(page, async side => {
      await setupRound105(page, side, flat, manyRows);
      await addFocusButtons(page);
      await page.focus('#after-r105');
      await page.keyboard.press('Shift+Tab');
      await page.waitForTimeout(8);
      await setRows(page, rows);
      expect(await activeLabel(page)).toBe('gridcell:c:1');
    });
  });

  test('zero ordinary rows fall back to the last pinned-top cell', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows, {
        pinnedTopRowData: [{ id: 'pt', a: 'topA', b: 'topB', c: 'topC' }],
        pinnedBottomRowData: [{ id: 'pb', a: 'bottomA', b: 'bottomB', c: 'bottomC' }],
      });
      await cell(page, 1, 'b').click();
      await setRows(page, []);
      expect(await activeLabel(page)).toBe('gridcell:b:t-0');
      await key(page, 'ArrowUp');
      expect(await activeLabel(page)).toBe('columnheader:b:h');
      await key(page, 'Alt+ArrowDown');
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      expect(await sorts(page)).toEqual(['b:asc']);
    });
  });
});
