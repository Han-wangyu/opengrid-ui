import type { ReactNode } from 'react';
import type { ProColumn, ValueOption } from './columns';

export interface MigrationDiagnostic {
  columnId: string;
  field: string;
  level: 'warning' | 'info';
  message: string;
}
export interface MigrationResult<T> {
  columns: ProColumn<T>[];
  diagnostics: MigrationDiagnostic[];
}

export interface ColumnMigration<T> {
  key?: string | number | undefined;
  field?: readonly string[] | undefined;
  title?: ReactNode;
  width?: string | number | undefined;
  align?: 'left' | 'right' | 'center' | undefined;
  fixed?: boolean | 'left' | 'right' | 'start' | 'end' | undefined;
  sorter?: unknown;
  filters?: readonly { value?: unknown; text?: ReactNode; children?: readonly unknown[] }[] | undefined;
  ellipsis?: unknown;
  editable?: boolean | undefined;
  hidden?: boolean | undefined;
  render?: ProColumn<T>['render'];
  children?: ProColumn<T>[] | undefined;
}

export const migrationFields = [
  'key', 'dataIndex', 'title', 'width', 'align', 'fixed', 'sorter', 'filters', 'ellipsis', 'children',
];

export function migrateColumn<T>(
  input: ColumnMigration<T>, index: string, source: object, diagnostics: MigrationDiagnostic[], supported: readonly string[],
): ProColumn<T> {
  const id = String(input.key ?? (input.field?.length ? input.field.join('.') : 'column-' + index));
  const warn = (field: string, message: string, level: MigrationDiagnostic['level'] = 'warning') => diagnostics.push({ columnId: id, field, level, message });
  for (const key of Object.keys(source)) {
    if (!supported.includes(key) && (source as Record<string, unknown>)[key] !== undefined) {
      warn(key, 'Configure this behavior on ProGrid or a custom renderer.');
    }
  }
  if (input.sorter !== undefined && typeof input.sorter !== 'boolean') warn('sorter', 'Sorting intent is preserved. Move the comparator to the request handler.');
  const width = typeof input.width === 'number' ? input.width : typeof input.width === 'string' && /^\d+(\.\d+)?px$/.test(input.width) ? Number.parseFloat(input.width) : undefined;
  if (input.width !== undefined && (!width || width <= 0)) warn('width', 'Set the migrated width in pixels.');
  const pin = input.fixed === true || input.fixed === 'left' || input.fixed === 'start' ? 'left'
    : input.fixed === 'right' || input.fixed === 'end' ? 'right' : undefined;
  const valueEnum: ValueOption[] = [];
  function addOptions(items: ColumnMigration<T>['filters']) {
    for (const item of items ?? []) {
      if (typeof item.value === 'string' || typeof item.value === 'number' || typeof item.value === 'boolean') {
        if (typeof item.text !== 'string') warn('filters', 'Custom filter labels were converted to plain text.', 'info');
        valueEnum.push({ value: item.value, label: typeof item.text === 'string' ? item.text : String(item.value) });
      } else {
        warn('filters', 'Use string, number, or boolean filter values.');
      }
      if (item.children?.length) {
        warn('filters', 'Nested native filters require a custom value type.');
      }
    }
  }
  addOptions(input.filters);
  return {
    id, title: input.title, ...(input.field && { field: input.field }), ...(width && width > 0 && { width }),
    ...(input.align && { align: input.align }), ...(pin && { pin }),
    ...(Boolean(input.sorter) && { sortable: true }), ...(Boolean(input.ellipsis) && { ellipsis: true }),
    ...(input.hidden !== undefined && { hidden: input.hidden }), ...(input.editable !== undefined && { editable: input.editable }),
    ...(valueEnum.length > 0 && { valueType: 'select', valueEnum, filter: true, query: true }),
    ...(input.render && { render: input.render }), ...(input.children?.length && { columns: input.children }),
  };
}
