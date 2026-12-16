import React, { useEffect, useMemo, type Ref } from 'react';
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
  const handle: Ref<GridHandle<CompatRow>> = (instance) => bridge.setHandle(instance);
  return <Grid {...(props as GridProps<CompatRow>)} handle={handle} />;
}
