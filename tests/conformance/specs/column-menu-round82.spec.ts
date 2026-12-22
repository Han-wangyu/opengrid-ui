import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

const sides: Side[] = ['reference', 'opengrid'];

async function open(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

test('M7 round-82 failed mixed batches do not leak rows into later view snapshots', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('getRowId', (params: { data: { id: string } }) => params.data.id);
      api.setGridOption('columnDefs', [{ colId: 'name', field: 'name', width: 120 }]);
      api.setGridOption('rowData', [{ id: '1', name: 'Alice' }]);
      api.setGridOption('pinnedTopRowData', [{ id: 't1', name: 'TopOld' }]);
      api.setGridOption('pinnedBottomRowData', [{ id: 'b1', name: 'BottomOld' }]);
      api.setGridOption('findSearchValue', 'Alice');
      await wait();
      const badDefs = [{
        field: 'name',
        colId: { toString: () => { throw new Error('round82Boom'); } },
      }];
      try {
        api.updateGridOptions({
          columnDefs: badDefs,
          rowData: [{ id: '2', name: 'Bob' }],
          pinnedTopRowData: [{ id: 't2', name: 'TopNew' }],
          pinnedBottomRowData: [{ id: 'b2', name: 'BottomNew' }],
        });
      } catch {
        // The public throw is the setup for the following unrelated commit.
      }
      await wait();
      const visible = (): Record<string, boolean> => {
        const text = document.body.innerText;
        return {
          alice: text.includes('Alice'),
          topOld: text.includes('TopOld'), topNew: text.includes('TopNew'),
          bottomOld: text.includes('BottomOld'), bottomNew: text.includes('BottomNew'),
        };
      };
      const afterThrow = visible();
      api.setGridOption('context', 'later');
      await wait();
      return { afterThrow, afterContext: visible(), total: api.findGetTotalMatches() };
    });
    const oldRows = {
      alice: true,
      topOld: true, topNew: false,
      bottomOld: true, bottomNew: false,
    };
    expect(actual, side).toEqual({ afterThrow: oldRows, afterContext: oldRows, total: 1 });
  }
});

test('M7 round-82 coercion reentrancy retains the inner context and Find model', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('context', 'initial');
      api.setGridOption('rowData', [{ id: '1', name: 'Alice' }]);
      api.setGridOption('findSearchValue', 'inner');
      let reentered = false;
      api.setGridOption('columnDefs', [{
        field: 'name',
        getFindText: (params: { data: { name: string }; context: unknown }) =>
          `${params.data.name}:${String(params.context)}`,
        colId: {
          toString: () => {
            if (!reentered) {
              reentered = true;
              api.setGridOption('context', 'inner');
            }
            return 'reentrant';
          },
        },
      }]);
      await wait();
      return { context: api.getGridOption('context'), total: api.findGetTotalMatches() };
    });
    expect(actual, side).toEqual({ context: 'inner', total: 1 });
  }
});

test('M7 round-82 previous groups wait for the first explicit incoming group', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      const calls: string[] = [];
      let sequence = 0;
      const id = (tag: string): { toString: () => string } => ({
        toString: () => {
          calls.push(tag);
          return `${tag}_${++sequence}`;
        },
      });
      const leaf = (tag: string, field: string): Record<string, unknown> => ({
        colId: id(tag), field, width: 100,
      });
      const group = (tag: string, child: Record<string, unknown>): Record<string, unknown> => ({
        headerName: tag, groupId: id(tag), children: [child],
      });
      api.setGridOption('columnDefs', [
        group('O1', leaf('OL1', 'a')),
        group('O2', leaf('OL2', 'b')),
      ]);
      await wait();
      let cursor = calls.length;
      api.setGridOption('columnDefs', [
        { headerName: 'NA', children: [leaf('NL0', 'c')] },
        group('N1', leaf('NL1', 'd')),
        group('N2', leaf('NL2', 'e')),
      ]);
      await wait();
      const coercion = calls.slice(cursor);
      const roots = api.getColumnDefs() as Array<{ groupId?: unknown }>;
      return {
        coercion,
        firstExplicit: String(roots[1]?.groupId),
        secondExplicit: String(roots[2]?.groupId),
      };
    });
    expect(actual, side).toEqual({
      coercion: ['NL0', 'N1', 'NL1', 'N2', 'NL2', 'N1', 'O1', 'O2', 'N2'],
      firstExplicit: 'N1_12',
      secondExplicit: 'N2_15',
    });
  }
});
