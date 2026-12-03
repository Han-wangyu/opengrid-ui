export interface ExportColumn {
  id: string;
  header: string;
  width?: number;
}

export interface WorkbookSheet {
  name: string;
  columns: readonly ExportColumn[];
}
