// Built-bundle verification for the compat package. Vitest covers source via
// aliases; this script exercises the actual esbuild output to prove that
// diagnostics dev/prod behavior survives minification (the literal
// process.env.NODE_ENV shape gets statically folded, so the runtime reads it
// through globalThis — see packages/compat/src/diagnostics.ts), and that the
// React 17 subpath bundle can never statically pull in react-dom/client.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const distEntry = pathToFileURL(resolve('packages/compat/dist/index.js')).href;
const react17Bundle = resolve('packages/compat/dist/react17/index.js');
const defaultBundle = resolve('packages/compat/dist/index.js');

function assertImportGraph() {
  if (!existsSync(react17Bundle)) {
    throw new Error('packages/compat/dist/react17 missing; run pnpm build first');
  }
  const legacySource = readFileSync(react17Bundle, 'utf8');
  if (!legacySource.includes('react-dom')) {
    throw new Error('react17 bundle lost its react-dom dynamic import');
  }
  if (legacySource.includes('react-dom/client')) {
    throw new Error('react17 bundle must not statically reference react-dom/client');
  }
  const defaultSource = readFileSync(defaultBundle, 'utf8');
  if (!defaultSource.includes('@opengrid-ui/compat/react-host')) {
    throw new Error('default bundle must keep the react-host subpath external');
  }
  const hostSource = readFileSync(resolve('packages/compat/dist/react-host/index.js'), 'utf8');
  if (!hostSource.includes('react-dom/client')) {
    throw new Error('react-host bundle must keep the literal react-dom/client import');
  }
}

export async function compatDistSmoke() {
  if (!existsSync(resolve('packages/compat/dist/index.js'))) {
    throw new Error('packages/compat/dist missing; run pnpm build first');
  }
  assertImportGraph();
  const warnings = [];
  const originalWarn = console.warn;
  const originalError = console.error;
  const savedNodeEnv = process.env.NODE_ENV;
  console.warn = (...args) => warnings.push(args.join(' '));
  // The fake container makes react-dom reject; createGrid surfaces that
  // through console.error, which is expected and irrelevant here.
  console.error = () => {};
  try {
    process.env.NODE_ENV = 'production';
    // Query-only cache busting gives each phase a fresh module record with
    // its own diagnostics dedup Set; the barrel no longer exports resetDiagnostics.
    const prod = await import(`${distEntry}?t=prod`);
    const prodApi = prod.createGrid({}, { rowData: [] });
    await new Promise((settle) => setTimeout(settle, 0));
    prodApi.isAnyFilterPresent();
    if (warnings.length !== 0) {
      throw new Error(`production build emitted dev diagnostics: ${JSON.stringify(warnings)}`);
    }

    process.env.NODE_ENV = 'development';
    const dev = await import(`${distEntry}?t=dev`);
    const devApi = dev.createGrid({}, { rowData: [] });
    await new Promise((settle) => setTimeout(settle, 0));
    devApi.isAnyFilterPresent();
    if (!warnings.some((message) => message.includes('isAnyFilterPresent'))) {
      throw new Error('development build silenced mapped-pending diagnostics');
    }

    // Non-Vite browser production builds have no process global at all; the
    // fail-closed default must keep diagnostics silent there as well.
    warnings.length = 0;
    const originalProcessDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'process');
    Object.defineProperty(globalThis, 'process', { value: undefined, configurable: true, writable: true });
    try {
      const browser = await import(`${distEntry}?t=browser`);
      const browserApi = browser.createGrid({}, { rowData: [] });
      browserApi.isAnyFilterPresent();
      if (warnings.length !== 0) {
        throw new Error(`process-less browser build emitted dev diagnostics: ${JSON.stringify(warnings)}`);
      }
    } finally {
      // Restore the native accessor descriptor itself; redefining a data
      // property would silently change globalThis.process's descriptor kind.
      // On a runtime without an own process descriptor, remove the property we
      // just introduced instead of leaving it behind.
      if (originalProcessDescriptor) {
        Object.defineProperty(globalThis, 'process', originalProcessDescriptor);
      } else {
        delete globalThis.process;
      }
    }

    return {
      mode: ['production-silent', 'development-warns', 'browser-processless-silent', 'react17-import-graph'],
      warnings: warnings.length,
    };
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
  }
}
