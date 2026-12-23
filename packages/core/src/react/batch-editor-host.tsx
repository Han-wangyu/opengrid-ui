import React from 'react';
import type { CellValue } from '../engine/protocol';
import type { BatchRowPinned } from '../engine/batch-edit';
import type { BatchEditorTarget, ColumnEditor } from './types';
import { basicFocus } from './basic-keyboard';
import { CellEditor } from './cell-editor';
import { RichSelectEditor } from './rich-select';

export const pinnedOf = (rowPinned: BatchRowPinned): BatchRowPinned =>
  rowPinned === 'top' || rowPinned === 'bottom' ? rowPinned : undefined;

interface BatchEditorHostProps<T> {
  open: BatchEditorTarget<T>;
  epoch: number;
  descriptor: ColumnEditor<T> | undefined;
  label: string;
  hostRef: React.MutableRefObject<HTMLDivElement | null>;
  onHostAttach(target: BatchEditorTarget<T>, node: HTMLDivElement | null): void;
  registerCandidate(get: () => CellValue | undefined): () => void;
  onRichSave(picked: CellValue | undefined): void;
  onRichCancel(): void;
  onTextSave(text: string): void;
  onTextCancel(text: string): void;
}

// Pure render shell for the one mounted editor: a rich picker when the column
// declares one, otherwise the plain text cell editor. All value resolution and
// session staging stays in useBatchEditing; this component only forwards gestures.
export function BatchEditorHost<T>({
  open, epoch, descriptor, label, hostRef, onHostAttach,
  registerCandidate, onRichSave, onRichCancel, onTextSave, onTextCancel,
}: BatchEditorHostProps<T>) {
  return (
    <div
      ref={(node) => {
        hostRef.current = node;
        if (node) basicFocus(node);
        onHostAttach(open, node);
      }}
      key={`${open.rowPinned ?? 'body'}-${open.rowIndex}-${open.columnId}-${epoch}`}
      className="og-batch-edit-host"
    >
      {descriptor ? (
        <RichSelectEditor
          row={open.row}
          value={open.value}
          label={label}
          editor={descriptor}
          {...(open.initialText !== undefined ? { initialText: open.initialText } : {})}
          {...(open.prefetchedOptions ? { initialOptions: open.prefetchedOptions } : {})}
          registerCandidate={registerCandidate}
          save={onRichSave}
          cancel={onRichCancel}
        />
      ) : (
        <CellEditor
          label="Edit cell"
          selectOnOpen={open.initialText === undefined}
          value={open.initialText ?? String(open.value ?? '')}
          save={onTextSave}
          cancel={onTextCancel}
        />
      )}
    </div>
  );
}
