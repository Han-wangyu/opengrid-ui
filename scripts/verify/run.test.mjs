import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const runner = join(here, 'run.mjs');
const repoRoot = join(here, '..', '..');
const verificationDir = join(repoRoot, 'artifacts', 'verification');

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

  it('rejects empty, separator-bearing, uppercase, leading-hyphen and overlong arguments', async () => {
    const overlong = `a${'b'.repeat(64)}`;
    for (const arg of ['', 'm6/../m5', 'm6.json', 'M6', '--help', overlong]) {
      const { code } = await runGate(arg);
      expect(code).toBe(2);
    }
    // On case-insensitive APFS/NTFS an uppercase "M6" would clobber the green
    // m6.json; rejection means the committed-green report must stay intact.
    const m6Report = join(verificationDir, 'm6.json');
    if (existsSync(m6Report)) {
      expect(JSON.parse(readFileSync(m6Report, 'utf8')).ok).toBe(true);
    }
    expect(existsSync(join(verificationDir, '--help.json'))).toBe(false);
  });

  it('still admits a well-formed unknown gate into the milestone branch', async () => {
    // Unique per process so parallel test workers never fight over one path.
    const gateName = `bogus-gate-${process.pid}-${Date.now()}`;
    const reportPath = join(verificationDir, `${gateName}.json`);
    rmSync(reportPath, { force: true });
    try {
      const { code } = await runGate(gateName);
      // Well-formed names pass validation; the unimplemented suite exits 1.
      expect(code).toBe(1);
      expect(existsSync(reportPath)).toBe(true);
    } finally {
      rmSync(reportPath, { force: true });
    }
  });
});
