import { spawnSync } from 'node:child_process';

if (!process.env.ELYUM_P1_CLOC)
  throw new Error('test:e1 requires the pinned cloc via ELYUM_P1_CLOC');
const result = spawnSync(
  'pnpm',
  ['exec', 'vitest', 'run', 'tests/modifiability'],
  { stdio: 'inherit', env: process.env },
);
process.exitCode = result.status ?? 1;
