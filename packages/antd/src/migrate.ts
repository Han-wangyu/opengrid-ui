import { isValidElement } from 'react';
import type { ReactNode } from 'react';
import type { ColumnGroupType, ColumnType } from 'antd/es/table/interface';
import { migrateColumn, migrationFields } from '@opengrid-ui/pro';
import type { MigrationDiagnostic, MigrationResult, ProColumn } from '@opengrid-ui/pro';

const supported = [...migrationFields, 'render', 'hidden'];

export function fromAntdColumns<T>(source: readonly (ColumnGroupType<T> | ColumnType<T>)[]): MigrationResult<T> {
  const diagnostics: MigrationDiagnostic[] = [];
  function convert(column: ColumnGroupType<T> | ColumnType<T>, index: string): ProColumn<T> {
    const group = 'children' in column ? column.children : undefined;
    const dataIndex = 'dataIndex' in column ? column.dataIndex : undefined;
    const field = dataIndex === undefined ? undefined : (Array.isArray(dataIndex) ? dataIndex : [dataIndex]).map(String);
    const key = column.key ?? (field?.join('.') || `column-${index}`);
    const id = String(key);
    const renderer = column.render;
    if (typeof column.title === 'function') diagnostics.push({
      columnId: id, field: 'title', level: 'info', message: 'Title callback receives an empty Ant Design context. Use useOpenGrid for live state.',
    });
    if (typeof column.ellipsis === 'object' && column.ellipsis.showTitle === false) diagnostics.push({
      columnId: id, field: 'ellipsis.showTitle', level: 'info', message: 'The migrated truncated cell displays its text on hover.',
    });
    return migrateColumn({
      key, field, title: typeof column.title === 'function' ? column.title({}) : column.title,
      width: column.width, align: column.align, fixed: column.fixed, sorter: column.sorter, filters: column.filters,
      ellipsis: column.ellipsis,
      hidden: 'hidden' in column ? Boolean(column.hidden) : undefined,
      render: renderer ? (value, row, rowIndex) => {
        const rendered = renderer(value, row, rowIndex);
        if (rendered && typeof rendered === 'object' && !isValidElement(rendered) && 'children' in rendered && 'props' in rendered) {
          return rendered.children as ReactNode;
        }
        return rendered as ReactNode;
      } : undefined,
      children: group?.map((child, childIndex) => convert(child, `${index}.${childIndex}`)),
    }, index, column, diagnostics, supported);
  }
  return { columns: source.map((column, index) => convert(column, String(index))), diagnostics };
}
