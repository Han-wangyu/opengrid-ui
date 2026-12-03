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

export interface ColumnBox {
  id: string;
  width: number;
  pin: 'left' | 'right' | null;
  start: number;
  index: number;
}

export function layoutColumns(columns: readonly Pick<ColumnBox, 'id' | 'width' | 'pin'>[]) {
  let total = 0;
  let leftWidth = 0;
  let rightWidth = 0;
  const boxes = columns.map((column, index): ColumnBox => {
    const start = total;
    total += column.width;
    if (column.pin === 'left') leftWidth += column.width;
    if (column.pin === 'right') rightWidth += column.width;
    return { ...column, start, index };
  });
  return { boxes, total, leftWidth, rightWidth };
}

export function columnWindow(layout: ReturnType<typeof layoutColumns>, scrollLeft: number, viewport: number, overscan: number) {
  const from = scrollLeft + layout.leftWidth - overscan;
  const to = scrollLeft + viewport - layout.rightWidth + overscan;
  const rightStart = layout.total - layout.rightWidth;
  const pinnedRight = scrollLeft + Math.max(layout.leftWidth, viewport - layout.rightWidth);
  return layout.boxes.flatMap(box => {
    if (box.pin === 'left') return [{ ...box, start: box.start + scrollLeft }];
    if (box.pin === 'right') return [{ ...box, start: box.start - rightStart + pinnedRight }];
    return box.start + box.width > from && box.start < to ? [box] : [];
  });
}

export function columnAt(layout: ReturnType<typeof layoutColumns>, scrollLeft: number, viewport: number, x: number) {
  if (x < 0 || x >= viewport) return undefined;
  const rightEdge = Math.max(layout.leftWidth, viewport - layout.rightWidth);
  const pin = x < layout.leftWidth ? 'left' : x >= rightEdge ? 'right' : null;
  const offset = pin === 'left' ? x : pin === 'right' ? layout.total - layout.rightWidth + x - rightEdge : scrollLeft + x;
  let start = 0;
  let end = layout.boxes.length;
  while (start < end) {
    const index = (start + end) >>> 1;
    const box = layout.boxes[index]!;
    if (offset < box.start) end = index;
    else if (offset >= box.start + box.width) start = index + 1;
    else return box.pin === pin ? { id: box.id, offset } : undefined;
  }
  return undefined;
}
