import { describe, expect, it, vi } from 'vitest';
import type { CompatGridApi, CompatGridOptions } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  name?: string;
}

const api = { gridId: 'api86' } as unknown as CompatGridApi;

function controller(options: CompatGridOptions<Row> = {}) {
  return new FindController<Row>({
    options,
    api,
    emit: vi.fn(),
    scroll: vi.fn(),
  });
}

describe('round86 reentrant failure ownership', () => {
  it('keeps a successful inner column and row commit when the outer validation throws', () => {
    let reentered = false;
    const find = controller({
      columnDefs: [{ colId: 'initC', field: 'name' }],
      rowData: [{ id: 'initR', name: 'Init86' }],
      findSearchValue: 'Inner86',
      getRowId: (params) => {
        if (params.data.id === 'top86a' && !reentered) {
          reentered = true;
          find.u({
            columnDefs: [{ colId: 'innerC', field: 'name' }],
            rowData: [{ id: 'innerR', name: 'Inner86' }],
          });
        }
        if (params.data.id === 'top86b') throw new Error('top2Boom86');
        return String(params.data.id);
      },
    });

    expect(() => find.S('pinnedTopRowData', [
      { id: 'top86a', name: 'TopA86' },
      { id: 'top86b', name: 'TopB86' },
    ])).toThrow('top2Boom86');

    expect(find.G('columnDefs')).toMatchObject([{ colId: 'innerC' }]);
    expect(find.G('rowData')).toMatchObject([{ id: 'innerR' }]);
    expect(find.l.columnDefs).toMatchObject([{ colId: 'innerC' }]);
    expect(find.l.rowData).toMatchObject([{ id: 'innerR' }]);
    expect(find.E.T).toBe(1);
  });
});

describe('round86 null option reads', () => {
  it.each([
    'defaultColDef',
    'defaultColGroupDef',
    'rowData',
    'pinnedTopRowData',
    'pinnedBottomRowData',
    'getRowId',
    'context',
  ])('returns undefined after setting %s to null', (key) => {
    const find = controller();
    find.S(key, null);
    expect(find.G(key)).toBeUndefined();
  });

  it('preserves non-null falsy option values', () => {
    const find = controller({ context: 'initial' });
    find.S('context', 0);
    expect(find.G('context')).toBe(0);
    find.S('context', '');
    expect(find.G('context')).toBe('');
    find.S('context', false);
    expect(find.G('context')).toBe(false);
  });
});
