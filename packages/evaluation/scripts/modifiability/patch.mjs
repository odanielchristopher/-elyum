import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { auditRepository } from '../boundaries.mjs';
import { pin, sha256 } from '../portability/collector.mjs';

import { treatments } from './harness.mjs';

export function git(workspace, ...args) {
  return execFileSync('git', args, {
    cwd: workspace,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
export async function checkPatch(
  workspace,
  scenario,
  treatment,
  classification = {},
  committed = false,
) {
  if (!['M1', 'M2', 'M3'].includes(scenario) || !treatments[treatment])
    throw new Error('Unknown execution');
  if (
    git(workspace, 'rev-parse', `${pin.baselineTag}^{commit}`) !==
    pin.baselineSha
  )
    throw new Error('Baseline tag mismatch');
  git(workspace, 'merge-base', '--is-ancestor', pin.baselineSha, 'HEAD');
  if (git(workspace, 'rev-list', '--merges', `${pin.baselineSha}..HEAD`))
    throw new Error('Scenario branch must not merge other patches');
  const root = path.join(workspace, 'packages/evaluation');
  const productionRoot = `applications/${treatments[treatment]}/src`;
  const changes = git(
    workspace,
    'diff',
    '--name-only',
    pin.baselineSha,
    ...(committed ? ['HEAD'] : []),
  )
    .split('\n')
    .filter(Boolean);
  const untracked = git(workspace, 'ls-files', '--others', '--exclude-standard')
    .split('\n')
    .filter(Boolean);
  if (committed && git(workspace, 'status', '--porcelain'))
    throw new Error('Patch collection requires a clean committed worktree');
  assertPatchPaths(
    [...changes, ...untracked],
    scenario,
    treatment,
    productionRoot,
    classification,
  );
  for (const name of [
    'applications.json',
    'component-map.json',
    'provenance.json',
  ]) {
    const file = `packages/evaluation/manifests/${name}`;
    const frozen = execFileSync('git', ['show', `${pin.baselineSha}:${file}`], {
      cwd: workspace,
    });
    if (sha256(await readFile(path.join(workspace, file))) !== sha256(frozen))
      throw new Error(
        `Historical baseline manifest must remain frozen: ${name}`,
      );
  }
  const issues = await auditRepository(root);
  if (issues.length) throw new Error(issues.join('\n'));
  return {
    state: 'PASSED',
    scenario,
    treatment,
    baselineTag: pin.baselineTag,
    baselineSha: pin.baselineSha,
    patchSha: git(workspace, 'rev-parse', 'HEAD'),
    productionRoot,
    changedPaths: changes,
    frozenManifestsVerified: true,
    boundariesVerified: true,
  };
}

export function assertPatchPaths(
  paths,
  scenario,
  treatment,
  productionRoot,
  classification,
) {
  for (const file of new Set(paths)) {
    if (file.startsWith(`packages/evaluation/${productionRoot}/`)) continue;
    const local = file.replace(/^packages\/evaluation\//, '');
    if (
      [
        `tests/e1-local/${scenario}-${treatment}/`,
        'tests/domain/',
        'tests/application/',
        'tests/fastify/',
      ].some((prefix) => local.startsWith(prefix))
    ) {
      const role = classification.files?.[local];
      if (role?.scenario !== scenario || role?.treatment !== treatment)
        throw new Error(`Test ownership required: ${local}`);
      continue;
    }
    if (file.startsWith('docs/') || file.endsWith('.md')) continue;
    throw new Error(`Change outside scenario scope: ${file}`);
  }
}

export function assertSupportStatus(status) {
  const rows = status.trim().split('\n').filter(Boolean);
  if (rows.some((row) => row !== '?? docs/evaluation/reports/campaign.json'))
    throw new Error(
      'Versioned E1 support must be clean before verification or collection',
    );
}
