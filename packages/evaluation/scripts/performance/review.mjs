// Read-only preparation: no applications, AWS clients or load generators are started.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { sha256 } from './io.mjs';
import {
  automationHash,
  checkApproval,
  configHash,
  executorHash,
} from './runner.mjs';
import { buildPlan, validateConfig } from './schedule.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../..',
);
const git = (...args) =>
  execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
export async function reviewPackage(campaign) {
  if (
    campaign.mode !== 'collect' ||
    campaign.phases.length !== 1 ||
    campaign.plannedExecutions !== 200
  )
    throw new Error('Expected one official 200-position campaign');
  const config = campaign.phases[0].config;
  validateConfig(config, 'collect');
  const plan = buildPlan(config);
  const checkpointBudget = 52 * config.checkpointTimeoutSeconds;
  if (
    config.maxDurationSeconds < 200 * 90 + checkpointBudget + 2400 ||
    campaign.serviceMaxSeconds < config.maxDurationSeconds + 600 ||
    campaign.guestShutdownSeconds < campaign.serviceMaxSeconds + 1800 ||
    campaign.maxVmSeconds < campaign.guestShutdownSeconds + 1800 ||
    campaign.controllerGraceSeconds < 600
  )
    throw new Error(
      'Official deadlines do not reserve preparation, checkpoints and finalization',
    );
  const persistence = campaign.controllerProtection?.persistence;
  if (
    !persistence?.required ||
    persistence.manager !== 'user' ||
    persistence.restart !== 'no' ||
    persistence.runtimeMaxSeconds !== 43200 ||
    persistence.stopTimeoutSeconds !== 900 ||
    persistence.runtimeMaxSeconds <
      campaign.maxVmSeconds +
        campaign.canaryDeadlineSeconds +
        campaign.controllerGraceSeconds +
        1800
  )
    throw new Error('Reviewed persistent local controller policy is required');
  const trackedDirty = git('diff', '--name-only', 'HEAD');
  const untracked = git('ls-files', '--others', '--exclude-standard')
    .split('\n')
    .filter(Boolean);
  const evidence = 'docs/evaluation/reports/campaign.json';
  const excluded = [];
  for (const file of untracked) {
    if (file !== evidence)
      throw new Error(`Untracked file outside historical evidence: ${file}`);
    const digest = sha256(await readFile(path.join(root, file)));
    if (
      digest !==
      '25946056b2710bf2c3ba58cb0b8415bbac3448cb9626bb808b042f0ad7d132c7'
    )
      throw new Error(
        'Historical evidence changed; review exclusion before snapshot',
      );
    excluded.push({ path: file, sha256: digest, includedInSnapshot: false });
  }
  let baselineTagSha = null;
  try {
    baselineTagSha = git(
      'rev-parse',
      `refs/tags/${config.baselineTag ?? 'evaluation-baseline-v1'}^{commit}`,
    );
  } catch {
    /* Not yet tagged. */
  }
  const counts = {};
  const balance = {};
  for (let i = 0; i < plan.length; i += 4) {
    const block = plan.slice(i, i + 4);
    const key = `${block[0].scenario}/c${block[0].concurrency}`;
    balance[key] ??= {
      fastifyFirst: 0,
      expressFirst: 0,
      EFBeforeFN: 0,
      FNBeforeEF: 0,
      EEBeforeEN: 0,
      ENBeforeEE: 0,
    };
    balance[key][
      block[0].pairId.endsWith('fastify') ? 'fastifyFirst' : 'expressFirst'
    ]++;
    for (const [a, b] of [
      ['EF', 'FN'],
      ['EE', 'EN'],
    ]) {
      const first = block.findIndex((r) => r.treatment === a);
      const second = block.findIndex((r) => r.treatment === b);
      if (Math.abs(first - second) !== 1) throw new Error('Pair not adjacent');
      balance[key][first < second ? `${a}Before${b}` : `${b}Before${a}`]++;
    }
    for (const row of block)
      counts[`${key}/${row.treatment}`] =
        (counts[`${key}/${row.treatment}`] ?? 0) + 1;
  }
  if (
    Object.values(counts).some((n) => n !== 10) ||
    Object.values(balance).some((b) => Object.values(b).some((n) => n !== 5))
  )
    throw new Error('Unbalanced official matrix');
  return {
    artifactRole: 'PROPOSED_EXECUTION_PACKAGE_NOT_HUMAN_APPROVAL',
    sha: git('rev-parse', 'HEAD'),
    baselineTag: config.baselineTag ?? 'evaluation-baseline-v1',
    baselineTagSha,
    dirty: Boolean(trackedDirty),
    configHash: configHash(config),
    campaignHash: configHash(campaign),
    protocolHash: sha256(
      await readFile(
        path.join(root, 'docs/evaluation/evaluation-protocol-v0.3-draft.md'),
      ),
    ),
    executorHash: await executorHash(),
    automationHash: await automationHash(),
    matrixSha256: sha256(JSON.stringify(plan)),
    lockfileSha256: sha256(await readFile(path.join(root, 'pnpm-lock.yaml'))),
    planned: plan.length,
    blocks: plan.length / 4,
    pairs: plan.length / 2,
    counts,
    balance,
    excludedUntrackedEvidence: excluded,
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    const get = (flag) =>
      args.includes(flag) ? args[args.indexOf(flag) + 1] : null;
    const campaign = JSON.parse(
      await readFile(path.resolve(get('--campaign')), 'utf8'),
    );
    const review = await reviewPackage(campaign);
    if (get('--approval')) {
      const approval = JSON.parse(
        await readFile(path.resolve(get('--approval')), 'utf8'),
      );
      await checkApproval(campaign.phases[0].config, approval, review);
      if (approval.campaignHash !== review.campaignHash)
        throw new Error('Approval mismatch: campaignHash');
    }
    if (get('--matrix'))
      await writeFile(
        get('--matrix'),
        JSON.stringify(buildPlan(campaign.phases[0].config), null, 2) + '\n',
      );
    process.stdout.write(JSON.stringify(review, null, 2) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}
