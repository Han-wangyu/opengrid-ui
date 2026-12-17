import { manifest as generated } from './manifest.generated';

// The generated module is produced from the frozen parity ledger by
// scripts/parity/compat-manifest.mjs; never hand-edit. The offline parity
// check cross-validates it against the ledger JSON and the runtime call sites.
export const manifest = generated;

export const ACTIVE_OPTION_KEYS: readonly string[] = manifest.gridOptions;
export const ACTIVE_COL_DEF_KEYS: readonly string[] = manifest.colDef;
export const ACTIVE_GROUP_DEF_KEYS: readonly string[] = manifest.colGroupDef;
export const ACTIVE_API_METHODS: readonly string[] = manifest.gridApi;
export const KNOWN_API_METHODS: ReadonlySet<string> = new Set(manifest.gridApiKnown);
