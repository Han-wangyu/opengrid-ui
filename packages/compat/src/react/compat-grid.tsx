import React, { useEffect, useMemo, type Ref } from 'react';
import { Grid, type GridHandle, type GridProps } from '@opengrid-ui/core';
import { normalizeOptions } from '../options/normalize';
import type { CompatGridOptions, CompatRow } from '../types';

export interface CompatGridBridge {
  setHandle(handle: GridHandle<CompatRow> | null): void;
}

export function CompatGrid({ options, bridge }: { options: CompatGridOptions; bridge: CompatGridBridge }) {
  const props = useMemo(() => normalizeOptions(options), [options]);
  useEffect(() => () => bridge.setHandle(null), [bridge]);
  const handle: Ref<GridHandle<CompatRow>> = (instance) => bridge.setHandle(instance);
  return <Grid {...(props as GridProps<CompatRow>)} handle={handle} />;
}
