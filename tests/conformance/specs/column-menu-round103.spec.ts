import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

const CHOOSER = '[role="dialog"][aria-label="Choose Columns"]';
const HEADER = '[role="columnheader"][col-id="name"], [role="columnheader"][data-og-col-id="name"]';

interface SourceTrace {
  type: string;
  column: string | null;
  kind: string;
  role: string | null;
  id: string | null;
  sourceColId: string | null;
}

interface R103Api {
  setGridOption(key: string, value: unknown): void;
  showColumnChooser(): void;
  hideColumnChooser(): void;
}

interface R103Window extends Window {
  __api: R103Api;
  __r103Sources: SourceTrace[];
}

async function installSourceProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as R103Window;
    w.__r103Sources = [];
    const button = document.createElement('button');
    button.id = 'r103-ext-btn';
    button.textContent = 'External';
    document.body.appendChild(button);
    w.__api.setGridOption('postProcessPopup', (params: {
      type: string;
      column?: { getId?(): string; getColId?(): string } | null;
      eventSource?: HTMLElement | null;
    }) => {
      const source = params.eventSource;
      const className = source && typeof source.className === 'string' ? source.className : '';
      const holder = source?.closest('[col-id], [data-og-col-id]');
      const colId = params.column?.getId?.() ?? params.column?.getColId?.() ?? null;
      w.__r103Sources.push({
        type: params.type,
        column: colId,
        kind: source === null || source === undefined
          ? String(source)
          : source === document.body ? 'body'
            : source.id === 'r103-ext-btn' ? 'external'
              : source.getAttribute('role') === 'gridcell' ? 'gridcell'
                : /(?:^|\s)(?:ag-header-cell-label|og-header-label|og-sort)(?:\s|$)/.test(className) ? 'headerLabel'
                  : source.getAttribute('role') === 'columnheader' ? 'headerRoot'
                    : /menu-button/.test(className) ? 'menuButton'
                      : source.tagName.toLowerCase(),
        role: source?.getAttribute('role') ?? null,
        id: source?.id || null,
        sourceColId: holder?.getAttribute('col-id') ?? holder?.getAttribute('data-og-col-id') ?? null,
      });
    });
  });
}

async function resetSources(page: Page): Promise<void> {
  await page.evaluate(() => { (window as R103Window).__r103Sources = []; });
}

async function showDirectChooser(page: Page): Promise<SourceTrace> {
  await page.evaluate(() => { (window as R103Window).__api.showColumnChooser(); });
  await page.waitForSelector(CHOOSER, { state: 'visible' });
  await page.waitForTimeout(80);
  const trace = await page.evaluate(() => {
    const w = window as R103Window;
    return w.__r103Sources[w.__r103Sources.length - 1]!;
  });
  await page.evaluate(() => { (window as R103Window).__api.hideColumnChooser(); });
  await page.waitForTimeout(100);
  return trace;
}

async function openContextChooser(page: Page, selector: string): Promise<SourceTrace[]> {
  await resetSources(page);
  await page.locator(selector).first().click({ button: 'right' });
  await page.waitForSelector('[role="menu"]', { state: 'visible' });
  await page.locator('[role="menuitem"]').filter({ hasText: 'Choose Columns' }).first().click();
  await page.waitForSelector(CHOOSER, { state: 'visible' });
  await page.waitForTimeout(100);
  return page.evaluate(() => (window as R103Window).__r103Sources);
}

test.describe('M7 round-103 chooser event sources', () => {
  test('direct API follows focus and context-menu handoff keeps the header label', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await gotoSide(page, side);
        await installSourceProbe(page);

        await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
        expect(await showDirectChooser(page), `${side} body`).toMatchObject({
          type: 'columnChooser', column: null, kind: 'body', id: null,
        });

        await page.locator(HEADER).first().focus();
        expect(await showDirectChooser(page), `${side} header`).toMatchObject({
          type: 'columnChooser', column: null, kind: 'headerRoot',
          role: 'columnheader', sourceColId: 'name',
        });

        await page.locator('[role="gridcell"]').first().click();
        expect(await showDirectChooser(page), `${side} cell`).toMatchObject({
          type: 'columnChooser', column: null, kind: 'gridcell', role: 'gridcell',
        });

        await page.locator('#r103-ext-btn').focus();
        expect(await showDirectChooser(page), `${side} external button`).toMatchObject({
          type: 'columnChooser', column: null, kind: 'external', id: 'r103-ext-btn',
        });

        const handoff = await openContextChooser(page, HEADER);
        expect(handoff.map(source => source.type), `${side} handoff order`).toEqual([
          'columnMenu', 'columnChooser',
        ]);
        expect(handoff[0], `${side} context menu source`).toMatchObject({
          type: 'columnMenu', column: 'name', kind: 'null',
        });
        expect(handoff[1], `${side} context chooser source`).toMatchObject({
          type: 'columnChooser', column: 'name', kind: 'headerLabel', sourceColId: 'name',
        });

        await page.evaluate(() => {
          (window as R103Window).__api.hideColumnChooser();
          (window as R103Window).__api.setGridOption('columnDefs', [
            { colId: 'plain', field: 'name', sortable: false },
          ]);
        });
        await page.waitForTimeout(150);
        const plainHeader = '[role="columnheader"][col-id="plain"], [role="columnheader"][data-og-col-id="plain"]';
        const plainHandoff = await openContextChooser(page, plainHeader);
        expect(plainHandoff[1], `${side} plain header source`).toMatchObject({
          type: 'columnChooser', column: 'plain', kind: 'headerLabel', sourceColId: 'plain',
        });
      });
    }
  });
});
