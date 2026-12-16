import React, { useCallback, useEffect, useMemo } from 'react';
import { Grid, type GridHandle, type GridProps } from '@opengrid-ui/core';
import { normalizeOptions } from '../options/normalize';
import type { CompatGridApi, CompatGridOptions, CompatRow } from '../types';

export interface CompatGridBridge {
  setHandle(handle: GridHandle<CompatRow> | null): void;
}

export function CompatGrid(
  { options, bridge, api }: { options: CompatGridOptions; bridge: CompatGridBridge; api: CompatGridApi },
) {
  const props = useMemo(() => normalizeOptions(options, api), [options, api]);
  useEffect(() => () => bridge.setHandle(null), [bridge]);
  // Stable ref identity: an inline function recreated per render would force
  // ref(null) -> ref(instance) churn on every re-render of the grid.
  const handle = useCallback(
    (instance: GridHandle<CompatRow> | null) => bridge.setHandle(instance),
    [bridge],
  );
  return <Grid {...(props as GridProps<CompatRow>)} handle={handle} />;
}
