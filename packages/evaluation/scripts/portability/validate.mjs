import { spawnSync } from 'node:child_process';

if (!process.env.ELYUM_P1_CLOC)
  throw new Error(
    'test:p1 requires ELYUM_P1_CLOC with the pinned cloc 2.06 executable; no integration tests may be skipped',
  );
const result = spawnSync(
  'pnpm',
  ['exec', 'vitest', 'run', 'tests/portability'],
  { stdio: 'inherit', env: process.env },
);
process.exitCode = result.status ?? 1;
