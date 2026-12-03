import { spawn } from 'node:child_process';

export function run(command, args, { cwd, silent = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let errors = '';
    child.stdout.on('data', data => {
      output += data;
      if (!silent) process.stderr.write(data);
    });
    child.stderr.on('data', data => {
      errors += data;
      if (!silent) process.stderr.write(data);
    });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) resolve(output);
      else reject(new Error(`${command} ${args.join(' ')} exited ${code}${silent ? '\n' + errors + output : ''}`));
    });
  });
}
