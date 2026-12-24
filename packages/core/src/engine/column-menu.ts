// Framework-agnostic column menu token engine. The compatibility seam feeds
// capability state and an optional custom item list; this module produces a
// render-ready neutral tree. No DOM, React or vendor vocabulary lives here.

export type OgColumnMenuToken =
  | 'sortAscending'
  | 'sortDescending'
  | 'sortUnSort'
  | 'pinSubMenu'
  | 'pinLeft'
  | 'pinRight'
  | 'clearPinned'
  | 'autoSizeThis'
  | 'autoSizeAll'
  | 'moveLeft'
  | 'moveRight'
  | 'columnChooser'
  | 'resetColumns'
  | 'separator';

export type OgMenuItemRole = 'menuitem' | 'menuitemcheckbox' | 'menuitemradio';

// Neutral custom item. `icon` stays a string token: element-carrying icons are
// a presenter-level seam and are registered as a boundary upstream.
export interface OgMenuItemDef {
  name: string;
  ariaLabel?: string;
  disabled?: boolean;
  shortcut?: string;
  checked?: unknown;
  menuItemRole?: OgMenuItemRole;
  cssClasses?: string[];
  tooltip?: string;
  suppressCloseOnSelect?: boolean;
  subMenu?: OgMenuItemInput[];
  action?(): void;
  icon?: string;
}

// Inputs accept any string token: tokens without a backing module are
// silently dropped during resolution rather than rejected at the type seam.
export type OgMenuItemInput = string | OgMenuItemDef;

export interface OgColumnMenuState {
  sort?: 'asc' | 'desc' | null;
  pinned?: 'left' | 'right' | null;
  sortable: boolean;
  // False for suppressMovable / lockPosition columns: the whole move group
  // (including its separator) is absent, rather than rendered disabled.
  movable: boolean;
  // False for lockPinned columns: the pin group and its separator disappear.
  pinnable: boolean;
  // False for suppressAutoSize: only autoSizeThis drops; autoSizeAll stays.
  canAutoSizeThis: boolean;
  isFirst: boolean;
  isLast: boolean;
}

export interface OgResolvedMenuItem {
  // Stable across a resolution; custom items key by their input path.
  key: string;
  kind: 'token' | 'custom';
  token?: OgColumnMenuToken;
  role: OgMenuItemRole | 'separator';
  text: string;
  disabled: boolean;
  checked?: unknown;
  ariaLabel?: string;
  tooltip?: string;
  shortcut?: string;
  cssClasses?: readonly string[];
  suppressCloseOnSelect?: boolean;
  subMenu?: OgResolvedMenuItem[];
  // Original custom def, so the presenter can invoke its action verbatim.
  custom?: OgMenuItemDef;
}

export const OG_DEFAULT_MENU_LABELS: Record<Exclude<OgColumnMenuToken, 'separator'>, string> = {
  sortAscending: 'Sort Ascending',
  sortDescending: 'Sort Descending',
  sortUnSort: 'Clear Sort',
  pinSubMenu: 'Pin Column',
  clearPinned: 'No Pin',
  pinLeft: 'Pin Left',
  pinRight: 'Pin Right',
  autoSizeThis: 'Autosize This Column',
  autoSizeAll: 'Autosize All Columns',
  moveLeft: 'Move Left',
  moveRight: 'Move Right',
  columnChooser: 'Choose Columns',
  resetColumns: 'Reset Columns',
};

const KNOWN_TOKENS = new Set<string>(Object.keys(OG_DEFAULT_MENU_LABELS));
KNOWN_TOKENS.add('separator');

// Observed default ordering for an unsorted, unpinned, movable leaf column.
// Capability groups disappear wholesale when their capability is off, and the
// separator travels with its group so no orphan dividers survive.
export function buildDefaultTokens(state: OgColumnMenuState): OgColumnMenuToken[] {
  const tokens: OgColumnMenuToken[] = [];
  if (state.sortable) {
    if (state.sort === 'asc') tokens.push('sortDescending', 'sortUnSort');
    else if (state.sort === 'desc') tokens.push('sortAscending', 'sortUnSort');
    else tokens.push('sortAscending', 'sortDescending');
    tokens.push('separator');
  }
  if (state.pinnable !== false) tokens.push('pinSubMenu', 'separator');
  if (state.canAutoSizeThis) tokens.push('autoSizeThis');
  tokens.push('autoSizeAll', 'separator');
  if (state.movable) tokens.push('moveLeft', 'moveRight', 'separator');
  tokens.push('columnChooser', 'resetColumns');
  return tokens;
}

function pinRadio(
  token: Extract<OgColumnMenuToken, 'clearPinned' | 'pinLeft' | 'pinRight'>,
  state: OgColumnMenuState,
  labels: Record<string, string>,
  key: string,
): OgResolvedMenuItem {
  const checked = token === 'clearPinned'
    ? !state.pinned
    : state.pinned === (token === 'pinLeft' ? 'left' : 'right');
  return {
    key, kind: 'token', token, role: 'menuitemradio', text: labels[token]!,
    disabled: false, checked,
  };
}

