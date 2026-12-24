import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OgMenuCallbackParams, OgColumnRef } from '@opengrid-ui/core/column-menu';
import type { CompatColDef, CompatColumnMenuItemsParams, CompatGridApi, CompatGridOptions } from '../types';
import {
  createMenuDialect,
  createPostProcess,
  readPopupOptions,
} from './column-menu-dialect';
import type { CompatColumn } from './column-ref-v37';

const api = { getGridId: () => 'grid-1' } as CompatGridApi;
const column: OgColumnRef = {
  getId: () => 'a', getDef: () => ({}), isVisible: () => true,
  getPin: () => null, getWidth: () => 80, getVisibleIndex: () => 0,
};

function optionsWith(partial: Partial<CompatGridOptions>): () => CompatGridOptions {
  return () => ({ context: { ctx: 1 }, ...partial }) as CompatGridOptions;
}

describe('createMenuDialect.resolveRawItems', () => {
  const params: OgMenuCallbackParams = { column, def: {}, defaultItems: ['pinLeft'] };

  it('prefers the per-column columnMenuItems list', () => {
    const def = { columnMenuItems: ['pinRight'], mainMenuItems: ['resetColumns'] } as CompatColDef;
    const dialect = createMenuDialect(optionsWith({
      getColumnMenuItems: () => ['autoSizeAll'],
      getMainMenuItems: () => ['sortAscending'],
    }), api);
    expect(dialect.resolveRawItems({ def } as never, params)).toEqual(['pinRight']);
  });

  it('evaluates column definition callbacks with column params and preserves precedence', () => {
    const columnMenuItems = vi.fn((params: CompatColumnMenuItemsParams): string[] => [
      (params.column as CompatColumn).getColId(), 'pinRight',
    ]);
    const mainMenuItems = vi.fn((): string[] => ['resetColumns']);
    const dialect = createMenuDialect(optionsWith({
      getColumnMenuItems: () => ['autoSizeAll'],
      getMainMenuItems: () => ['sortAscending'],
    }), api);
    const def = { columnMenuItems, mainMenuItems } as CompatColDef;
    expect(dialect.resolveRawItems({ def } as never, params)).toEqual(['a', 'pinRight']);
    expect(columnMenuItems).toHaveBeenCalledOnce();
    const hostParams = columnMenuItems.mock.calls[0]![0];
    expect(hostParams).toMatchObject({
      columnGroup: null,
      defaultItems: ['pinLeft'],
      source: 'columnMenu',
      api,
      context: { ctx: 1 },
    });
    expect(hostParams).not.toHaveProperty('colDef');
    expect(mainMenuItems).not.toHaveBeenCalled();

    const legacyDef = { mainMenuItems } as CompatColDef;
    const legacyDialect = createMenuDialect(optionsWith({
      getMainMenuItems: () => ['sortAscending'],
    }), api);
    expect(legacyDialect.resolveRawItems({ def: legacyDef } as never, params)).toEqual(['resetColumns']);
    expect(mainMenuItems).toHaveBeenCalledOnce();
  });

  it('falls back to the getColumnMenuItems callback, then def.mainMenuItems, then getMainMenuItems', () => {
    const options1 = optionsWith({ getColumnMenuItems: () => ['autoSizeAll'] });
    expect(createMenuDialect(options1, api).resolveRawItems({ def: {} } as never, params))
      .toEqual(['autoSizeAll']);

    const options2 = optionsWith({ getMainMenuItems: () => ['sortAscending'] });
    const dialect2 = createMenuDialect(options2, api);
    expect(dialect2.resolveRawItems({ def: { mainMenuItems: ['resetColumns'] } } as never, params))
      .toEqual(['resetColumns']);
    expect(dialect2.resolveRawItems({ def: {} } as never, params)).toEqual(['sortAscending']);
  });

  it('treats a selected provider returning no array as an empty custom menu', () => {
    const gridColumn = vi.fn(() => undefined);
    const gridMain = vi.fn(() => [{ name: 'fallback' }]);
    const dialect = createMenuDialect(optionsWith({
      getColumnMenuItems: gridColumn,
      getMainMenuItems: gridMain,
    }), api);
    expect(dialect.resolveRawItems({ def: {} } as never, params)).toEqual([]);
    expect(gridColumn).toHaveBeenCalledOnce();
    expect(gridMain).not.toHaveBeenCalled();

    const defMain = vi.fn(() => 'not-a-list');
    const defDialect = createMenuDialect(optionsWith({ getMainMenuItems: gridMain }), api);
    expect(defDialect.resolveRawItems({ def: { mainMenuItems: defMain } } as never, params)).toEqual([]);
    expect(defMain).toHaveBeenCalledOnce();
    expect(gridMain).not.toHaveBeenCalled();
  });

  it('falls through when the provider source itself is undefined', () => {
    const getMainMenuItems = vi.fn(() => ['sortAscending']);
    const dialect = createMenuDialect(optionsWith({ getMainMenuItems }), api);
    expect(dialect.resolveRawItems({
      def: { columnMenuItems: undefined, mainMenuItems: undefined },
    } as never, params)).toEqual(['sortAscending']);
    expect(getMainMenuItems).toHaveBeenCalledOnce();
  });

  it('shapes grid column provider params without colDef and with columnGroup null', () => {
    const getColumnMenuItems = vi.fn((_params: CompatColumnMenuItemsParams): string[] => ['pinLeft']);
    const dialect = createMenuDialect(optionsWith({ getColumnMenuItems }), api);
    dialect.resolveRawItems({ def: { field: 'a' } } as never, params);
    const hostParams = getColumnMenuItems.mock.calls[0]![0];
    expect(Object.keys(hostParams).sort()).toEqual([
      'api', 'column', 'columnGroup', 'context', 'defaultItems', 'source',
    ]);
    expect(hostParams).toMatchObject({
      columnGroup: null,
      defaultItems: ['pinLeft'],
      source: 'columnMenu',
      api,
      context: { ctx: 1 },
    });
    expect(hostParams).not.toHaveProperty('colDef');
    expect((hostParams.column as CompatColumn).getColId()).toBe('a');
  });
});

