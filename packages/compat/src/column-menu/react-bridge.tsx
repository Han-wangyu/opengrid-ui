import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  OgPopupLayer,
  type OgColumnMenuFeature,
  type OgColumnStateStore,
} from '@opengrid-ui/core/column-menu';
import {
  ROW_NUMBER_COLUMN_ID,
  type ColumnWidthInteraction,
  type GridColumn,
} from '@opengrid-ui/core';
import { applyCompatMenu, type CompatMenuProjection } from './menu-props';
import type { ColumnIdSession } from '../options/column-id';

export interface CompatMenuBridge {
  state?: OgColumnStateStore | undefined;
  menu?: OgColumnMenuFeature | undefined;
  columnIds?: ColumnIdSession | undefined;
}

export interface CompatMenuWidthProps {
  columnWidths: Record<string, number>;
  onColumnWidthsChange(widths: Record<string, number>, interaction: ColumnWidthInteraction): void;
}

export interface CompatMenuHook {
  readonly state: OgColumnStateStore | null;
  readonly menu: OgColumnMenuFeature | null;
  readonly version: number;
  project<T>(columns: GridColumn<T>[]): CompatMenuProjection<T>;
  applyWidths(props: { columnWidths?: Record<string, number>; onColumnWidthsChange?: unknown }): void;
  render(child: ReactNode): ReactElement;
}

// React 17-safe subscription shim plus popup-layer wiring. Synthetic column
// widths (row numbers) stay local; user columns route through the store.
export function useCompatMenuBridge(
  bridge: CompatMenuBridge,
  forceRender: () => void,
  rowNumbersVisible = false,
): CompatMenuHook {
  const state = bridge.state ?? null;
  const version = state?.getVersion() ?? 0;
  const menu = bridge.menu ?? null;
  const [extraWidths, setExtraWidths] = useState<Record<string, number>>({});
  const rootRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (rowNumbersVisible || !Object.prototype.hasOwnProperty.call(extraWidths, ROW_NUMBER_COLUMN_ID)) return;
    setExtraWidths(prev => {
      const next = { ...prev };
      delete next[ROW_NUMBER_COLUMN_ID];
      return next;
    });
  }, [extraWidths, rowNumbersVisible]);
  useLayoutEffect(() => {
    const unsubscribeColumns = state ? state.subscribe(forceRender) : null;
    // A bump landing between the render-phase snapshot and the subscription
    // would be missed by the listener; re-sync in that case.
    if (state && state.getVersion() !== version) forceRender();
    return () => {
      unsubscribeColumns?.();
    };
  }, [state, version, forceRender]);
  useEffect(() => {
    menu?.attachRoot(rootRef.current);
    return () => menu?.attachRoot(null);
  }, [menu]);
  const widths: CompatMenuWidthProps | null = state
    ? {
      columnWidths: { ...extraWidths, ...state.getWidths() },
      onColumnWidthsChange: (next, interaction) => {
        const userEntries: Array<{ key: string; newWidth: number }> = [];
        const extra: Record<string, number> = {};
        for (const [key, newWidth] of Object.entries(next)) {
          if (state.getSeed(key)) userEntries.push({ key, newWidth });
          else extra[key] = newWidth;
        }
        setExtraWidths(extra);
        const entries = interaction
          ? userEntries.filter(entry => entry.key === interaction.id)
          : userEntries;
        state.setColumnWidths(
          entries,
          interaction ? 'uiColumnResized' : 'ui',
          false,
          interaction?.finished ?? true,
          interaction ? [] : null,
        );
      },
    }
    : null;
  const getCloseSurfaces = useCallback(() => menu?.getCloseSurfaces() ?? [], [menu]);
  const layer = menu
    ? (
      <OgPopupLayer
        controller={menu.popup}
        popupParent={menu.getPopupParent()}
        onClose={menu.dismissPopup}
        getCloseSurfaces={getCloseSurfaces}
        getPositionParent={menu.getPositionParent}
      />
    )
    : null;
  const render = (child: ReactNode): ReactElement => (
    <>
      <div ref={rootRef} style={{ display: 'contents' }}>
        {child}
      </div>
      {layer}
    </>
  );
  return {
    state,
    menu,
    version,
    project: useCallback(columns => applyCompatMenu(columns, menu), [menu]),
    applyWidths: (props) => {
      if (widths) Object.assign(props, widths);
    },
    render,
  };
}
