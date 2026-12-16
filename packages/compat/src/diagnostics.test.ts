import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  emitApiDiagnostic,
  emitOptionDiagnostic,
  emittedDiagnostics,
  resetDiagnostics,
  resolveIsDev,
} from './diagnostics';

describe('resolveIsDev', () => {
  it('treats a boolean Vite flag as authoritative', () => {
    expect(resolveIsDev(true, 'production')).toBe(true);
    expect(resolveIsDev(false, 'development')).toBe(false);
  });

  it('falls back to NODE_ENV only when the Vite flag is unavailable', () => {
    expect(resolveIsDev(undefined, 'production')).toBe(false);
    expect(resolveIsDev(undefined, 'development')).toBe(true);
  });

  it('fails closed when neither signal exists, as in a process-less browser build', () => {
    expect(resolveIsDev(undefined, undefined)).toBe(false);
  });
});

describe('compat diagnostics', () => {
  let savedNodeEnv: string | undefined;

  beforeEach(() => {
    resetDiagnostics();
    savedNodeEnv = globalThis.process?.env?.NODE_ENV;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    if (globalThis.process?.env) {
      if (savedNodeEnv === undefined) delete globalThis.process.env.NODE_ENV;
      else globalThis.process.env.NODE_ENV = savedNodeEnv;
    }
    resetDiagnostics();
  });

  it('emits dev warnings at most once per key', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    emitOptionDiagnostic('statusBar');
    emitOptionDiagnostic('statusBar');
    emitApiDiagnostic('getFilterModel');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(emittedDiagnostics()).toEqual(['statusBar', 'api:getFilterModel']);
    warn.mockRestore();
  });

  it('stays silent in production hosts', () => {
    vi.stubEnv('DEV', false);
    if (globalThis.process?.env) globalThis.process.env.NODE_ENV = 'production';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    emitOptionDiagnostic('statusBar');
    emitApiDiagnostic('getFilterModel');
    expect(warn).not.toHaveBeenCalled();
    expect(emittedDiagnostics()).toEqual([]);
    warn.mockRestore();
  });

  // The true process-less end-to-end case runs against the built bundle in
  // scripts/verify/compat-dist-smoke.mjs (browser-processless-silent): under
  // vitest, import.meta.env is itself backed by the process global, so it
  // cannot be removed in-process without breaking the test runner.
});
