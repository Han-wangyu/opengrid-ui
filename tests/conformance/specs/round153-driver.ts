import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import type { ColumnDef } from './round105-keyboard-driver';

export interface Column {
  getColId(): string;
  getActualWidth(): number;
  getPinned(): 'left' | 'right' | null;
  isVisible(): boolean;
  getColDef(): { headerName?: string | null } | undefined;
}
export interface ApiColumnState { colId: string; pinned?: string | null; hide?: boolean }
export interface DragEvent {
  source?: string;
  toIndex?: number;
  finished?: boolean;
  columns?: Column[];
}
export interface MenuEvent { visible?: boolean; key?: string; column?: Column }
export interface Api {
  getColumn(id: string): Column | null;
  getColumnState(): ApiColumnState[];
  getAllDisplayedColumns(): Column[];
  getDisplayNameForColumn(column: Column, source: null): string;
  setColumnsVisible(ids: string[], visible: boolean): void;
  setColumnsPinned(ids: string[], pin: 'left' | 'right'): void;
  setColumnWidths(entries: Array<{ key: string; newWidth: number }>): void;
  applyColumnState(request: { state: ApiColumnState[]; applyOrder: boolean }): void;
  updateGridOptions(options: { columnDefs: ColumnDef[] }): void;
  showColumnMenu(id: string): void;
  hideColumnChooser(): void;
  addEventListener(name: 'columnMoved', listener: (event: DragEvent) => void): void;
  addEventListener(name: 'columnMenuVisibleChanged', listener: (event: MenuEvent) => void): void;
}
export interface Round153Window { __api: Api; __moves: Array<[number, string[]]> }
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }

export const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 100, sortable: true, ...extra,
});
export const group = (headerName: string, ...children: ColumnDef[]): ColumnDef => ({ headerName, children });
export const z = leaf('z', { width: 80 });

export function applyState(tokens: string[]): ApiColumnState[] {
  return tokens.map(token => {
    const [colId, ...rest] = token.split(':');
    const flags = rest.join('');
    return { colId: colId!, pinned: flags.includes('l') ? 'left' : flags.includes('r') ? 'right' : null,
      hide: flags.includes('H') };
  });
}

export async function box(page: Page, side: Side, id: string, isGroup = false, occurrence = 0): Promise<Box> {
  return page.evaluate(({ side, id, isGroup, occurrence }) => {
    let element: Element | null;
    if (isGroup) {
      const selector = side === 'reference'
        ? '.ag-header-group-cell'
        : '.og-header-row:not(:last-child) [role="columnheader"]';
      element = [...document.querySelectorAll(selector)]
        .filter(node => node.textContent?.trim() === id && node.getBoundingClientRect().width > 0)
        .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)[occurrence] ?? null;
    } else {
      element = document.querySelector(side === 'reference'
        ? `.ag-header-cell[col-id="${id}"]`
        : `.og-header-row:last-child [role="columnheader"][data-og-col-id="${id}"]`);
    }
    if (!(element instanceof HTMLElement)) throw new Error(`Missing ${id}[${occurrence}]`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height,
      gx: grip ? grip.x + grip.width / 2 : null, gy: grip ? grip.y + grip.height / 2 : null };
  }, { side, id, isGroup, occurrence });
}

export async function drag(page: Page, side: Side, source: Box, target: Box, ratio = 0.5): Promise<void> {
  const x = side === 'opengrid' && source.gx !== null ? source.gx : source.x + source.w / 2;
  const y = side === 'opengrid' && source.gy !== null ? source.gy : source.y + source.h / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 2, { steps: 4 });
  await page.mouse.move(target.x + target.w * ratio, target.y + target.h / 2, { steps: 16 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(320);
}
