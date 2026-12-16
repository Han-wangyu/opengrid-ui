// Built-bundle verification for the compat package. Vitest covers source via
// aliases; this script exercises the actual esbuild output to prove that
// diagnostics dev/prod behavior survives minification (the literal
// process.env.NODE_ENV shape gets statically folded, so the runtime reads it
// through globalThis — see packages/compat/src/diagnostics.ts).
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

const distEntry = pathToFileURL(resolve('packages/compat/dist/index.js')).href;

export async function compatDistSmoke() {
  if (!existsSync(resolve('packages/compat/dist/index.js'))) {
    throw new Error('packages/compat/dist missing; run pnpm build first');
  }
  const warnings = [];
  const originalWarn = console.warn;
  const originalError = console.error;
  console.warn = (...args) => warnings.push(args.join(' '));
  // The fake container makes react-dom reject asynchronously; createGrid
  // surfaces that through console.error, which is expected and irrelevant here.
  console.error = () => {};
  try {
    process.env.NODE_ENV = 'production';
    const prod = await import(distEntry);
    const prodApi = prod.createGrid({}, { rowData: [] });
    await new Promise((settle) => setTimeout(settle, 0));
    prodApi.isAnyFilterPresent();
    if (warnings.length !== 0) {
      throw new Error(`production build emitted dev diagnostics: ${JSON.stringify(warnings)}`);
    }

    prod.resetDiagnostics();
    process.env.NODE_ENV = 'development';
    const dev = await import(distEntry);
    const devApi = dev.createGrid({}, { rowData: [] });
    await new Promise((settle) => setTimeout(settle, 0));
    devApi.isAnyFilterPresent();
    if (!warnings.some((message) => message.includes('isAnyFilterPresent'))) {
      throw new Error('development build silenced mapped-pending diagnostics');
    }
    return { mode: ['production-silent', 'development-warns'], warnings: warnings.length };
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
  }
}
