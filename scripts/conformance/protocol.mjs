// Re-authored server-side row model wire protocol for conformance testing.
//
// The request/response shapes follow AG Grid's public SSRM datasource
// documentation (getRows params: startRow/endRow/rowGroupCols/groupKeys/
// valueCols/sortModel/filterModel; success: rowData/rowCount). No upstream
// source code is used; this is an independent mock consumed by both sides of
// the differential harness so request sequences are directly comparable.

const REGIONS = ['East', 'North', 'South', 'West', 'Central'];
const CHANNELS = ['Direct', 'Online', 'Partner'];
const PRODUCTS = ['Desk lamp', 'Desk mat', 'Standing desk', 'Chair', 'Monitor', 'Keyboard'];

// Deterministic LCG so every harness run and both grid sides see identical data.
export function createDataset(size, seed = 8124) {
  let state = seed >>> 0;
  const random = (bound) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * bound);
  };
  return Array.from({ length: size }, (_, id) => ({
    id,
    region: REGIONS[random(5)],
    channel: CHANNELS[random(3)],
    product: PRODUCTS[random(6)],
    revenue: 10 + random(990),
    rating: 1 + random(5),
  }));
}

function lower(value) {
  return String(value).toLowerCase();
}

function filterFor(key, model) {
  const type = model.type ?? model.filterType;
  const value = model.filter;
  switch (type) {
    case 'set':
    case 'in': {
      const allowed = new Set((model.values ?? (Array.isArray(value) ? value : [])).map(lower));
      return (row) => allowed.has(lower(row[key]));
    }
    case 'equals':
      return (row) => lower(row[key]) === lower(value);
    case 'contains':
      return (row) => lower(row[key]).includes(lower(value));
    case 'greaterThan':
    case 'gt':
      return (row) => Number(row[key]) > Number(value);
    case 'lessThan':
    case 'lt':
      return (row) => Number(row[key]) < Number(value);
    default:
      throw new Error(`unsupported filter type: ${String(type)}`);
  }
}

function fieldName(col, rows) {
  const name = col.field ?? col.id ?? col.colId;
  if (!name || !Object.hasOwn(rows[0] ?? {}, name)) throw new Error(`unknown field: ${String(name)}`);
  return name;
}

function applySorting(rows, sortModel, autoColumnField) {
  // An absent sort model means "unsorted"; any present value must be an
  // array so a malformed object/string fails with a wrapped protocol error
  // instead of a raw TypeError from .map() deeper in the call stack.
  if (sortModel === undefined) return rows;
  if (!Array.isArray(sortModel)) {
    throw new Error(`invalid sortModel (expected an array): ${String(sortModel)}`);
  }
  if (sortModel.length === 0) return rows;
  const keys = sortModel.map((item) => {
    // A non-string colId cannot index row data; fail loudly instead of
    // coercing undefined/null into the literal sort key "undefined".
    if (typeof item?.colId !== 'string' || item.colId.length === 0) {
      throw new Error(`invalid sortModel entry: colId must be a non-empty string, got ${String(item?.colId)}`);
    }
    if (item.sort !== 'asc' && item.sort !== 'desc') {
      throw new Error(`invalid sortModel entry: sort must be "asc" or "desc", got ${String(item?.sort)}`);
    }
    // On grouped rows the auto column shows the active group label, which the
    // engine exposes under the group field, not `id` (group rows have no id).
    const key = /^ag-Grid-AutoColumn/.test(item.colId) ? (autoColumnField ?? 'id') : item.colId;
    return { key, sign: item.sort === 'desc' ? -1 : 1 };
  });
  return [...rows].sort((a, b) => {
    for (const { key, sign } of keys) {
      const left = a[key];
      const right = b[key];
      if (left < right) return -sign;
      if (left > right) return sign;
    }
    return 0;
  });
}

// Pure query engine: filtering, grouping depth, sorting and window slicing.
export function queryRows(dataset, request) {
  const filters = Object.entries(request.filterModel ?? {})
    .map(([key, model]) => filterFor(key, model));
  let pool = filters.length ? dataset.filter((row) => filters.every((test) => test(row))) : dataset;

  const groupCols = request.rowGroupCols ?? [];
  const groupKeys = (request.groupKeys ?? []).map(String);
  if (groupKeys.length > groupCols.length) throw new Error('group depth exceeds rowGroupCols');

  if (groupKeys.length) {
    const routed = groupCols.slice(0, groupKeys.length).map((col) => fieldName(col, dataset));
    pool = pool.filter((row) => routed.every((name, index) => String(row[name]) === groupKeys[index]));
  }

  const activeGroup = groupCols[groupKeys.length];
  let result;
  if (activeGroup) {
    const groupField = fieldName(activeGroup, dataset);
    const buckets = new Map();
    for (const row of pool) {
      const label = String(row[groupField]);
      const bucket = buckets.get(label);
      if (bucket) bucket.push(row);
      else buckets.set(label, [row]);
    }
    result = [...buckets.entries()].map(([label, members]) => {
      const out = { groupId: `group/${label}`, childCount: members.length };
      out[groupField] = label;
      for (const col of request.valueCols ?? []) {
        const source = fieldName(col, dataset);
        const id = col.id ?? col.colId ?? source;
        const func = col.aggFunc ?? 'sum';
        if (func === 'count') out[id] = members.length;
        else {
          const sum = members.reduce((total, row) => total + Number(row[source]), 0);
          out[id] = func === 'avg' ? sum / members.length : sum;
        }
      }
      return out;
    });
  } else {
    result = pool;
  }

  result = applySorting(result, request.sortModel, activeGroup ? fieldName(activeGroup, dataset) : undefined);
  // Only an explicit undefined omission defaults to zero; null is an invalid
  // explicit value and must fail the integer check, symmetrically with endRow.
  const start = request.startRow === undefined ? 0 : request.startRow;
  // SSRM windows are non-negative integer ranges; reject invalid requests
  // loudly instead of letting Array.slice interpret negatives as reverse
  // indexes and compare two sides over nonsense data.
  if (!Number.isInteger(start) || start < 0) {
    throw new Error(`invalid startRow (expected a non-negative integer): ${String(request.startRow)}`);
  }
  // An omitted endRow is an open tail: rows from start to the end, which
  // slice() already returns as [] when start is past the result — it must not
  // be rejected against a defaulted, smaller end.
  if (request.endRow === undefined) {
    return { rowData: result.slice(start), rowCount: result.length };
  }
  const end = request.endRow;
  if (!Number.isInteger(end) || end < 0) {
    throw new Error(`invalid endRow (expected a non-negative integer): ${String(request.endRow)}`);
  }
  if (end < start) {
    throw new Error(`invalid row window: endRow ${end} precedes startRow ${start}`);
  }
  return { rowData: result.slice(start, end), rowCount: result.length };
}
