import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { GridColumn } from '@opengrid-ui/core';
import type { CompatRow } from '../types';
import { FindEngine } from './find-engine';
import type { FindColumnModel, FindModel } from './find-types';
import { withFindHighlight } from './find-cell';

interface Row extends CompatRow {
  id: string;
  a?: unknown;
  note?: unknown;
}

function bindEngine(rows: Row[], columns: FindColumnModel<Row>[], searchValue: string | null): FindEngine<Row> {
  const engine = new FindEngine<Row>({ emit: () => undefined, s: () => undefined });
  engine.j({ searchValue });
  const model: FindModel<Row> = { columns, center: rows, top: [], bottom: [] };
  engine.b(model);
  return engine;
}

function gridCol(colId: string, value: NonNullable<GridColumn<CompatRow>['value']>): GridColumn<CompatRow> {
  return { id: colId, header: colId, value };
}

function marksOf(span: ReactElement): ReactElement[] {
  const children = span.props.children as ReactNode[];
  return children.filter((child): child is ReactElement => isValidElement(child) && child.type === 'mark');
}

describe('withFindHighlight renderer gate', () => {
  it('leaves a getFindText-null cell bare even though its raw text contains the needle', () => {
    // v37 only mounts FindCellRenderer when findSvc.t(node, column) is
    // true: a cell excluded via getFindText()=null must render no wrapper span.
    const rows: Row[] = [{ id: '1', a: 'Baltic', note: 'pal' }];
    const engine = bindEngine(
      rows,
      [
        { colId: 'a', g: (row) => row.a },
        { colId: 'note', g: () => null },
      ],
      'al',
    );
    const wrapped = withFindHighlight(
      [
        gridCol('a', (row) => (row as Row).a as ReactNode),
        gridCol('note', (row) => (row as Row).note as ReactNode),
      ],
      engine,
    );
    expect(wrapped[1]?.value?.(rows[0] as CompatRow, 0)).toBe('pal');
    const matching = wrapped[0]?.value?.(rows[0] as CompatRow, 0) as ReactElement;
    expect(matching.type).toBe('span');
  });

  it('splits a matching string into original-cased parts with mark elements', () => {
    const rows: Row[] = [{ id: '1', a: 'Baltic' }];
    const engine = bindEngine(rows, [{ colId: 'a', g: (row) => row.a }], 'al');
    const [column] = withFindHighlight([gridCol('a', (row) => (row as Row).a as ReactNode)], engine);
    const span = column?.value?.(rows[0] as CompatRow, 0) as ReactElement;
    expect(span.type).toBe('span');
    expect(span.props.className).toBe('og-find-cell');
    const marks = marksOf(span);
    expect(marks).toHaveLength(1);
    expect(marks[0]?.props.children).toBe('al');
    expect(span.props.children?.[0]).toBe('B');
  });

  it('flags the active match with aria-current and active modifier classes', () => {
    const rows: Row[] = [{ id: '1', a: 'match match' }];
    const engine = bindEngine(rows, [{ colId: 'a', g: (row) => row.a }], 'match');
    engine.goTo(2);
    const [column] = withFindHighlight([gridCol('a', (row) => (row as Row).a as ReactNode)], engine);
    const span = column?.value?.(rows[0] as CompatRow, 0) as ReactElement;
    expect(span.props.className).toBe('og-find-cell og-find-cell-active-match');
    const marks = marksOf(span);
    expect(marks[0]?.props.className).toBe('og-find-match');
    expect(marks[1]?.props.className).toBe('og-find-match og-find-active-match');
    expect(marks[1]?.props['aria-current']).toBe('true');
  });

  it('highlights bigint and custom-toString object cells', () => {
    const bigRow: Row = { id: '1', a: 10n };
    const bigEngine = bindEngine([bigRow], [{ colId: 'a', g: (row) => row.a }], '10');
    const [bigCol] = withFindHighlight([gridCol('a', (row) => (row as Row).a as ReactNode)], bigEngine);
    const bigSpan = bigCol?.value?.(bigRow as CompatRow, 0) as ReactElement;
    expect(isValidElement(bigSpan)).toBe(true);
    expect(marksOf(bigSpan)[0]?.props.children).toBe('10');

    const obj = { toString: () => 'item-7' };
    const objRow: Row = { id: '2', a: obj };
    const objEngine = bindEngine([objRow], [{ colId: 'a', g: (row) => row.a }], 'item');
    const [objCol] = withFindHighlight([gridCol('a', (row) => (row as Row).a as ReactNode)], objEngine);
    const objSpan = objCol?.value?.(objRow as CompatRow, 0) as ReactElement;
    expect(marksOf(objSpan)[0]?.props.children).toBe('item');
  });

  it('stringifies bare boolean and object cells when inactive or unmatched', () => {
    const values: unknown[] = [
      false,
      true,
      new Date('2026-01-02T00:00:00.000Z'),
      { toString: () => 'ITEM_7' },
    ];
    for (const value of values) {
      const row: Row = { id: '1', a: value };
      for (const searchValue of [null, 'absent'] as const) {
        const engine = bindEngine([row], [{ colId: 'a', g: () => 'alpha' }], searchValue);
        const [column] = withFindHighlight(
          [gridCol('a', (data) => (data as Row).a as ReactNode)],
          engine,
        );
        expect(column?.value?.(row as CompatRow, 0)).toBe(String(value));
      }
    }
  });

  it('recurses into grouped columns while keeping the group structure intact', () => {
    const rows: Row[] = [{ id: '1', a: 'alpha' }];
    const engine = bindEngine(rows, [{ colId: 'a', g: (row) => row.a }], 'alpha');
    const leaf = gridCol('a', (row) => (row as Row).a as ReactNode);
    const group: GridColumn<CompatRow> = { id: 'g', header: 'g', columns: [leaf] };
    const [wrappedGroup] = withFindHighlight([group], engine);
    expect(wrappedGroup?.id).toBe('g');
    expect(wrappedGroup?.columns).toHaveLength(1);
    const span = wrappedGroup?.columns?.[0]?.value?.(rows[0] as CompatRow, 0) as ReactElement;
    expect(span.type).toBe('span');
    expect(marksOf(span)).toHaveLength(1);
  });

  it('keeps React element, array, null and undefined cell output opaque', () => {
    const element = createElement('b', null, 'alpha');
    const row: Row = { id: '1', a: element };
    // The model text matches, but the rendered cell is user element output:
    // v37 FindCellRenderer never wraps opaque cellRenderer results.
    const engine = bindEngine([row], [{ colId: 'a', g: () => 'alpha' }], 'alpha');
    const [elementCol] = withFindHighlight([gridCol('a', () => element)], engine);
    expect(elementCol?.value?.(row as CompatRow, 0)).toBe(element);

    const arrayRow: Row = { id: '2', a: ['alpha'] };
    const arrayEngine = bindEngine([arrayRow], [{ colId: 'a', g: () => 'alpha' }], 'alpha');
    const [arrayCol] = withFindHighlight([gridCol('a', (r) => (r as Row).a as ReactNode)], arrayEngine);
    expect(arrayCol?.value?.(arrayRow as CompatRow, 0)).toEqual(['alpha']);

    const nullRow: Row = { id: '3', a: null };
    const nullEngine = bindEngine([nullRow], [{ colId: 'a', g: () => null }], 'alpha');
    const [nullCol] = withFindHighlight([gridCol('a', (r) => (r as Row).a as ReactNode)], nullEngine);
    expect(nullCol?.value?.(nullRow as CompatRow, 0)).toBeNull();
    expect(nullEngine.A).toBe(true);
  });

  it('keeps function and symbol cell output opaque', () => {
    const fn = (): string => 'alpha';
    const row: Row = { id: '1', a: fn };
    const engine = bindEngine([row], [{ colId: 'a', g: () => 'alpha' }], 'alpha');
    const [col] = withFindHighlight([gridCol('a', (r) => (r as Row).a as ReactNode)], engine);
    expect(col?.value?.(row as CompatRow, 0)).toBe(fn);

    const sym = Symbol('alpha');
    const symRow: Row = { id: '2', a: sym };
    const symEngine = bindEngine([symRow], [{ colId: 'a', g: () => 'alpha' }], 'alpha');
    const [symCol] = withFindHighlight([gridCol('a', (r) => (r as Row).a as ReactNode)], symEngine);
    expect(symCol?.value?.(symRow as CompatRow, 0)).toBe(sym);
  });

  it('passes a leaf column without a value function through untouched', () => {
    const engine = bindEngine([], [{ colId: 'a', g: () => null }], 'alpha');
    const valueless: GridColumn<CompatRow> = { id: 'a', header: 'a' };
    expect(withFindHighlight([valueless], engine)[0]).toBe(valueless);
  });

  it('returns the original value when the row resolves to no find node', () => {
    const rows: Row[] = [{ id: '1', a: 'alpha' }];
    const engine = bindEngine(rows, [{ colId: 'a', g: (row) => row.a }], 'alpha');
    const [col] = withFindHighlight([gridCol('a', (r) => (r as Row).a as ReactNode)], engine);
    const foreign = { id: 'ghost', a: 'alpha' };
    expect(col?.value?.(foreign as CompatRow, 0)).toBe('alpha');
  });
});