function resolveToken(
  token: OgColumnMenuToken,
  state: OgColumnMenuState,
  labels: Record<string, string>,
  key: string,
): OgResolvedMenuItem | undefined {
  if (token === 'separator') {
    return { key, kind: 'token', token, role: 'separator', text: '', disabled: false };
  }
  const base = {
    key, kind: 'token' as const, token, text: labels[token]!, disabled: false,
  };
  switch (token) {
    case 'pinSubMenu':
      return {
        ...base, role: 'menuitem',
        subMenu: [
          pinRadio('clearPinned', state, labels, `${key}/0`),
          pinRadio('pinLeft', state, labels, `${key}/1`),
          pinRadio('pinRight', state, labels, `${key}/2`),
        ],
      };
    case 'clearPinned':
    case 'pinLeft':
    case 'pinRight':
      return pinRadio(token, state, labels, key);
    case 'moveLeft':
      return { ...base, role: 'menuitem', disabled: state.isFirst };
    case 'moveRight':
      return { ...base, role: 'menuitem', disabled: state.isLast };
    case 'columnChooser':
      // The token action replaces this menu with the chooser surface and
      // owns the handoff events itself, so the presenter must not also run
      // its select-to-close path (which would dismiss the new popup).
      return { ...base, role: 'menuitem', suppressCloseOnSelect: true };
    default:
      return { ...base, role: 'menuitem' };
  }
}

function resolveInput(
  item: OgMenuItemInput,
  state: OgColumnMenuState,
  labels: Record<string, string>,
  key: string,
): OgResolvedMenuItem | undefined {
  if (typeof item === 'string') {
    // Unknown string tokens are silently dropped, including chart/export and
    // every other token whose backing module does not exist yet.
    return KNOWN_TOKENS.has(item)
      ? resolveToken(item as OgColumnMenuToken, state, labels, key)
      : undefined;
  }
  const def = item ?? {} as OgMenuItemDef;
  const role: OgMenuItemRole = def.checked !== null && def.checked !== undefined
    ? def.menuItemRole ?? 'menuitemcheckbox'
    : 'menuitem';
  const resolved: OgResolvedMenuItem = {
    key,
    kind: 'custom',
    role,
    text: def.name ?? '',
    disabled: Boolean(def.disabled),
    ...(def.checked !== undefined ? { checked: def.checked ?? false } : {}),
    ...(def.ariaLabel !== undefined ? { ariaLabel: def.ariaLabel } : {}),
    ...(def.tooltip !== undefined ? { tooltip: def.tooltip } : {}),
    ...(def.shortcut !== undefined ? { shortcut: def.shortcut } : {}),
    ...(def.cssClasses !== undefined ? { cssClasses: def.cssClasses } : {}),
    ...(def.suppressCloseOnSelect !== undefined
      ? { suppressCloseOnSelect: Boolean(def.suppressCloseOnSelect) }
      : {}),
    custom: def,
  };
  if (def.subMenu) {
    const children = Array.isArray(def.subMenu) ? def.subMenu : [];
    resolved.subMenu = normalizeSeparators(
      children
        .map((child, index) => resolveInput(child, state, labels, `${key}/${index}`))
        .filter((child): child is OgResolvedMenuItem => child !== undefined),
    );
  }
  return resolved;
}

// Divider normalization: trim leading/trailing separators and collapse runs,
// matching the rendered divider count of the upstream menu builder. Empty
// (or all-separator/unknown-token) lists resolve to zero items.
function normalizeSeparators(items: OgResolvedMenuItem[]): OgResolvedMenuItem[] {
  const out: OgResolvedMenuItem[] = [];
  for (const item of items) {
    if (item.role === 'separator') {
      const previous = out[out.length - 1];
      if (!previous || previous.role === 'separator') continue;
    }
    out.push(item);
  }
  while (out.length && out[out.length - 1]!.role === 'separator') out.pop();
  return out;
}

interface OgColumnMenuResolution {
  // undefined means "no custom list": the built-in default token list is used.
  // An explicit empty array stays empty and opens no menu, matching the host.
  items?: readonly OgMenuItemInput[] | undefined;
  state: OgColumnMenuState;
  labels?: Partial<Record<Exclude<OgColumnMenuToken, 'separator'>, string>>;
}

export function resolveOgColumnMenu(
  input: OgColumnMenuResolution,
): OgResolvedMenuItem[] {
  const labels: Record<string, string> = { ...OG_DEFAULT_MENU_LABELS, ...input.labels };
  const raw = input.items ?? buildDefaultTokens(input.state);
  const resolved = raw
    .map((item, index) => resolveInput(item, input.state, labels, String(index)))
    .filter((item): item is OgResolvedMenuItem => item !== undefined);
  return normalizeSeparators(resolved);
}

// Flat leaf ids in display order, applying a move preference over the
// definition order. Unknown and duplicate preference ids are ignored.
export function applyMovePreference(
  definitionOrder: readonly string[],
  preference: readonly string[],
): string[] {
  const seen = new Set<string>();
  const moved = preference.filter((id) => {
    if (seen.has(id) || !definitionOrder.includes(id)) return false;
    seen.add(id);
    return true;
  });
  return [...moved, ...definitionOrder.filter((id) => !seen.has(id))];
}

// One-step neighbor move used by the moveLeft/moveRight tokens.
export function neighborMove(
  order: readonly string[],
  id: string,
  direction: -1 | 1,
): string[] | undefined {
  const from = order.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= order.length) return undefined;
  const next = [...order];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}
