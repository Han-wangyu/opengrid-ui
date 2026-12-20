import type { OgLeafSeed } from './column-seed';

export interface OgMeasureInput {
  root: HTMLElement;
  ids: readonly string[];
  getSeed(id: string): OgLeafSeed | undefined;
  // Padding added around measured text; hosts default to 20px.
  padding: number;
  skipHeader: boolean;
}

function headerSelector(id: string): string {
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/\\/g, '\\\\');
  return `[data-og-col-id="${escaped}"]`;
}

// Canvas-based content measurement for auto-size. Returns undefined where no
// 2D context exists (non-DOM hosts) so callers keep the current widths.
export function measureColumnWidths(
  input: OgMeasureInput,
): Record<string, number> | undefined {
  const { root, ids, getSeed, padding, skipHeader } = input;
  if (typeof document === 'undefined') return undefined;
  const context = document.createElement('canvas').getContext('2d');
  if (!context) return undefined;
  const sample = root.querySelector('.og-cell');
  context.font = sample ? getComputedStyle(sample).font : '14px sans-serif';
  const result: Record<string, number> = {};
  for (const id of ids) {
    const seed = getSeed(id);
    if (!seed) continue;
    let max = 0;
    if (!skipHeader) {
      max = context.measureText(String(seed.label ?? id)).width;
    }
    const cells = root.querySelectorAll(`${headerSelector(id)}:not(.og-header-cell)`);
    const limit = Math.min(cells.length, 50);
    for (let i = 0; i < limit; i += 1) {
      max = Math.max(max, context.measureText(cells[i]!.textContent ?? '').width);
    }
    result[id] = Math.ceil(max + padding);
  }
  return result;
}
