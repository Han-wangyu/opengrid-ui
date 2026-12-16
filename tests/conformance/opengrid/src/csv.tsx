import { useMemo } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn } from '@opengrid-ui/core';
import { snapshotCSV } from '@opengrid-ui/pro';
import type { ExportSnapshot } from '@opengrid-ui/pro';
// @ts-expect-error shared framework-free fixture, no type declarations
import { csvRows, csvColumns } from '../../shared/dataset.mjs';

interface CsvRow {
  id: number;
  name: string;
  team: string;
  note: string | undefined;
  formula: string;
}

// Pass raw values through: pre-stringifying here would bypass the
// serializer's own undefined/numeric handling and weaken the byte-level
// differential against AG Grid's getDataAsCsv().
const columns: GridColumn<CsvRow>[] = csvColumns.map((column: { field: keyof CsvRow; headerName: string }) => ({
  id: column.field,
  header: column.headerName,
  value: (row: CsvRow) => row[column.field],
}));

export function CsvScenario() {
  const csv = useMemo(() => {
    const proColumns = columns.map(column => ({ ...column, field: column.id }));
    return snapshotCSV({ rows: csvRows, columns: proColumns } as unknown as ExportSnapshot<CsvRow>,
      { quoteAllFields: true, formulaGuard: false });
  }, []);

  return <section data-og-scenario="csv">
    <Grid label="CSV conformance" rows={csvRows as CsvRow[]} columns={columns}
      getRowId={row => row.id} height={240} />
    <output data-og-csv style={{ display: 'none' }}>{csv}</output>
  </section>;
}
