import React, { forwardRef } from 'react';
import type { CellValue } from '../engine/protocol';
import { optionLabel } from './rich-select-logic';

interface RichSelectListProps {
  listId: string;
  label: string;
  plain: boolean;
  options: readonly CellValue[];
  highlight: number;
  value: CellValue | undefined;
  itemHeight: number;
  maxHeight: number;
  sliceStart: number;
  sliceEnd: number;
  onScroll(scrollTop: number): void;
  onPick(option: CellValue): void;
}

interface OptionRow {
  option: CellValue;
  index: number;
}

// Virtualized picker list. A highlight scrolled outside the viewport is not
// rendered or announced: the parent gates the highlight index to rows that
// have visible pixels, matching the reference's active-descendant rule.
export const RichSelectList = forwardRef<HTMLDivElement, RichSelectListProps>(function RichSelectList({
  listId, label, plain, options, highlight, value, itemHeight, maxHeight,
  sliceStart, sliceEnd, onScroll, onPick,
}, ref) {
  const rows: OptionRow[] = plain
    ? options.map((option, index) => ({ option, index }))
    : options.slice(sliceStart, sliceEnd)
      .map((option, offset) => ({ option, index: sliceStart + offset }));

  const renderRow = ({ option, index }: OptionRow) => (
    <div
      key={index}
      id={`${listId}-${index}`}
      role="option"
      className={['og-rich-option', index === highlight ? 'og-rich-option-highlight' : ''].filter(Boolean).join(' ')}
      style={plain ? { height: itemHeight } : { height: itemHeight, top: index * itemHeight }}
      aria-posinset={index + 1}
      aria-setsize={options.length}
      // The reference's selectValue() early-returns for a null/undefined seed,
      // so the null option never carries aria-selected even when it is parked
      // as the active (highlighted) row.
      aria-selected={value != null && option === value}
      onPointerDown={event => { event.preventDefault(); event.stopPropagation(); onPick(option); }}
    >
      {optionLabel(option)}
    </div>
  );

  return (
    <div
      ref={ref}
      id={listId}
      role={options.length > 0 ? 'listbox' : 'presentation'}
      aria-label={label}
      // The scrollable container must never receive Tab focus: it has no key
      // handler of its own, so landing focus there would trap the editor.
      tabIndex={-1}
      className={plain ? 'og-rich-list' : 'og-rich-list og-rich-list-virtual'}
      style={{
        maxHeight: options.length > 0 ? maxHeight : 0,
        height: options.length > 0 ? Math.min(maxHeight, options.length * itemHeight) : 0,
      }}
      onScroll={event => onScroll(event.currentTarget.scrollTop)}
    >
      <div className="og-rich-list-spacer" style={{ height: options.length * itemHeight }}>
        {rows.map(renderRow)}
      </div>
    </div>
  );
});
