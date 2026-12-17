// Development-only diagnostics for recognized-but-unimplemented ledger keys.
// Production builds stay silent; each key is reported at most once per page.

const emitted = new Set<string>();

// Fail-closed by default. A boolean Vite flag is authoritative (Vite always
// defines import.meta.env.DEV). Outside Vite, only an explicit development
// NODE_ENV enables diagnostics: a process-less browser production build
// (neither signal present) must stay silent rather than leak dev warnings.
export function resolveIsDev(viteDev: boolean | undefined, nodeEnv: string | undefined): boolean {
  if (viteDev !== undefined) return viteDev;
  return nodeEnv === 'development';
}

function warnOnce(key: string, message: string): void {
  const meta = import.meta as ImportMeta & { env?: { DEV?: boolean } };
  const viteDev = meta.env?.DEV;
  // Read NODE_ENV through globalThis: minifiers (esbuild, SWC) statically fold
  // a literal process.env.NODE_ENV shape to "production" at library build time,
  // which would silence dev diagnostics in every non-Vite host.
  const global = globalThis as { process?: { env?: Record<string, string | undefined> } };
  const isDev = resolveIsDev(
    typeof viteDev === 'boolean' ? viteDev : undefined,
    global.process?.env?.NODE_ENV,
  );
  if (isDev && !emitted.has(key)) {
    emitted.add(key);
    console.warn(message);
  }
}

export function resetDiagnostics(): void {
  emitted.clear();
}

export function emittedDiagnostics(): readonly string[] {
  return [...emitted];
}

export function emitOptionDiagnostic(name: string): void {
  warnOnce(name, `option "${name}" mapped-pending`);
}

export function emitApiDiagnostic(name: string): void {
  warnOnce(`api:${name}`, `GridApi.${name}() mapped-pending`);
}

export function emitColDefDiagnostic(name: string, group: boolean): void {
  const key = `${group ? 'colGroupDef' : 'colDef'}:${name}`;
  warnOnce(key, `${group ? 'colGroupDef' : 'colDef'} "${name}" mapped-pending`);
}
