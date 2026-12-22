import { describe, expect, it } from 'vitest';
import type { CompatGridApi, CompatGridOptions, CompatRow } from '../types';
import { assertModelIdResolution, resolveGetRowId } from './normalize';

const api = { getGridId: () => 'grid-test' } as CompatGridApi;
const MODEL_KEYS = ['pinnedTopRowData', 'pinnedBottomRowData', 'rowData'] as const;

const validate = (options: CompatGridOptions, keys: readonly string[], api: CompatGridApi) =>
  assertModelIdResolution(() => options, keys, api);

describe('assertModelIdResolution', () => {
  it('stays silent when getRowId is undefined even with non-empty containers', () => {
    const options: CompatGridOptions = { rowData: [{ id: 'r1' }] };
    expect(() => validate(options, MODEL_KEYS, api)).not.toThrow();
  });

  it('throws the null-check message for null with a non-empty body container', () => {
    const options = { rowData: [{ id: 'r1' }], getRowId: null } as unknown as CompatGridOptions;
    expect(() => validate(options, MODEL_KEYS, api))
      .toThrow(TypeError('getRowId is not a function'));
  });

  it.each([
    ['null', null],
    ['empty string', ''],
    ['false', false],
    ['zero', 0],
    ['NaN', Number.NaN],
  ] as const)('throws the not-a-function message for falsy %s with a non-empty container', (_label, value) => {
    const options = { rowData: [{ id: 'r1' }], getRowId: value } as unknown as CompatGridOptions;
    expect(() => validate(options, MODEL_KEYS, api))
      .toThrow(TypeError('getRowId is not a function'));
  });

  it.each([
    ['number', 42],
    ['non-empty string', 'id'],
    ['object', { id: 'r1' }],
    ['array', ['r1']],
  ] as const)('throws the generic callback message for a truthy %s value', (_label, value) => {
    const options = { rowData: [{ id: 'r1' }], getRowId: value } as unknown as CompatGridOptions;
    expect(() => validate(options, MODEL_KEYS, api))
      .toThrow(TypeError('callback is not a function'));
  });

  it('stays silent for null when every committed container is empty or absent', () => {
    const options = {
      rowData: [],
      pinnedTopRowData: null,
      pinnedBottomRowData: undefined,
      getRowId: null,
    } as unknown as CompatGridOptions;
    expect(() => validate(options, MODEL_KEYS, api)).not.toThrow();
  });

  it('ignores columnDefs-only commits: column rebuilds create no row nodes', () => {
    const options = {
      columnDefs: [{ field: 'name' }, { field: 'city' }],
      getRowId: null,
    } as unknown as CompatGridOptions;
    expect(() => validate(options, ['columnDefs'], api)).not.toThrow();
    // A mixed commit still fails on its non-empty row container.
    const mixed = {
      columnDefs: [{ field: 'name' }],
      rowData: [{ id: 'r1' }],
      getRowId: null,
    } as unknown as CompatGridOptions;
    expect(() => validate(mixed, ['columnDefs', 'rowData'], api))
      .toThrow('getRowId is not a function');
  });

  it('fails on a non-empty pinned-only commit even with an empty body', () => {
    const options = {
      rowData: [],
      pinnedTopRowData: [{ id: 'pt1' }],
      getRowId: null,
    } as unknown as CompatGridOptions;
    expect(() => validate(options, MODEL_KEYS, api))
      .toThrow('getRowId is not a function');
  });

  it('propagates a throwing user callback verbatim and visits every row', () => {
    const seen: Array<{ rowPinned: 'top' | 'bottom' | null | undefined; level: number }> = [];
    const options: CompatGridOptions = {
      rowData: [{ id: 'r1' }, { id: 'r2' }],
      pinnedBottomRowData: [{ id: 'pb1' }],
      context: { tenant: 'acme' },
      getRowId: (params) => {
        seen.push({ rowPinned: params.rowPinned, level: params.level });
        throw new Error('boom-id');
      },
    };
    expect(() => validate(options, MODEL_KEYS, api)).toThrow('boom-id');
    expect(seen[0]).toEqual({ rowPinned: 'bottom', level: 0 });
  });

  it('passes the v37 params shape and ignores input key order', () => {
    const calls: Array<{ data: CompatRow; rowPinned: 'top' | 'bottom' | null | undefined; parentKeys: string[] | undefined }> = [];
    const top = { id: 'pt1' };
    const bottom = { id: 'pb1' };
    const body = { id: 'r1' };
    const options: CompatGridOptions = {
      rowData: [body],
      pinnedTopRowData: [top],
      pinnedBottomRowData: [bottom],
      getRowId: (params) => {
        calls.push({ data: params.data, rowPinned: params.rowPinned, parentKeys: params.parentKeys });
        return String(params.data.id);
      },
    };
    validate(options, ['rowData', 'pinnedBottomRowData', 'pinnedTopRowData'], api);
    expect(calls.map((call) => call.data)).toEqual([top, bottom, body]);
    expect(calls.map((call) => call.rowPinned)).toEqual(['top', 'bottom', undefined]);
    expect(calls.every((call) => call.parentKeys === undefined)).toBe(true);
  });

  it('reads a replacement getRowId and context for later rows and containers', () => {
    const calls: string[] = [];
    const replacement: NonNullable<CompatGridOptions['getRowId']> = (params) => {
      calls.push(`new:${String(params.data.id)}:${String(params.context)}`);
      return String(params.data.id);
    };
    const original: NonNullable<CompatGridOptions['getRowId']> = (params) => {
      calls.push(`old:${String(params.data.id)}:${String(params.context)}`);
      if (params.data.id === 'top') {
        current = { ...current, getRowId: replacement, context: 'live' };
      }
      return String(params.data.id);
    };
    let current: CompatGridOptions = {
      pinnedTopRowData: [{ id: 'top' }],
      rowData: [{ id: 'center' }],
      getRowId: original,
      context: 'initial',
    };

    assertModelIdResolution(() => current, MODEL_KEYS, api);
    expect(calls).toEqual(['old:top:initial', 'new:center:live']);
  });

  it('stops validation when a callback removes getRowId', () => {
    const seen: string[] = [];
    let current: CompatGridOptions = {
      pinnedTopRowData: [{ id: 'top' }],
      rowData: [{ id: 'center' }],
      getRowId: (params) => {
        seen.push(String(params.data.id));
        if (params.data.id === 'top') {
          current = { ...current, getRowId: undefined } as unknown as CompatGridOptions;
        }
        return String(params.data.id);
      },
    };

    expect(() => assertModelIdResolution(() => current, MODEL_KEYS, api)).not.toThrow();
    expect(seen).toEqual(['top']);
  });
});

describe('resolveGetRowId render fallback', () => {
  it('uses positional keys for a non-function option instead of crashing render', () => {
    const nullish = resolveGetRowId({ getRowId: null } as unknown as CompatGridOptions, api);
    expect(nullish({ id: 'r1' }, 7)).toBe(7);
    const numeric = resolveGetRowId({ getRowId: 42 } as unknown as CompatGridOptions, api);
    expect(numeric({ id: 'r1' }, 3)).toBe(3);
  });

  it('keeps delegating to a functional option', () => {
    const resolver = resolveGetRowId({
      getRowId: ({ data }) => `id:${String(data.id)}`,
    } as CompatGridOptions, api);
    expect(resolver({ id: 'r1' }, 0)).toBe('id:r1');
  });
});
