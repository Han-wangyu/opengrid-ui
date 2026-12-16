import { manifest as generated } from './manifest.generated';

// The generated module is produced from the frozen parity ledger by
// scripts/parity/compat-manifest.mjs; never hand-edit. The offline parity
// check cross-validates it against the ledger JSON and the runtime call sites.
export const manifest = generated;

export const ACTIVE_OPTION_KEYS: ReadonlySet<string> = new Set(manifest.gridOptions);
export const ACTIVE_COL_DEF_KEYS: ReadonlySet<string> = new Set(manifest.colDef);
export const ACTIVE_GROUP_DEF_KEYS: ReadonlySet<string> = new Set(manifest.colGroupDef);
export const ACTIVE_API_METHODS: ReadonlySet<string> = new Set(manifest.gridApi);
export const KNOWN_API_METHODS: ReadonlySet<string> = new Set(manifest.gridApiKnown);
