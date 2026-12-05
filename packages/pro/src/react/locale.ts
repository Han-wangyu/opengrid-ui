import type { GridLocale } from './environment';

const en = {
  expandRow: 'Expand row', collapseRow: 'Collapse row', dragRow: 'Drag row', startDate: 'Start date', endDate: 'End date', label: 'Data grid', search: 'Search', reset: 'Reset', showFilters: 'More filters', hideFilters: 'Fewer filters',
  refresh: 'Refresh', density: 'Density', compact: 'Compact', normal: 'Normal', comfortable: 'Comfortable',
  fullscreen: 'Full screen', exitFullscreen: 'Exit full screen', columns: 'Columns', exportCsv: 'Export CSV',
  exportingCsv: 'Exporting CSV…', exportXlsx: 'Export Excel', exportingXlsx: 'Exporting Excel…', cancelExport: 'Cancel export',
  more: 'More', copy: 'Copy', copied: 'Copied', loading: 'Loading rows',
  empty: 'No rows match', error: 'Could not load rows', retry: 'Retry', retryCounts: 'Retry tab counts',
  prev: 'Previous page', next: 'Next page', pageSize: 'Rows per page', page: 'Page', of: 'of', total: 'rows',
  selected: 'selected', clear: 'Clear selection', selectPage: 'Select page', selectVisibleRows: 'Select visible rows', selectRow: 'Select row',
  moveUp: 'Move up', moveDown: 'Move down', pin: 'Pin column', none: 'None', left: 'Left', right: 'Right',
  tabList: 'Categories', filter: 'Filter', clearFilter: 'Clear filter', exportError: 'Export failed',
  rowReordering: {
    picked: (position: number) => `Row ${position} selected. Choose a destination grip or press Escape.`,
    moved: (from: number, to: number) => `Move requested from row ${from} to row ${to}.`,
    cancelMove: 'Row move cancelled.',
  },
  columnReordering: {
    move: (column: string) => `Move ${column}`,
    picked: (column: string) => `${column} selected. Choose a destination or press Escape.`,
    moved: (column: string, target: string, side: 'before' | 'after') => `${column} moved ${side} ${target}.`,
  },
  spreadsheet: {
    editor: 'Edit cell', fill: 'Fill selection', copy: 'Copy', undo: 'Undo', redo: 'Redo',
    count: 'Count', sum: 'Sum', average: 'Average', min: 'Min', max: 'Max',
  },
};

export type ResolvedProMessages = typeof en;
type OptionalMessage = 'exportingCsv' | 'exportingXlsx' | 'cancelExport' | 'rowReordering';
export type ProMessages = Omit<ResolvedProMessages, OptionalMessage> & Partial<Pick<ResolvedProMessages, OptionalMessage>>;

const zh: ResolvedProMessages = {
  expandRow: '展开行', collapseRow: '收起行', dragRow: '拖动行', startDate: '开始日期', endDate: '结束日期', label: '数据表格', search: '查询', reset: '重置', showFilters: '展开筛选', hideFilters: '收起筛选',
  refresh: '刷新', density: '密度', compact: '紧凑', normal: '标准', comfortable: '宽松',
  fullscreen: '全屏', exitFullscreen: '退出全屏', columns: '列设置', exportCsv: '导出 CSV',
  exportingCsv: '正在导出 CSV…', exportXlsx: '导出 Excel', exportingXlsx: '正在导出 Excel…', cancelExport: '取消导出',
  more: '更多', copy: '复制', copied: '已复制', loading: '正在加载数据',
  empty: '暂无匹配数据', error: '加载失败', retry: '重试', retryCounts: '重试分类计数',
  prev: '上一页', next: '下一页', pageSize: '每页行数', page: '第', of: '页，共', total: '行',
  selected: '项已选', clear: '清除选择', selectPage: '选择当前页', selectVisibleRows: '选择可见行', selectRow: '选择行',
  moveUp: '上移', moveDown: '下移', pin: '固定列', none: '不固定', left: '左侧', right: '右侧',
  tabList: '分类', filter: '筛选', clearFilter: '清除筛选', exportError: '导出失败',
  rowReordering: {
    picked: position => `已选中第 ${position} 行。请选择目标行，或按 Escape 取消。`,
    moved: (from, to) => `已请求将第 ${from} 行移到第 ${to} 行。`,
    cancelMove: '已取消行移动。',
  },
  columnReordering: {
    move: column => `移动${column}`,
    picked: column => `已选中${column}。请选择目标列，或按 Escape 取消。`,
    moved: (column, target, side) => `已将${column}移到${target}${side === 'before' ? '之前' : '之后'}。`,
  },
  spreadsheet: {
    editor: '编辑单元格', fill: '填充选区', copy: '复制', undo: '撤销', redo: '重做',
    count: '计数', sum: '求和', average: '平均值', min: '最小值', max: '最大值',
  },
};

export type ProLocale = GridLocale | Partial<ProMessages>;

export function messagesFor(host: GridLocale, override: ProLocale | undefined): ResolvedProMessages {
  if (typeof override === 'string') return override === 'zh-CN' ? zh : en;
  return { ...(host === 'zh-CN' ? zh : en), ...override };
}
