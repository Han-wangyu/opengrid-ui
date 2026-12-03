import { cp } from 'node:fs/promises';

await cp('../benchmark/dist', 'dist/benchmark', { recursive: true });
await cp('../../skills/opengrid/SKILL.md', 'dist/agent-skill.md');
