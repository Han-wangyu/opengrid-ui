export const MAX_SCROLL_HEIGHT = 8_000_000;

export interface RowWindow {
  start: number;
  end: number;
  height: number;
  top: number;
}

export function rowWindow(length: number, rowHeight: number, viewport: number, scrollTop: number, overscan: number): RowWindow {
  const logicalHeight = length * rowHeight;
  const height = Math.min(logicalHeight, MAX_SCROLL_HEIGHT);
  const travel = Math.max(0, height - viewport);
  const logicalTravel = Math.max(0, logicalHeight - viewport);
  const physical = Math.max(0, Math.min(travel, scrollTop));
  const logical = travel > 0 ? (physical / travel) * logicalTravel : 0;
  const start = Math.max(0, Math.floor(logical / rowHeight) - overscan);
  const end = Math.min(length, Math.ceil((logical + viewport) / rowHeight) + overscan);
  return { start, end, height, top: physical - (logical - start * rowHeight) };
}

export function physicalRowOffset(index: number, length: number, rowHeight: number, viewport: number): number {
  const height = length * rowHeight;
  const travel = Math.max(0, height - viewport);
  if (travel === 0) return 0;
  return (Math.min(travel, Math.max(0, index * rowHeight)) / travel) *
    Math.max(0, Math.min(height, MAX_SCROLL_HEIGHT) - viewport);
}

export type RevealTarget = [
  number | null,
  (string | undefined)?,
  (number | undefined)?,
  (number | undefined)?,
];

export function revealRowOffset(
  start: number, end: number, height: number, viewport: number, scrollTop: number,
  position?: number,
): number {
  const travel = Math.min(height, MAX_SCROLL_HEIGHT) - viewport;
  if (travel <= 0) return scrollTop;
  const scale = (height - viewport) / travel;
  const target = position === undefined ? undefined
    : start + (end - viewport - start) * position;
  if (target !== undefined) return Math.round(target / scale);
  const logical = Math.min(travel, scrollTop) * scale;
  // A tall row can fill the viewport at any offset between its two edges.
  const leading = Math.min(start, end - viewport);
  const trailing = Math.max(start, end - viewport);
  // Round in the direction of travel so pixel rounding clears the edge.
  if (logical < leading) return Math.min(travel, Math.ceil(leading / scale));
  if (logical > trailing) return Math.max(0, Math.floor(trailing / scale));
  return scrollTop;
}

export interface ColumnBox {
  id: string;
  width: number;
  pin: 'left' | 'right' | null;
  start: number;
  index: number;
}

// Columns arrive in pane order: pinned left, center, pinned right.
export function layoutColumns(columns: readonly Pick<ColumnBox, 'id' | 'width' | 'pin'>[]) {
  let total = 0;
  let left = 0;
  let right = 0;
  let lc = 0;
  let rc = 0;
  const boxes = columns.map((column, index): ColumnBox => {
    const start = total;
    total += column.width;
    if (column.pin === 'left') {
      left += column.width;
      lc++;
    }
    if (column.pin === 'right') {
      right += column.width;
      rc++;
    }
    return { ...column, start, index };
  });
  return { boxes, total, left, right, lc, ce: boxes.length - rc };
}

export function columnWindow(layout: ReturnType<typeof layoutColumns>, scrollLeft: number, viewport: number, overscan: number) {
  const { boxes, lc, ce } = layout;
  const from = scrollLeft + layout.left - overscan;
  const to = scrollLeft + viewport - layout.right + overscan;
  let start = lc;
  let end = ce;
  while (start < end) {
    const index = (start + end) >>> 1;
    const box = boxes[index]!;
    if (box.start + box.width <= from) start = index + 1;
    else end = index;
  }

  const visible: ColumnBox[] = [];
  for (let index = 0; index < lc; index++) {
    const box = boxes[index]!;
    visible.push({ ...box, start: box.start + scrollLeft });
  }
  for (let index = start; index < ce; index++) {
    const box = boxes[index]!;
    if (box.start >= to) break;
    visible.push(box);
  }
  const rightStart = layout.total - layout.right;
  const pinnedRight = scrollLeft + Math.max(layout.left, viewport - layout.right);
  for (let index = ce; index < boxes.length; index++) {
    const box = boxes[index]!;
    visible.push({ ...box, start: box.start - rightStart + pinnedRight });
  }
  return visible;
}

export function columnAt(layout: ReturnType<typeof layoutColumns>, scrollLeft: number, viewport: number, x: number) {
  if (x < 0 || x >= viewport) return undefined;
  const rightEdge = Math.max(layout.left, viewport - layout.right);
  const pin = x < layout.left ? 'left' : x >= rightEdge ? 'right' : null;
  const offset = pin === 'left' ? x : pin === 'right' ? layout.total - layout.right + x - rightEdge : scrollLeft + x;
  let start = 0;
  let end = layout.boxes.length;
  while (start < end) {
    const index = (start + end) >>> 1;
    const box = layout.boxes[index]!;
    if (offset < box.start) end = index;
    else if (offset >= box.start + box.width) start = index + 1;
    else return box.pin === pin ? { id: box.id, offset, index: box.index } : undefined;
  }
  return undefined;
}

// Selects the column that hosts the row-move grip. A synthetic leading
// column (the row-numbers column) owns the left-pinned lane but must never
// host the grip, so its id is excluded: with a left-pinned data column that
// column wins directly, otherwise the first center column intersecting the
// viewport is chosen, with a geometric fallback for an empty window and a
// last-resort data column for grids whose data columns are all right-pinned.
export function leadingColumnIndex(
  layout: ReturnType<typeof layoutColumns>,
  windowed: readonly ColumnBox[],
  scrollLeft: number,
  viewportWidth: number,
  excludedId: string,
): number | undefined {
  const firstDataBox = layout.boxes.find(box => box.id !== excludedId);
  if (firstDataBox?.pin === 'left') return firstDataBox.index;
  return windowed.find(box => box.id !== excludedId
      && box.start >= scrollLeft + layout.left
      && box.start < scrollLeft + viewportWidth - layout.right)?.index
    ?? columnAt(layout, scrollLeft, viewportWidth, layout.left)?.index
    ?? firstDataBox?.index;
}

export function revealQueue<T extends { scrollToRow(...args: RevealTarget): void }>() {
  let current: T | null = null;
  let pending: RevealTarget[] = [];
  const reveal = (...args: RevealTarget): void => {
    if (current) current.scrollToRow(...args);
    else pending.push(args);
  };
  return [reveal, () => current, (instance: T | null): void => {
    current = instance;
    if (instance && pending.length) {
      pending.forEach(args => instance.scrollToRow(...args));
      pending = [];
    }
  }] as const;
}
