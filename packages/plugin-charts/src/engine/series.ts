export type SparklineKind = 'line' | 'bar' | 'area';

export function numericExtent(values: readonly (number | null)[]) {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value === null || !Number.isFinite(value)) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return Number.isFinite(min) ? { min, max } : null;
}

export function sparklineGeometry(values: readonly (number | null)[], width: number, height: number, kind: SparklineKind) {
  const extent = numericExtent(values);
  if (!extent) return { line: '', area: '', bars: [] };
  const min = kind === 'line' ? extent.min : Math.min(0, extent.min);
  const max = kind === 'line' ? extent.max : Math.max(0, extent.max);
  const scaleY = (value: number) => max === min ? height / 2 : height - 2 - (value - min) / (max - min) * (height - 4);
  const baseline = scaleY(Math.max(min, Math.min(max, 0)));
  const step = width / values.length;
  const line: string[] = [];
  const area: string[] = [];
  let segment: { x: number; y: number }[] = [];
  function finish() {
    const first = segment[0];
    const last = segment[segment.length - 1];
    if (!first || !last) return;
    const points = segment.map(({ x, y }) => `${x},${y}`).join(' L');
    line.push(first === last ? `M${points} L${points}` : `M${points}`);
    area.push(`M${points} L${last.x},${baseline} L${first.x},${baseline} Z`);
    segment = [];
  }
  const bars = values.flatMap((value, index) => {
    if (value === null || !Number.isFinite(value)) { finish(); return []; }
    const x = 2 + (width - 4) * (values.length === 1 ? .5 : index / (values.length - 1));
    const y = scaleY(value);
    segment.push({ x, y });
    const barHeight = value === 0 ? 0 : Math.max(1, Math.abs(y - baseline));
    return [{ x: step * index + step * .15, y: Math.min(y, baseline), width: step * .7, height: barHeight, negative: value < 0 }];
  });
  finish();
  return { line: line.join(' '), area: area.join(' '), bars };
}
