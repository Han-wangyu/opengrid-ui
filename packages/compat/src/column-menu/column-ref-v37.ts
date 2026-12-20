import type { OgColumnRef } from '@opengrid-ui/core/column-menu';
import type { CompatColDef } from '../types';

// v37 structural column contract. The neutral core reference stays free of
// host method names; this wrapper adds the aliases host callers pass back into
// colKey-accepting APIs.
export interface CompatColumn {
  colId: string;
  getColId(): string;
  getId(): string;
  getColDef(): CompatColDef;
  isVisible(): boolean;
  getPinned(): 'left' | 'right' | null;
  getWidth(): number;
  getActualWidth(): number;
  getActualIndex(): number;
}

export function wrapColumnRef(ref: OgColumnRef): CompatColumn {
  return {
    colId: ref.getId(),
    getColId: () => ref.getId(),
    getId: () => ref.getId(),
    getColDef: () => ref.getDef() as CompatColDef,
    isVisible: () => ref.isVisible(),
    getPinned: () => ref.getPin(),
    getWidth: () => ref.getWidth(),
    getActualWidth: () => ref.getWidth(),
    getActualIndex: () => ref.getVisibleIndex(),
  };
}

export function wrapColumnRefs(refs: readonly OgColumnRef[]): CompatColumn[] {
  return refs.map(wrapColumnRef);
}
