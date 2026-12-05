import React from 'react';
import type { SpreadsheetOptions } from '@opengrid-ui/core';
import { schemaCellValue } from '../schema/cell-value';
import { columnValue } from '../schema/columns';
import type { ProColumn } from '../schema/columns';
import { getValueType, parseValuePaste } from '../schema/value-types';
import { SchemaEditor } from './schema-editor';
import type { ProSpreadsheetOptions } from './types';

export function schemaSpreadsheet<T>(columns: readonly ProColumn<T>[], config: ProSpreadsheetOptions<T>, locale: string): SpreadsheetOptions<T> {
  const byId = new Map(columns.map(column => [column.id, column]));
  return {
    ...config,
    value: config.value ?? ((row, id) => {
      const column = byId.get(id);
      return column ? schemaCellValue(columnValue(column, row), column.valueType) : null;
    }),
    parsePaste: config.parsePaste ?? (({ columnId, text, previous }) => {
      const column = byId.get(columnId);
      return parseValuePaste(column?.valueType, { text, value: previous, locale, options: column?.valueEnum, currency: column?.currency });
    }),
    canEdit: (row, id) => {
      const column = byId.get(id);
      return !!column && (column.editable ?? (!column.actions && column.valueType !== 'option' && column.valueType !== 'nameDesc'))
        && config.canEdit?.(row, id) !== false;
    },
    renderEditor(context) {
      const override = config.renderEditor?.(context);
      if (override != null) return override;
      const column = byId.get(context.columnId);
      const editor = column && getValueType(column.valueType).editor;
      return editor && column ? <SchemaEditor editor={editor} column={column} locale={locale} context={context} /> : undefined;
    },
  };
}