describe('readPopupOptions', () => {
  beforeEach(() => {
    vi.stubGlobal('HTMLElement', class {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('applies the documented defaults', () => {
    expect(readPopupOptions({} as CompatGridOptions)).toEqual({
      buttonAlwaysVisible: true,
      headerContextMenuSuppressed: false,
      scrollLockWhenOpen: false,
      autoSizePadding: 20,
      skipHeaderOnAutoSize: false,
    });
  });

  it('honors suppressMenuHide false and the boolean suppression switches', () => {
    const popup = readPopupOptions({
      suppressMenuHide: false,
      suppressHeaderContextMenu: true,
      suppressScrollWhenPopupsAreOpen: true,
      skipHeaderOnAutoSize: true,
      autoSizePadding: 32,
    } as CompatGridOptions);
    expect(popup).toMatchObject({
      buttonAlwaysVisible: false,
      headerContextMenuSuppressed: true,
      scrollLockWhenOpen: true,
      skipHeaderOnAutoSize: true,
      autoSizePadding: 32,
    });
  });

  it('routes popupParent only for real HTMLElement values', () => {
    class ElementStub {}
    vi.stubGlobal('HTMLElement', ElementStub);
    try {
      const parent = new ElementStub();
      expect(readPopupOptions({ popupParent: parent } as CompatGridOptions).popupParent).toBe(parent);
      expect(readPopupOptions({ popupParent: 'body' } as unknown as CompatGridOptions).popupParent).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('createPostProcess', () => {
  const element = { role: 'menu' } as unknown as HTMLElement;
  const source = { role: 'button' } as unknown as HTMLElement;
  const bodySource = { tagName: 'BODY' } as unknown as HTMLElement;

  it('is a no-op without a registered callback', () => {
    expect(() => createPostProcess(optionsWith({}), api)({
      kind: 'menu', column: null, element, eventSource: null,
    })).not.toThrow();
  });

  it('mirrors the 37.0.0 envelope: exact ten keys, ePopup and event sources', () => {
    const postProcessPopup = vi.fn();
    const options = optionsWith({ postProcessPopup })();
    const process = createPostProcess(() => options, api);
    const pointer = { type: 'contextmenu' } as unknown as MouseEvent;
    const click = { type: 'click' } as unknown as MouseEvent;

    process({ kind: 'menu', column: column as never, element, eventSource: source });
    process({ kind: 'menu', column: null, element, eventSource: null, mouseEvent: pointer });
    process({ kind: 'chooser', column: null, element, eventSource: bodySource });
    options.context = { ctx: 2 };
    process({ kind: 'subMenu', column: column as never, element, eventSource: source });
    process({ kind: 'subMenu', column: column as never, element, eventSource: source, mouseEvent: click });

    const first = postProcessPopup.mock.calls[0]![0];
    expect(Object.keys(first).sort()).toEqual([
      'api', 'column', 'context', 'ePopup', 'eventSource', 'mouseEvent',
      'rowNode', 'tooltipLocation', 'tooltipPosition', 'type',
    ]);
    expect(first).toMatchObject({
      type: 'columnMenu', ePopup: element, eventSource: source, api, context: { ctx: 1 },
    });
    // Button/API menus carry no pointer event: the key stays present as null.
    expect(first.mouseEvent).toBeNull();
    expect(first.column.getColId()).toBe('a');

    const second = postProcessPopup.mock.calls[1]![0];
    expect(second.eventSource).toBeNull();
    expect(second.mouseEvent).toBe(pointer);

    // The chooser leaves mouseEvent undefined, but the key is still present.
    const third = postProcessPopup.mock.calls[2]![0];
    expect(third.type).toBe('columnChooser');
    expect(third.mouseEvent).toBeUndefined();
    expect(third.column).toBeUndefined();
    expect(Object.keys(third)).toContain('mouseEvent');
    expect(Object.keys(third)).toContain('column');
    expect(third.eventSource).toBe(bodySource);
    expect(third.ePopup).toBe(element);

    const fourth = postProcessPopup.mock.calls[3]![0];
    expect(fourth).toMatchObject({
      type: 'subMenu', ePopup: element, eventSource: source, context: { ctx: 2 }, rowNode: null,
    });
    expect(fourth.mouseEvent).toBeUndefined();
    expect(postProcessPopup.mock.calls[4]![0].mouseEvent).toBe(click);
    expect(postProcessPopup.mock.calls[4]![0].rowNode).toBeNull();

    // Tooltip-only keys are part of the shared shape even on column surfaces.
    for (const call of postProcessPopup.mock.calls) {
      const params = call[0]!;
      expect(Object.keys(params)).toEqual(expect.arrayContaining([
        'rowNode', 'tooltipLocation', 'tooltipPosition',
      ]));
      expect(params.rowNode).toBe(params.type === 'subMenu' ? null : undefined);
    }
  });
});
