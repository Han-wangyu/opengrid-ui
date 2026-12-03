import type { CellPatch, CellValue, Dataset, EditBatch } from './protocol';

export type NumericColumn = Float64Array | Int32Array;

interface Column {
  readonly data: readonly CellValue[] | NumericColumn;
  readonly edits: Map<number, CellValue>;
}

export class ColumnStore {
  readonly length: number;
  readonly schemaVersion: number;
  readonly rowIds: readonly string[] | undefined;
  private readonly slots: Map<string, number> | undefined;
  private readonly columns: Map<string, Column>;
  private numericView: { column: Column; values: Float64Array } | undefined;

  constructor({ length, columns, rowIds, schemaVersion }: Dataset) {
    if (!Number.isSafeInteger(length) || length < 0 || length > 0xffffffff) throw new Error('Invalid dataset length');
    this.length = length;
    this.schemaVersion = schemaVersion;
    this.rowIds = rowIds;
    this.slots = rowIds && new Map(rowIds.map((id, slot) => [id, slot]));
    if (rowIds && (rowIds.length !== length || this.slots?.size !== length)) {
      throw new Error('Row IDs must be unique and match the dataset length');
    }
    this.columns = new Map(Object.entries(columns).map(([id, data]) => {
      if (data.length !== length) throw new Error(`Column ${id} length does not match the dataset`);
      return [id, { data, edits: new Map<number, CellValue>() }];
    }));
  }

  id(slot: number): string {
    return this.rowIds?.[slot] ?? String(slot);
  }

  column(id: string): Column {
    const column = this.columns.get(id);
    if (!column) throw new Error(`Unknown column ${id}`);
    return column;
  }

  value(column: Column, slot: number): CellValue {
    const edit = column.edits.get(slot);
    return edit === undefined ? column.data[slot] ?? null : edit;
  }

  numericValues(column: Column, data: NumericColumn, edits: ReadonlyMap<number, number>): NumericColumn {
    if (!edits.size) return data;
    if (this.numericView?.column === column) return this.numericView.values;
    const values = this.numericView?.values ?? new Float64Array(data.length);
    values.set(data);
    for (const [slot, value] of edits) values[slot] = value;
    this.numericView = { column, values };
    return values;
  }

  private slot(rowId: string): number {
    const slot = this.slots ? this.slots.get(rowId) : Number(rowId);
    if (slot === undefined || !Number.isInteger(slot) || slot < 0 || slot >= this.length || this.id(slot) !== rowId) {
      throw new Error(`Unknown row ${rowId}`);
    }
    return slot;
  }

  apply(changes: EditBatch): CellPatch[] {
    const staged = new Map<string, Map<number, CellValue>>();
    const stage = (rowId: string, columnId: string, value: CellValue) => {
      this.column(columnId);
      const slot = this.slot(rowId);
      let rows = staged.get(columnId);
      if (!rows) staged.set(columnId, rows = new Map());
      rows.set(slot, value);
    };
    if (changes.mode === 'cells') {
      for (const { rowId, columnId, value } of changes.changes) stage(rowId, columnId, value);
    } else {
      for (const { columnId, rowIds, values } of changes.changes) {
        if (rowIds.length !== values.length) throw new Error('Column patch length mismatch');
        for (let index = 0; index < rowIds.length; index++) stage(rowIds[index]!, columnId, values[index]!);
      }
    }
    const inverse: CellPatch[] = [];
    for (const [columnId, rows] of staged) {
      const column = this.column(columnId);
      for (const [slot, value] of rows) {
        inverse.push({ rowId: this.id(slot), columnId, value: this.value(column, slot) });
        column.edits.set(slot, value);
        if (this.numericView?.column === column) {
          if (typeof value === 'number') this.numericView.values[slot] = value;
          else this.numericView = undefined;
        }
      }
    }
    return inverse;
  }
}
