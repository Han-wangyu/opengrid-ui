import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const runner = join(here, 'run.mjs');
const repoRoot = join(here, '..', '..');

function runGate(arg) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [runner, arg], { cwd: repoRoot });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.on('close', (code) => resolve({ code, stderr }));
  });
}

describe('verify runner gate validation', () => {
  it('rejects traversal-shaped gate names with exit 2 and no report file', async () => {
    const { code, stderr } = await runGate('../../escape');
    expect(code).toBe(2);
    expect(stderr).toMatch(/Invalid gate name/);
    // Neither the repo root nor artifacts/ may receive the escaped write.
    expect(existsSync(join(repoRoot, 'escape.json'))).toBe(false);
    expect(existsSync(join(repoRoot, 'artifacts', 'escape.json'))).toBe(false);
    expect(existsSync(join(repoRoot, 'artifacts', 'verification', '..', '..', 'escape.json'))).toBe(false);
  });

  it('rejects empty and separator-bearing arguments before any work runs', async () => {
    for (const arg of ['', 'm6/../m5', 'm6.json']) {
      const { code } = await runGate(arg);
      expect(code).toBe(2);
    }
  });

  it('still admits a well-formed unknown gate into the milestone branch', async () => {
    const reportPath = join(repoRoot, 'artifacts', 'verification', 'bogus-gate.json');
    rmSync(reportPath, { force: true });
    const { code } = await runGate('bogus-gate');
    // Well-formed names pass validation; the unimplemented suite exits 1.
    expect(code).toBe(1);
    expect(existsSync(reportPath)).toBe(true);
    rmSync(reportPath, { force: true });
  });
});
