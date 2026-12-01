import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { pin, save, sha256 } from '../portability/collector.mjs';

import { REASON } from './contracts.mjs';
import { treatments } from './harness.mjs';

const support = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
export const regressionFiles = [
  'tests/fixtures/baseline.fixture.ts',
  'tests/helpers/application.helper.ts',
  'tests/helpers/response.helper.ts',
  'tests/acceptance/baseline-contract.spec.ts',
  'tests/acceptance/baseline-smoke.spec.ts',
  'tests/equivalence/baseline-equivalence.spec.ts',
];
export function adaptRegression(scenario, file, text) {
  const changes = [];
  function replace(from, to, expected = 1) {
    const count = text.split(from).length - 1;
    if (count !== expected)
      throw new Error(
        `Frozen regression adaptation mismatch: ${scenario}/${file}`,
      );
    text = text.replaceAll(from, to);
    changes.push({ from, to, count });
  }
  if (scenario === 'M1' && file.endsWith('baseline-contract.spec.ts')) {
    replace(
      '              ignored: true,',
      `              ignored: true,\n              ...(status === 'cancelled' ? { cancellation: { reason: '${REASON}' } } : {}),`,
    );
    replace(
      'expect(updated).toEqual({ ...order, status });',
      `expect(updated).toEqual({ ...order, status, ...(status === 'cancelled' ? { cancellation: { reason: '${REASON}' } } : {}) });`,
    );
    replace(
      '                status: target,',
      `                status: target,\n                ...(target === 'cancelled' ? { cancellation: { reason: '${REASON}' } } : {}),`,
    );
  }
  if (scenario === 'M2' && file.endsWith('application.helper.ts')) {
    replace(
      '    method,\n    ...(body',
      "    method,\n    headers: { authorization: 'Bearer admin-token' },\n    ...(body",
    );
    replace(
      "headers: { 'content-type': 'application/json' },",
      "headers: { 'content-type': 'application/json', authorization: 'Bearer admin-token' },",
    );
  }
  if (scenario === 'M2' && file.endsWith('baseline-contract.spec.ts'))
    replace(
      "headers: { 'content-type': 'application/json' },",
      "headers: { 'content-type': 'application/json', authorization: 'Bearer admin-token' },",
    );
  return { text, changes };
}

export async function regression({
  workspace,
  scenario,
  treatment,
  out,
  adapted = true,
}) {
  await mkdir(out, { recursive: true });
  const records = [];
  for (const file of regressionFiles) {
    const original = execFileSync(
      'git',
      ['show', `${pin.baselineSha}:packages/evaluation/${file}`],
      { cwd: workspace, encoding: 'utf8' },
    );
    const result = adapted
      ? adaptRegression(scenario, file, original)
      : { text: original, changes: [] };
    let text = result.text;
    if (file.endsWith('baseline.fixture.ts'))
      text = text.replace(
        /export const VARIANTS: Variant\[\] = \[[\s\S]*?\];/,
        `export const VARIANTS: Variant[] = ['${treatments[treatment]}'];`,
      );
    if (file.endsWith('baseline-smoke.spec.ts'))
      text = text.replace(
        /const variants: Variant\[\] = \[[\s\S]*?\];/,
        `const variants: Variant[] = ['${treatments[treatment]}'];`,
      );
    const destination = path.join(out, file);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, text);
    records.push({
      file,
      baselineSha256: sha256(original),
      generatedSha256: sha256(text),
      adaptations: result.changes,
    });
  }
  await writeFile(path.join(out, 'package.json'), '{"private":true}\n');
  await symlink(
    path.join(workspace, 'packages/evaluation/dist'),
    path.join(out, 'dist'),
    'dir',
  );
  await symlink(
    path.join(support, 'node_modules'),
    path.join(out, 'node_modules'),
    'dir',
  );
  const config = path.join(out, 'vitest.config.mjs');
  const metadata = path.join(
    support,
    'node_modules/reflect-metadata/Reflect.js',
  );
  await writeFile(
    config,
    `export default ${JSON.stringify({ root: out, test: { include: ['tests/acceptance/*.spec.ts', 'tests/equivalence/*.spec.ts'], setupFiles: [metadata], testTimeout: 10000 } })};\n`,
  );
  const command = ['pnpm', 'exec', 'vitest', 'run', '--config', config];
  const result = spawnSync(command[0], command.slice(1), {
    cwd: support,
    encoding: 'utf8',
    timeout: 120000,
    maxBuffer: 8 * 1024 * 1024,
  });
  await writeFile(path.join(out, 'stdout.log'), result.stdout ?? '');
  await writeFile(path.join(out, 'stderr.log'), result.stderr ?? '');
  const receipt = {
    scenario,
    treatment,
    adapted,
    command,
    exitCode: result.status,
    error: result.error?.message ?? null,
    files: records,
  };
  await save(path.join(out, 'receipt.json'), receipt);
  return receipt;
}
