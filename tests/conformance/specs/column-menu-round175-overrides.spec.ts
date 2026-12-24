import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface ColumnState { colId: string; hide?: boolean }
interface TestApi {
  showColumnChooser(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  getColumnState(): ColumnState[];
}
interface TestWindow extends Window { __api: TestApi }

const rows = [{ id: 'r0', a: 1, b: 2, c: 3, d: 4 }];

function ordinaryDefs(): Record<string, unknown>[] {
  return [
    {
      headerName: 'G1', groupId: 'G1',
      children: [
        { colId: 'a', field: 'a', headerName: 'Alpha1', lockVisible: true },
        { colId: 'b', field: 'b', headerName: 'Beta1' },
      ],
    },
    {
      headerName: 'G2', groupId: 'G2',
      children: [{ colId: 'c', field: 'c', headerName: 'Alpha2' }],
    },
  ];
}

function nestedDefs(): Record<string, unknown>[] {
  return [
    {
      headerName: 'Outer', groupId: 'Outer',
      children: [
        {
          headerName: 'Inner', groupId: 'Inner',
          children: [
            { colId: 'a', field: 'a', headerName: 'Alpha1', lockVisible: true },
            { colId: 'b', field: 'b', headerName: 'Beta1' },
          ],
        },
        { colId: 'c', field: 'c', headerName: 'Gamma1' },
      ],
    },
    {
      headerName: 'G2', groupId: 'G2',
      children: [{ colId: 'd', field: 'd', headerName: 'Alpha2' }],
    },
  ];
}

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
}

function group(page: Page, label: string) {
  return page.locator(`[role="treeitem"][aria-label="${label} Column Group"]`).first();
}

async function toggleRow(page: Page, label: string) {
  const suffix = label === 'Alpha2' ? 'Column' : 'Column Group';
  const row = page.locator(`[role="treeitem"][aria-label="${label} ${suffix}"]`).first();
  await row.locator('input[type="checkbox"]').click({ force: true });
  await page.waitForTimeout(180);
}

async function searchAlpha(page: Page) {
  await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnChooser());
  await page.waitForTimeout(180);
  await page.locator('input[aria-label="Search columns"]').first().fill('Alpha');
  await page.waitForTimeout(600);
}

async function setVisible(page: Page, id: string, visible: boolean) {
  await page.evaluate(({ id, visible }) => {
    (window as unknown as TestWindow).__api.setColumnsVisible([id], visible);
  }, { id, visible });
  await page.waitForTimeout(180);
}

async function expectChecked(page: Page, label: string, checked: string) {
  await expect(group(page, label)).toHaveAttribute('aria-checked', checked);
}

async function hiddenIds(page: Page) {
  return page.evaluate(() => (window as unknown as TestWindow).__api.getColumnState()
    .filter(column => column.hide).map(column => column.colId).sort());
}

test.describe('M7 round-175 scoped chooser override invalidation', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const trigger of ['leaf', 'group', 'api'] as const) {
      test(`preserves an unrelated searched group after ${trigger} visibility (${side})`, async ({ page }) => {
        await setup(page, side, ordinaryDefs());
        await searchAlpha(page);
        await toggleRow(page, 'G1');
        await expectChecked(page, 'G1', 'true');

        if (trigger === 'leaf') await toggleRow(page, 'Alpha2');
        else if (trigger === 'group') await toggleRow(page, 'G2');
        else {
          await setVisible(page, 'c', false);
          await expectChecked(page, 'G1', 'true');
          await setVisible(page, 'c', true);
          await expectChecked(page, 'G1', 'true');
          await setVisible(page, 'c', false);
        }

        await expectChecked(page, 'G1', 'true');
        await toggleRow(page, 'G1');
        await expectChecked(page, 'G1', 'false');
        expect(await hiddenIds(page)).toEqual(['c']);
      });
    }

    test(`invalidates affected ancestors but preserves an unaffected nested child (${side})`, async ({ page }) => {
      await setup(page, side, nestedDefs());
      await searchAlpha(page);
      await toggleRow(page, 'Outer');
      await toggleRow(page, 'Inner');

      await toggleRow(page, 'Alpha2');
      await expectChecked(page, 'Outer', 'true');
      await expectChecked(page, 'Inner', 'true');

      await setVisible(page, 'c', false);
      await expectChecked(page, 'Outer', 'false');
      await expectChecked(page, 'Inner', 'true');

      await setVisible(page, 'b', false);
      await expectChecked(page, 'Outer', 'false');
      await expectChecked(page, 'Inner', 'false');
      expect(await hiddenIds(page)).toEqual(['b', 'c', 'd']);
    });
  }
});
