import {
  isRecord,
  type OgApplyStateRequest,
  type OgStateEntry,
  type OgStateRequestEntry,
} from '@opengrid-ui/core/column-menu';

// v37 getColumnState entry shape. The neutral store uses id/hidden; the host
// contract uses colId/hide, so translation lives entirely at this boundary.
export interface CompatColumnStateEntry {
  colId: string;
  width?: number;
  hide: boolean;
  pinned?: boolean | 'left' | 'right' | null;
  sort: 'asc' | 'desc' | null;
  sortIndex: number | null;
}

export function toCompatState(entries: readonly OgStateEntry[]): CompatColumnStateEntry[] {
  return entries.map((entry) => {
    const out: CompatColumnStateEntry = {
      colId: entry.id,
      pinned: entry.pin ?? null,
      hide: entry.hidden === true,
      sort: entry.sort ?? null,
      sortIndex: entry.sortIndex ?? null,
    };
    if (typeof entry.width === 'number') out.width = entry.width;
    return out;
  });
}

function readStateFields(entry: Record<string, unknown>): Omit<OgStateRequestEntry, 'id'> {
  const out: Omit<OgStateRequestEntry, 'id'> = {};
  if (entry.width === null) out.width = null;
  else if (entry.width !== undefined) out.width = Number(entry.width);
  if (entry.hide !== undefined) out.hidden = Boolean(entry.hide);
  const pin = entry.pinned;
  if (pin !== undefined) {
    out.pin = pin === true ? 'left' : pin === 'left' || pin === 'right' ? pin : null;
  }
  if (entry.sort !== undefined) {
    out.sort = entry.sort === 'asc' || entry.sort === 'desc' || entry.sort === null
      ? entry.sort : undefined;
  }
  if (typeof entry.sortIndex === 'number' || entry.sortIndex === null) {
    out.sortIndex = entry.sortIndex;
  }
  return out;
}

export function toApplyRequest(value: unknown): OgApplyStateRequest {
  if (!isRecord(value)) return {};
  const state = Array.isArray(value.state) ? value.state : undefined;
  if (!state && !isRecord(value.defaultState)) return {};
  let hasInvalidId = false;
  const entries: OgStateRequestEntry[] = (state ?? []).flatMap((raw) => {
    const entry = isRecord(raw) ? raw : {};
    if (entry.colId === undefined || entry.colId === null) {
      hasInvalidId = true;
      return [];
    }
    return [{ id: String(entry.colId), ...readStateFields(entry) }];
  });
  const request: OgApplyStateRequest = { entries };
  if (hasInvalidId) request.hasInvalidId = true;
  if (isRecord(value.defaultState)) request.defaultState = readStateFields(value.defaultState);
  if (value.applyOrder === true) request.applyOrder = true;
  return request;
}
