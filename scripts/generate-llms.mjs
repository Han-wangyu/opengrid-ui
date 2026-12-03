import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path/posix';

const source = 'https://github.com/Han-wangyu/opengrid-ui';
const files = ['README.md', 'docs/ARCHITECTURE.md', 'docs/ROADMAP.md'];
const parts = await Promise.all(files.map(async file => {
  const contents = await readFile(file, 'utf8');
  return contents.trimEnd().replace(/\]\((?![\w+.-]+:|\/|#)([^\s)]+)\)/g, (_, link) => {
    const target = join(dirname(file), link);
    const view = link.endsWith('/') ? 'tree' : 'blob';
    return `](${source}/${view}/main/${target})`;
  });
}));
await mkdir('apps/docs/public', { recursive: true });
await writeFile('apps/docs/public/llms.txt', parts.join('\n\n') + '\n');
