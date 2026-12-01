import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { pin, save, sha256 } from '../portability/collector.mjs';
import { seal } from '../portability/report.mjs';

import { collectTrees } from './collector.mjs';
import { loadStart, runAcceptance } from './harness.mjs';
import { assertSupportStatus, checkPatch, git } from './patch.mjs';
import { regression } from './regression.mjs';
import { report } from './report.mjs';

const support = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const workspace = path.resolve(support, '../..');
const [command, ...args] = process.argv.slice(2);
function option(flag, required = true) {
  const i = args.indexOf(flag);
  if (i < 0 || !args[i + 1]) {
    if (required) throw new Error(`Missing ${flag}`);
    return undefined;
  }
  return args[i + 1];
}
if (command === 'verify' || command === 'collect')
  assertSupportStatus(
    git(workspace, 'status', '--porcelain', '--untracked-files=all'),
  );

const execution = async () => {
  const target = path.resolve(option('--target'));
  const scenario = option('--scenario');
  const treatment = option('--treatment');
  const config = JSON.parse(
    await readFile(path.resolve(option('--classification'))),
  );
  return { target, scenario, treatment, config };
};
if (command === 'plan') {
  process.stdout.write(
    await readFile(new URL('./executions.json', import.meta.url), 'utf8'),
  );
} else if (command === 'baseline-red') {
  const out = path.resolve(option('--out'));
  await mkdir(out);
  const rows = [];
  for (const scenario of ['M1', 'M2', 'M3'])
    for (const treatment of ['EF', 'FN']) {
      const results = await runAcceptance(
        loadStart(workspace, treatment),
        scenario,
      );
      const matched = results.every(
        (row) => row.state === row.baselineExpected,
      );
      const failed = results.filter(
        (row) => row.state === 'REQUIREMENT_FAILURE',
      ).length;
      rows.push({
        scenario,
        treatment,
        state: matched && failed > 0 ? 'EXPECTED_RED' : 'FAILED',
        results,
      });
    }
  await save(path.join(out, 'baseline-red.json'), {
    mode: 'PREPARATION',
    rows,
  });
  if (rows.some((row) => row.state !== 'EXPECTED_RED'))
    throw new Error('Baseline red proof did not match frozen expectations');
  process.stdout.write(
    'All six baseline checks are EXPECTED_RED; no harness errors.\n',
  );
} else if (command === 'regression') {
  const result = await regression({
    workspace: path.resolve(option('--target')),
    scenario: option('--scenario'),
    treatment: option('--treatment'),
    out: path.resolve(option('--out')),
    adapted: !args.includes('--baseline'),
  });
  process.exitCode = result.exitCode ?? 1;
} else if (command === 'check' || command === 'verify') {
  const { target, scenario, treatment, config } = await execution();
  const out = path.resolve(option('--out'));
  await mkdir(out, { recursive: true });
  const check = await checkPatch(target, scenario, treatment, config);
  await save(path.join(out, 'check.json'), check);
  if (command === 'verify') {
    const common = await runAcceptance(loadStart(target, treatment), scenario);
    await save(path.join(out, 'common.json'), common);
    const reg = await regression({
      workspace: target,
      scenario,
      treatment,
      out: path.join(out, 'regression'),
    });
    const localRoot = `tests/e1-local/${scenario}-${treatment}`;
    const requiredTitle =
      scenario === 'M1'
        ? 'M1 domain invariant contract'
        : scenario === 'M3'
          ? 'M3 asynchronous use-case context contract'
          : null;
    let local = {
      state: 'MANUAL_ARCHITECTURE_REVIEW_PENDING',
      requiredTitle,
      exitCode: 0,
    };
    {
      const jsonFile = path.join(out, 'local-tests.json');
      const cmd = [
        'pnpm',
        'exec',
        'vitest',
        'run',
        'tests/domain',
        'tests/application',
        'tests/fastify',
        localRoot,
        '--reporter=json',
        '--outputFile',
        jsonFile,
      ];
      const result = spawnSync(cmd[0], cmd.slice(1), {
        cwd: path.join(target, 'packages/evaluation'),
        encoding: 'utf8',
        timeout: 120000,
        env: { ...process.env, ELYUM_E1_SUPPORT: support },
      });
      await writeFile(
        path.join(out, 'local-tests.stdout'),
        result.stdout ?? '',
      );
      await writeFile(
        path.join(out, 'local-tests.stderr'),
        result.stderr ?? '',
      );
      let results;
      try {
        results = JSON.parse(await readFile(jsonFile));
      } catch {
        results = {};
      }
      const assertions = (results.testResults ?? []).flatMap(
        (row) => row.assertionResults ?? [],
      );
      const matched =
        !requiredTitle ||
        assertions.some(
          (row) => row.title === requiredTitle && row.status === 'passed',
        );
      local = {
        state:
          result.status === 0 && matched
            ? 'PASSED_PENDING_AUTHOR_SOURCE_REVIEW'
            : 'FAILED',
        exitCode: result.status,
        requiredTitle,
        matched,
        command: cmd,
      };
    }
    const receipt = {
      ...check,
      classificationSha256: sha256(
        await readFile(path.resolve(option('--classification'))),
      ),
      supportSha: git(workspace, 'rev-parse', 'HEAD'),
      commonPassed: common.every((row) => row.state === 'PASS'),
      regressionPassed: reg.exitCode === 0,
      local,
      state:
        common.every((row) => row.state === 'PASS') &&
        reg.exitCode === 0 &&
        local.exitCode === 0 &&
        (!requiredTitle || local.matched)
          ? 'PASSED'
          : 'FAILED',
    };
    await save(path.join(out, 'verification.json'), receipt);
    if (receipt.state !== 'PASSED') process.exitCode = 1;
  }
} else if (command === 'report') {
  await report(path.resolve(option('--run')));
} else if (command === 'collect') {
  const { target, scenario, treatment, config } = await execution();
  const out = path.resolve(option('--out'));
  const check = await checkPatch(target, scenario, treatment, config, true);
  const evidence = JSON.parse(
    await readFile(path.resolve(option('--verification'))),
  );
  if (
    evidence.state !== 'PASSED' ||
    evidence.patchSha !== check.patchSha ||
    evidence.scenario !== scenario ||
    evidence.treatment !== treatment ||
    evidence.classificationSha256 !==
      sha256(await readFile(path.resolve(option('--classification')))) ||
    evidence.supportSha !== git(workspace, 'rev-parse', 'HEAD')
  )
    throw new Error(
      'Fresh verification for this exact patch/support/classification is required',
    );
  const beforeRoot = path.join(
    os.tmpdir(),
    `elyum-e1-baseline-${process.pid}-${Date.now()}`,
  );
  await mkdir(beforeRoot);
  const files = git(
    target,
    'ls-tree',
    '-r',
    '--name-only',
    pin.baselineSha,
    '--',
    `packages/evaluation/${check.productionRoot}`,
    'packages/evaluation/tests',
  )
    .split('\n')
    .filter(Boolean);
  for (const file of files) {
    const local = file.replace(/^packages\/evaluation\//, '');
    const dest = path.join(beforeRoot, local);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(
      dest,
      execFileSync('git', ['show', `${pin.baselineSha}:${file}`], {
        cwd: target,
      }),
    );
  }
  const data = await collectTrees({
    beforeRoot,
    afterRoot: path.join(target, 'packages/evaluation'),
    productionRoot: check.productionRoot,
    classification: config,
    cloc: path.resolve(option('--cloc')),
    out,
    mode: 'OFFICIAL',
    metadata: {
      ...check,
      verification: evidence,
      supportSha: git(workspace, 'rev-parse', 'HEAD'),
    },
  });
  const full = execFileSync(
    'git',
    [
      'diff',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      '--binary',
      '--full-index',
      '--diff-algorithm=myers',
      '--no-indent-heuristic',
      pin.baselineSha,
      'HEAD',
    ],
    { cwd: target },
  );
  await writeFile(path.join(out, 'raw/repository-full.patch'), full);
  await writeFile(
    path.join(out, 'raw/repository-full-numstat.stdout'),
    execFileSync(
      'git',
      [
        'diff',
        '--numstat',
        '--no-renames',
        '--no-ext-diff',
        '--no-textconv',
        '--diff-algorithm=myers',
        '--no-indent-heuristic',
        pin.baselineSha,
        'HEAD',
      ],
      { cwd: target },
    ),
  );
  await report(out, false);
  await save(path.join(out, 'completion.json'), {
    state: 'COLLECTED_FOR_AUTHOR_REVIEW',
    mode: data.mode,
  });
  await seal(out);
} else
  throw new Error(
    'Use plan, baseline-red, regression, check, verify, collect or report',
  );
