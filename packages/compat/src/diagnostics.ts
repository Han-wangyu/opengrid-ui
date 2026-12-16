// Development-only diagnostics for recognized-but-unimplemented ledger keys.
// Production builds stay silent; each key is reported at most once per page.

const emitted = new Set<string>();

function viteDevFlag(): boolean | undefined {
  const meta = import.meta as ImportMeta & { env?: { DEV?: boolean } };
  const viteDev = meta.env?.DEV;
  return typeof viteDev === 'boolean' ? viteDev : undefined;
}

// Read through globalThis instead of a literal `process.env.NODE_ENV`
// expression: minifiers (esbuild, SWC) statically fold the literal shape to
// "production" at library build time, which would silence dev diagnostics in
// every non-Vite host. A globalThis property chain is evaluated at runtime.
function runtimeNodeEnv(): string | undefined {
  const global = globalThis as { process?: { env?: Record<string, string | undefined> } };
  return global.process?.env?.NODE_ENV;
}

function isDev(): boolean {
  return resolveIsDev(viteDevFlag(), runtimeNodeEnv());
}

// Fail-closed by default. A boolean Vite flag is authoritative (Vite always
// defines import.meta.env.DEV). Outside Vite, only an explicit development
// NODE_ENV enables diagnostics: a process-less browser production build
// (neither signal present) must stay silent rather than leak dev warnings.
export function resolveIsDev(viteDev: boolean | undefined, nodeEnv: string | undefined): boolean {
  if (viteDev !== undefined) return viteDev;
  return nodeEnv === 'development';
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

export function emitColDefDiagnostic(name: string, group: boolean): void {
  const key = `${group ? 'colGroupDef' : 'colDef'}:${name}`;
  if (!isDev() || emitted.has(key)) return;
  emitted.add(key);
  console.warn(
    `[opengrid/compat] column definition "${name}" is recognized but not implemented yet `
    + `(mapped-pending). It is accepted without crashing; see docs/parity/options-ledger.md.`,
  );
}
