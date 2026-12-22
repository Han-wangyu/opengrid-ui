import { expect, test } from '@playwright/test';
import type { Side } from './column-menu-driver';
import {
  activePoint, addFocusButtons, columnWidth, expectColId, focusGroup, focusHeader,
  key, setupRound105, type ActivePoint, type ColumnDef,
} from './round105-keyboard-driver';

const leaf = (colId: string, width = 120): ColumnDef => ({
  colId, field: colId, headerName: colId, width, sortable: true,
});
const rows = [
  { id: 'r1', a: 'a1', b: 'b1', c: 'c1', d: 'd1', a1: '1', a2: '2', c1: '3' },
  { id: 'r2', a: 'a2', b: 'b2', c: 'c2', d: 'd2', a1: '4', a2: '5', c1: '6' },
];

function tabLabel(point: ActivePoint): string {
  if (point.domId === 'after-r105' || point.domId === 'before-r105') return point.domId;
  if (point.role === 'columnheader' && point.text.startsWith('Group A')) return 'groupA';
  return `${point.role}:${point.colId}:${point.rowIndex}`;
}

test.describe('M7 round-105 basic keyboard navigation', () => {
  test('flat Tab exits and reverses from the first body row while arrows cross header and body', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c'), leaf('d')], rows);
        await addFocusButtons(page);
        await page.focus('#before-r105');
        const forward: string[] = [];
        for (let index = 0; index < 13; index++) {
          await key(page, 'Tab');
          forward.push(tabLabel(await activePoint(page)));
        }
        expect(forward).toEqual([
          'columnheader:a:null', 'columnheader:b:null', 'columnheader:c:null', 'columnheader:d:null',
          'gridcell:a:0', 'gridcell:b:0', 'gridcell:c:0', 'gridcell:d:0',
          'gridcell:a:1', 'gridcell:b:1', 'gridcell:c:1', 'gridcell:d:1', 'after-r105',
        ]);

        await page.focus('#after-r105');
        const backward: string[] = [];
        for (let index = 0; index < 13; index++) {
          await key(page, 'Shift+Tab');
          backward.push(tabLabel(await activePoint(page)));
        }
        expect(backward).toEqual([
          'gridcell:d:1', 'gridcell:c:1', 'gridcell:b:1', 'gridcell:a:1',
          'gridcell:d:0', 'gridcell:c:0', 'gridcell:b:0', 'gridcell:a:0',
          'columnheader:d:null', 'columnheader:c:null', 'columnheader:b:null', 'columnheader:a:null',
          'before-r105',
        ]);

        await focusHeader(page, 'a');
        for (const [chord, expected] of [
          ['ArrowRight', 'b'], ['ArrowRight', 'c'], ['ArrowRight', 'd'],
          ['ArrowRight', 'd'], ['ArrowLeft', 'c'], ['ArrowDown', 'c'],
          ['ArrowDown', 'c'], ['ArrowDown', 'c'],
        ] as const) {
          await key(page, chord);
          await expectColId(page, expected);
        }
        expect((await activePoint(page)).rowIndex).toBe('1');
        await key(page, 'ArrowUp');
        expect((await activePoint(page)).rowIndex).toBe('0');
        await key(page, 'ArrowUp');
        expect((await activePoint(page)).role).toBe('columnheader');
        expect((await activePoint(page)).colId).toBe('c');
      });
    }
  });

  test('uneven grouped headers preserve both c1 Tab positions and parent navigation', async ({ page }) => {
    const grouped: ColumnDef[] = [
      { headerName: 'Group A', children: [leaf('a1'), leaf('a2')] },
      leaf('c1'),
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, grouped, rows);
        await addFocusButtons(page);
        await page.focus('#before-r105');
        const sequence: string[] = [];
        for (let index = 0; index < 7; index++) {
          await key(page, 'Tab');
          sequence.push(tabLabel(await activePoint(page)));
        }
        expect(sequence).toEqual([
          'groupA', 'columnheader:c1:null', 'columnheader:a1:null', 'columnheader:a2:null',
          'columnheader:c1:null', 'gridcell:a1:0', 'gridcell:a2:0',
        ]);

        await focusHeader(page, 'a1');
        await key(page, 'ArrowUp');
        expect((await activePoint(page)).text.startsWith('Group A')).toBe(true);
        await key(page, 'ArrowRight');
        await expectColId(page, 'c1');
        await key(page, 'ArrowDown');
        expect((await activePoint(page)).role).toBe('gridcell');
        expect((await activePoint(page)).rowIndex).toBe('0');
        await key(page, 'ArrowUp');
        expect((await activePoint(page)).role).toBe('columnheader');
        await key(page, 'ArrowLeft');
        await expectColId(page, 'a2');
        await key(page, 'ArrowUp');
        expect((await activePoint(page)).text.startsWith('Group A')).toBe(true);
        await key(page, 'ArrowDown');
        await expectColId(page, 'a1');

        await focusGroup(page, 'Group A');
        await key(page, 'ArrowRight');
        await expectColId(page, 'c1');
        await key(page, 'ArrowDown');
        expect((await activePoint(page)).role).toBe('gridcell');
      });
    }
  });

  test('header and body arrows reveal mounted off-screen center columns and pinned edges', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(String(error)));
    const columns: ColumnDef[] = [
      leaf('pL', 100),
      ...Array.from({ length: 12 }, (_, index) => leaf(`c${index}`, 150)),
      leaf('pR', 100),
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, columns);
        await focusHeader(page, 'pL');
        for (const colId of [...Array.from({ length: 12 }, (_, i) => `c${i}`), 'pR', 'pR']) {
          await page.keyboard.press('ArrowRight');
          await expectColId(page, colId);
        }
        await key(page, 'ArrowDown');
        expect((await activePoint(page)).role).toBe('gridcell');
        for (const colId of ['c11', 'c10', 'c9', 'c8', 'c7', 'c6']) {
          await page.keyboard.press('ArrowLeft');
          await expectColId(page, colId);
        }
      });
    }
    expect(errors).toEqual([]);
  });

  test('fullRow does not intercept Alt+ArrowLeft or Alt+ArrowRight header resize', async ({ page }) => {
    const observed: Array<{ side: Side; center: number; pinned: number }> = [];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, [leaf('c1'), leaf('pR')], [{ id: 'r1' }], { editType: 'fullRow' });
        await focusHeader(page, 'c1');
        const before = await columnWidth(page, 'c1');
        await key(page, 'Alt+ArrowRight');
        const center = (await columnWidth(page, 'c1')) - before;

        await focusHeader(page, 'pR');
        const rightBefore = await columnWidth(page, 'pR');
        await key(page, 'Alt+ArrowLeft');
        const pinned = (await columnWidth(page, 'pR')) - rightBefore;
        observed.push({ side, center, pinned });
        expect(Math.abs(center), `${side} center delta`).toBe(2);
        expect(Math.abs(pinned), `${side} pinned delta`).toBe(2);
      });
    }
    expect({ center: observed[1]!.center, pinned: observed[1]!.pinned }).toEqual({
      center: observed[0]!.center, pinned: observed[0]!.pinned,
    });
  });
});
