import { mkdir, readFile, writeFile } from 'node:fs/promises';

const read = path => readFile(path, 'utf8');
const parts = await Promise.all(['README.md', 'docs/ARCHITECTURE.md', 'docs/ROADMAP.md'].map(read));
await mkdir('apps/docs/public', { recursive: true });
await writeFile('apps/docs/public/llms.txt', parts.map(part => part.trimEnd()).join('\n\n') + '\n');
