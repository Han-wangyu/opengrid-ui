import React from 'react';
import { sparklineGeometry } from '../engine/series';
import type { SparklineKind } from '../engine/series';

export function Sparkline({ values, kind = 'line', label, width = 104, height = 28, color = 'var(--og-primary, #305fd2)', negativeColor = '#bb4556' }: {
  values: readonly (number | null)[];
  kind?: SparklineKind;
  label: string;
  width?: number;
  height?: number;
  color?: string;
  negativeColor?: string;
}) {
  const geometry = sparklineGeometry(values, width, height, kind);
  return <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label}>
    {kind === 'bar' ? geometry.bars.map((bar, index) => <rect key={index} x={bar.x} y={bar.y} width={bar.width} height={bar.height}
      fill={bar.negative ? negativeColor : color} />) : <>
      {kind === 'area' && <path d={geometry.area} fill={color} opacity={0.16} />}
      <path d={geometry.line} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </>}
  </svg>;
}
