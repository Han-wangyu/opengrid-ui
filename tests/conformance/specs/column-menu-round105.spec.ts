import { expect, test } from '@playwright/test';
import type { Side } from './column-menu-driver';
import {
  activePoint, clearPopups, expectColId, focusGroup, focusHeader, hideColumns,
  key, popups, setupRound105, sorts, type ColumnDef,
} from './round105-keyboard-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true, ...extra,
});

test.describe('M7 round-105 keyboard column menus', () => {
  test('Alt+ArrowDown honors menu suppression, empty menus, groups and pinned columns', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, [
          leaf('pL', { pinned: 'left' }),
          { headerName: 'Group 1', children: [
            leaf('normal'),
            leaf('noBtn', { suppressHeaderMenuButton: true }),
          ] },
          leaf('noCtx', { suppressHeaderContextMenu: true }),
          leaf('noBoth', { suppressHeaderMenuButton: true, suppressHeaderContextMenu: true }),
          leaf('empty', { columnMenuItems: [] }),
          leaf('pR', { pinned: 'right' }),
        ]);

        for (const colId of ['pL', 'normal', 'noCtx', 'empty', 'pR', 'noBtn', 'noBoth']) {
          await clearPopups(page);
          await focusHeader(page, colId);
          await key(page, 'Alt+ArrowDown');
          const opened = ['pL', 'normal', 'noCtx', 'pR'].includes(colId);
          expect(await page.locator('[role="menu"]').count(), `${side} ${colId} menu`).toBe(opened ? 1 : 0);
          if (opened) {
            const active = await activePoint(page);
            expect(active.inMenu, `${side} ${colId} initial focus`).toBe(true);
            expect(active.text, `${side} ${colId} first item`).toContain('Sort Ascending');
            expect(await popups(page), `${side} ${colId} popup source`).toEqual([
              { hasSrc: true, mouseEvent: false, colId },
            ]);
            await key(page, 'Escape');
          }
          await expectColId(page, colId);
        }

        await clearPopups(page);
        await focusGroup(page, 'Group 1');
        await key(page, 'Alt+ArrowDown');
        expect(await page.locator('[role="menu"]').count(), `${side} group menu`).toBe(0);
        expect((await activePoint(page)).role).toBe('columnheader');
      });
    }
  });

  test('navigation, menu sorting and the next header key compose without losing focus', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c')]);
        await focusHeader(page, 'a');
        await key(page, 'ArrowRight');
        await expectColId(page, 'b');
        await key(page, 'Alt+ArrowDown');
        await expect(page.locator('[role="menu"]')).toBeVisible();
        expect((await activePoint(page)).text).toContain('Sort Ascending');

        await key(page, 'Enter');
        await expect.poll(() => sorts(page)).toEqual(['b:asc']);
        expect(await page.locator('[role="menu"]').count()).toBe(0);
        await expectColId(page, 'b');

        await key(page, 'ArrowRight');
        await expectColId(page, 'c');
        await key(page, 'Enter');
        await expect.poll(() => sorts(page)).toEqual(['c:asc']);
      });
    }
  });

  test('keyboard-opened chooser retains b3 through depth shrink and later navigation', async ({ page }) => {
    const grouped: ColumnDef[] = [
      { headerName: 'Group A', children: [leaf('a1'), leaf('a2')] },
      { headerName: 'Group B', children: [
        { headerName: 'Sub B', children: [leaf('b1'), leaf('b2')] },
        leaf('b3'),
      ] },
      leaf('c1'),
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, grouped);
        await focusHeader(page, 'a1');
        for (let index = 0; index < 4; index++) await key(page, 'ArrowRight');
        await expectColId(page, 'b3');
        await key(page, 'Alt+ArrowDown');
        await page.locator('[role="menuitem"]').filter({ hasText: 'Choose Columns' }).first().click();
        await page.waitForSelector('[role="dialog"][aria-label="Choose Columns"]', { state: 'visible' });
        await hideColumns(page, ['b1', 'b2']);
        await key(page, 'Escape');
        await expectColId(page, 'b3');
        await key(page, 'ArrowRight');
        await expectColId(page, 'c1');
        await key(page, 'Enter');
        await expect.poll(() => sorts(page)).toEqual(['c1:asc']);
      });
    }
  });
});
