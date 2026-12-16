// Development-only diagnostics for recognized-but-unimplemented ledger keys.
// Production builds stay silent; each key is reported at most once per page.

const emitted = new Set<string>();

function isDev(): boolean {
  const meta = import.meta as ImportMeta & { env?: { DEV?: boolean } };
  const viteDev = meta.env?.DEV;
  if (typeof viteDev === 'boolean') return viteDev;
  return typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
}

export function resetDiagnostics(): void {
  emitted.clear();
}

export function emittedDiagnostics(): readonly string[] {
  return [...emitted];
}

export function emitOptionDiagnostic(name: string): void {
  if (!isDev() || emitted.has(name)) return;
  emitted.add(name);
  console.warn(
    `[opengrid/compat] grid option "${name}" is recognized but not implemented yet `
    + `(mapped-pending). It is accepted without crashing; see docs/parity/options-ledger.md.`,
  );
}

export function emitApiDiagnostic(name: string): void {
  if (!isDev() || emitted.has(`api:${name}`)) return;
  emitted.add(`api:${name}`);
  console.warn(
    `[opengrid/compat] GridApi.${name}() is recognized but not implemented yet `
    + `(mapped-pending); see docs/parity/api-ledger.md.`,
  );
}
