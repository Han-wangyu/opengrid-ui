export interface ColumnIdentity {
  colId?: string | undefined; field?: string | undefined;
  groupId?: string | undefined;
  source?: object | undefined;
}

// Shared by the main and column-menu bundles, which otherwise have separate module state.
export const columnIdentities = ((globalThis as Record<string, unknown>).__ogci
  ??= new WeakMap<object, ColumnIdentity>()) as WeakMap<object, ColumnIdentity>;
