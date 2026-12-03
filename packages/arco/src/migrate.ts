import type { TableColumnProps } from '@arco-design/web-react';
import { migrateColumn, migrationFields } from '@opengrid-ui/pro';
import type { MigrationDiagnostic, MigrationResult, ProColumn } from '@opengrid-ui/pro';

const supported = [...migrationFields, 'render', 'placeholder', 'editable'];

export function fromArcoColumns<T>(source: readonly TableColumnProps<T>[]): MigrationResult<T> {
  const diagnostics: MigrationDiagnostic[] = [];
  function convert(column: TableColumnProps<T>, index: string): ProColumn<T> {
    const field = column.dataIndex?.replace(/\[(\d+)\]/g, '.$1').split('.');
    return migrateColumn({
      ...column,
      field,
      render: column.render ?? (column.placeholder === undefined
        ? undefined : value => value == null ? column.placeholder : String(value)),
      children: column.children?.map((child, childIndex) => convert(child, `${index}.${childIndex}`)),
    }, index, column, diagnostics, supported);
  }
  return { columns: source.map((column, index) => convert(column, String(index))), diagnostics };
}
