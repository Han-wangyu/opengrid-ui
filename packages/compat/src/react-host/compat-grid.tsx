import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer } from 'react';
import { Grid, type GridHandle, type GridProps } from '@opengrid-ui/core';
import {
  useCompatMenuBridge,
  type CompatMenuBridge,
} from '@opengrid-ui/compat/column-menu';
import type { BatchController } from '../batch/batch-controller';
import type { FindController } from '../find/find-controller';
import { buildFindModel } from '../find/find-model';
import { normalizeOptions } from '../options/normalize';
import type { RowEditBridge } from '../row-edit/row-edit-controller';
import type { CompatGridApi, CompatGridOptions, CompatRow } from '../types';

export interface CompatGridBridge extends CompatMenuBridge {
  setHandle(handle: GridHandle<CompatRow> | null): void;
  // Carries the optional batch controller without a seventh mount position.
  batch?: BatchController | undefined;
  // Full-row editing session/presenter, attached only under editType:'fullRow'.
  rowEdit?: RowEditBridge | undefined;
}

export function CompatGrid(
  {
    options,
    bridge,
    api,
    find,
  }: {
    options: CompatGridOptions;
    bridge: CompatGridBridge;
    api: CompatGridApi;
    // Explicit |undefined: mount paths forward the optional positional arg as
    // an object property, which exactOptionalPropertyTypes otherwise rejects.
    find?: FindController<CompatRow> | undefined;
  },
) {
  // React 17 has no useSyncExternalStore; the reducer-plus-subscription shim
  // behaves equivalently for a number-only version snapshot. Every engine bump
  // (refresh, next/previous, goTo) re-renders highlighted cells.
  const [, forceRender] = useReducer((n: number) => n + 1, 0);
  const liveOptions = find?.liveOptions ?? options;
  // Read during render so a forceRender after an engine bump observes the new
  // version; it is an explicit props memo dependency so highlight re-renders
  // do not rely on <Grid> staying non-memoized forever.
  const findVersion = find?.getVersion() ?? 0;
  const batch = bridge.batch;
  const batchVersion = batch?.session.getVersion() ?? 0;
  const rowEdit = bridge.rowEdit ?? null;
  const rowEditVersion = rowEdit?.session.getVersion() ?? 0;
  const hook = useCompatMenuBridge(bridge, forceRender, Boolean(liveOptions.rowNumbers));
  const { project, version } = hook;
  useLayoutEffect(() => {
    const unsubscribeFind = find ? find.subscribe(forceRender) : null;
    const unsubscribeBatch = batch ? batch.session.subscribe(forceRender) : null;
    const unsubscribeRowEdit = rowEdit ? rowEdit.session.subscribe(forceRender) : null;
    // A bump landing between the render-phase snapshots above and these
    // subscriptions would be missed by the listeners; re-sync in that case.
    if ((find && (find.getVersion() !== findVersion || find.liveOptions !== liveOptions))
      || (batch && batch.session.getVersion() !== batchVersion)
      || (rowEdit && rowEdit.session.getVersion() !== rowEditVersion)) {
      forceRender();
    }
    return () => {
      unsubscribeFind?.();
      unsubscribeBatch?.();
      unsubscribeRowEdit?.();
    };
  }, [find, batch, rowEdit]);
  const props = useMemo(
    () => normalizeOptions(liveOptions, api, find?.engine ?? null, batch ?? null, rowEdit, project,
      bridge.columnIds),
    [liveOptions, api, find, findVersion, batch, batchVersion, rowEdit, rowEditVersion,
      project, version, bridge.columnIds],
  );
  hook.applyWidths(props);
  // The model depends only on option identity, not find version: navigation
  // bumps must not rebuild columns or re-run the (sameModel-guarded) bind.
  // The live context accessor mirrors FindController's own builds so a render
  // rebind can never replace dynamic context resolution with a static closure.
  const model = useMemo(
    () => (find ? buildFindModel(
      liveOptions,
      api,
      () => find.liveOptions.context,
      bridge.columnIds,
      id => bridge.state?.getHidden().has(id),
      false,
    ) : null),
    [liveOptions, api, find, bridge.columnIds],
  );
  // Bind after the subscription effect so the first bind's version bump is
  // observed, and after commit so the handle exists for active-match scrolling.
  // The engine's sameModel guard makes repeated binds cheap and
  // refresh(maintainActive) preserves the active match on search-only changes.
  useLayoutEffect(() => {
    if (find && model) find.engine.bindModel(model);
  }, [find, model]);
  useEffect(() => () => bridge.setHandle(null), [bridge]);
  // Stable ref identity: an inline function recreated per render would force
  // ref(null) -> ref(instance) churn on every re-render of the grid.
  const handle = useCallback(
    (instance: GridHandle<CompatRow> | null) => bridge.setHandle(instance),
    [bridge],
  );
  return hook.render(
    <Grid {...(props as GridProps<CompatRow>)} handle={handle} />,
  );
}
