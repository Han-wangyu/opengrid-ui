import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer } from 'react';
import { Grid, type GridHandle, type GridProps } from '@opengrid-ui/core';
import type { FindController } from '../find/find-controller';
import { buildFindModel } from '../find/find-model';
import { normalizeOptions } from '../options/normalize';
import type { CompatGridApi, CompatGridOptions, CompatRow } from '../types';

export interface CompatGridBridge {
  setHandle(handle: GridHandle<CompatRow> | null): void;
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
  useLayoutEffect(() => {
    if (!find) return;
    const unsubscribe = find.subscribe(() => forceRender());
    // A commit landing between the render-phase snapshot above and this
    // subscription would be missed by the listener; re-sync in that case.
    if (find.getVersion() !== findVersion || find.liveOptions !== liveOptions) {
      forceRender();
    }
    return unsubscribe;
  }, [find]);
  const props = useMemo(
    () => normalizeOptions(liveOptions, api, find?.engine ?? null),
    [liveOptions, api, find, findVersion],
  );
  // The model depends only on option identity, not find version: navigation
  // bumps must not rebuild columns or re-run the (sameModel-guarded) bind.
  // The live context accessor mirrors FindController's own builds so a render
  // rebind can never replace dynamic context resolution with a static closure.
  const model = useMemo(
    () => (find ? buildFindModel(liveOptions, api, () => find.liveOptions.context) : null),
    [liveOptions, api, find],
  );
  // Bind after the subscription effect so the first bind's version bump is
  // observed, and after commit so the handle exists for active-match scrolling.
  // The engine's sameModel guard makes repeated binds cheap and
  // refresh(maintainActive) preserves the active match on search-only changes.
  useLayoutEffect(() => {
    if (find && model) find.bindModel(model);
  }, [find, model]);
  useEffect(() => () => bridge.setHandle(null), [bridge]);
  // Stable ref identity: an inline function recreated per render would force
  // ref(null) -> ref(instance) churn on every re-render of the grid.
  const handle = useCallback(
    (instance: GridHandle<CompatRow> | null) => bridge.setHandle(instance),
    [bridge],
  );
  return <Grid {...(props as GridProps<CompatRow>)} handle={handle} />;
}
