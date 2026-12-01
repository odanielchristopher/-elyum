import { AsyncLocalStorage } from 'node:async_hooks';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  collectTrees,
  ledger,
} from '../../scripts/modifiability/collector.mjs';
import {
  acceptance,
  IDS,
  routeMatrix,
} from '../../scripts/modifiability/contracts.mjs';
import { runAcceptance } from '../../scripts/modifiability/harness.mjs';
import {
  assertM1Domain,
  assertM3UseCaseOverlap,
} from '../../scripts/modifiability/local-criteria.mjs';
import {
  assertPatchPaths,
  assertSupportStatus,
} from '../../scripts/modifiability/patch.mjs';
import { adaptRegression } from '../../scripts/modifiability/regression.mjs';
import { report } from '../../scripts/modifiability/report.mjs';
import { seal, verify } from '../../scripts/portability/report.mjs';

const temporary = [];
const productionRoot = 'applications/elyum-fastify/src';
async function fixtures() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'elyum-e1-controlled-'));
  temporary.push(root);
  for (const side of ['before', 'after'])
    await mkdir(path.join(root, side, 'tests/e1-local/M1-EF'), {
      recursive: true,
    });
  const before = {
    'domain/a.ts': 'export const a = 1;\nexport const b = 2;\n',
    'application/service.ts': 'export const service = 1;\n',
    'domain/move.ts': 'export const moved = 1;\n',
    'infrastructure/removed.ts': 'export const removed = 1;\n',
    'domain/comment.ts': '// before\nexport const c = 1;\n',
  };
  const after = {
    'domain/a.ts': 'export const a = 3;\nexport const b = 2;\n',
    'application/service.ts': 'export const service = 2;\n',
    'domain/renamed.ts': before['domain/move.ts'],
    'fastify/policy.ts':
      'import type { FastifyInstance } from "fastify";\nexport const policy = 1;\n',
    'domain/comment.ts': '// after\nexport const c = 1;\n',
  };
  for (const [side, files] of [
    ['before', before],
    ['after', after],
  ]) {
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(root, side, productionRoot, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, text);
    }
    await writeFile(
      path.join(root, side, 'tests/e1-local/M1-EF/domain.spec.ts'),
      `export const check = ${side === 'before' ? 1 : 2};\n`,
    );
  }
  const classification = {
    renames: [
      {
        source: productionRoot + '/domain/move.ts',
        target: productionRoot + '/domain/renamed.ts',
      },
    ],
    files: {
      [productionRoot + '/domain/renamed.ts']: {
        component: 'domain',
        responsibility: 'renamed concept',
      },
      [productionRoot + '/fastify/policy.ts']: {
        component: 'http',
        responsibility: 'policy integration',
      },
      'tests/e1-local/M1-EF/domain.spec.ts': {
        component: 'tests',
        responsibility: 'domain invariant',
        scenario: 'M1',
        treatment: 'EF',
      },
    },
  };
  return {
    root,
    beforeRoot: path.join(root, 'before'),
    afterRoot: path.join(root, 'after'),
    classification,
    productionRoot,
    out: path.join(root, 'validation'),
    metadata: { scenario: 'CONTROLLED', treatment: 'FIXTURE' },
    mode: 'VALIDATION_ONLY',
    cloc: process.env.ELYUM_P1_CLOC,
  };
}
afterEach(async () => {
  await Promise.all(
    temporary.splice(0).map((p) => rm(p, { recursive: true, force: true })),
  );
});

it('should freeze unique treatment-neutral HTTP cases and the complete role matrix', () => {
  expect(routeMatrix).toHaveLength(8);
  for (const cases of Object.values(acceptance))
    expect(new Set(cases.map((row) => row.id)).size).toBe(cases.length);
  expect(acceptance.M2).toHaveLength(40);
  expect(acceptance.M1.some((row) => row.id === 'M1-valid-200')).toBe(true);
  expect(
    acceptance.M3.some((row) => row.id === 'M3-concurrent-http-identities'),
  ).toBe(true);
});
it('should distinguish a startup failure from absent scenario requirements', async () => {
  const results = await runAcceptance(async () => {
    throw new Error('Startup fixture failure');
  }, 'M1');
  expect(results.every((row) => row.state === 'HARNESS_ERROR')).toBe(true);
});
it('should refuse a regression adaptation when its frozen source no longer matches', () => {
  expect(() =>
    adaptRegression('M1', 'baseline-contract.spec.ts', 'changed test'),
  ).toThrow('Frozen regression adaptation mismatch');
});
it('should keep localized and distributed changes explicit without similarity matching', () => {
  const before = new Map([
    [productionRoot + '/domain/a.ts', Buffer.from('a')],
    [productionRoot + '/application/b.ts', Buffer.from('b')],
  ]);
  const one = new Map(before);
  one.set(productionRoot + '/domain/a.ts', Buffer.from('c'));
  expect(ledger(before, one, productionRoot, {}).mappings).toHaveLength(1);
  one.set(productionRoot + '/application/b.ts', Buffer.from('d'));
  expect(
    new Set(
      ledger(before, one, productionRoot, {}).mappings.map(
        (row) => row.component,
      ),
    ),
  ).toEqual(new Set(['domain', 'application']));
});
it('should require explicit responsibility and rename decisions for identical delete/add', () => {
  const before = new Map([
    [productionRoot + '/domain/a.ts', Buffer.from('same')],
  ]);
  const after = new Map([
    [productionRoot + '/domain/b.ts', Buffer.from('same')],
  ]);
  const result = ledger(before, after, productionRoot, {});
  expect(result.issues.some((issue) => issue.includes('responsibility'))).toBe(
    true,
  );
  expect(
    result.issues.some((issue) => issue.includes('explicit decision')),
  ).toBe(true);
});
it('should require frozen support while preserving the excluded historical campaign file', () => {
  expect(() =>
    assertSupportStatus('?? docs/evaluation/reports/campaign.json'),
  ).not.toThrow();
  expect(() =>
    assertSupportStatus(
      ' M packages/evaluation/scripts/modifiability/contracts.mjs',
    ),
  ).toThrow('support must be clean');
});
it('should forbid framework, other-treatment, dependency and common-test drift in scenario branches', () => {
  for (const file of [
    'packages/core/src/index.ts',
    'pnpm-lock.yaml',
    'packages/evaluation/applications/elyum-express/src/index.ts',
    'packages/evaluation/tests/acceptance/baseline-contract.spec.ts',
    'packages/evaluation/manifests/component-map.json',
  ])
    expect(() =>
      assertPatchPaths([file], 'M1', 'EF', productionRoot, {}),
    ).toThrow('outside scenario scope');
  expect(() =>
    assertPatchPaths(
      ['packages/evaluation/tests/e1-local/M1-EF/domain.spec.ts'],
      'M1',
      'EF',
      productionRoot,
      {},
    ),
  ).toThrow('ownership');
  expect(() =>
    assertPatchPaths(
      [`packages/evaluation/${productionRoot}/domain/order.ts`],
      'M1',
      'EF',
      productionRoot,
      {},
    ),
  ).not.toThrow();
});
it('should reject a domain bridge that merely preserves the old permissive cancellation', () => {
  expect(() =>
    assertM1Domain({
      restoreCancelled: () => ({}),
      restoreConfirmed: () => ({}),
      reason: () => undefined,
      tryMutateExposedCancellation: () => {},
      transition: () => ({}),
      cancel: () => ({}),
      pending: () => ({}),
    }),
  ).toThrow();
});

async function contextFixture(probe, isolated) {
  // A tiny test server verifies the criterion, not an EF/FN scenario implementation.
  const storage = new AsyncLocalStorage();
  let globalId;
  const server = createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    const id = req.headers['x-request-id'];
    globalId = id;
    const execute = async () => {
      try {
        await probe(body, () => (isolated ? storage.getStore() : globalId));
        res.writeHead(200, {
          'content-type': 'application/json',
          'x-request-source': 'evaluation',
          'x-request-id': id,
        });
        res.end('{}');
      } catch (error) {
        res.writeHead(500);
        res.end(error.message);
      }
    };
    if (isolated) await storage.run(id, execute);
    else await execute();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
it('should require real HTTP use-case overlap and reject cross-request contamination', async () => {
  const observed = await assertM3UseCaseOverlap((probe) =>
    contextFixture(probe, true),
  );
  expect(observed.map((row) => row.before).sort()).toEqual([...IDS].sort());
  await expect(
    assertM3UseCaseOverlap((probe) => contextFixture(probe, false)),
  ).rejects.toThrow();
});

describe.skipIf(!process.env.ELYUM_P1_CLOC)(
  'E1 pinned cloc/Git controlled validation',
  () => {
    it('should reconcile production and tests, explicit renames, raw counters and regenerated reports', async () => {
      const options = await fixtures();
      const data = await collectTrees(options);
      expect(data.production.baselineProductionSloc).toBe(6);
      expect(data.production.counts).toEqual({
        ADDED: 1,
        REMOVED: 1,
        RENAMED: 1,
        MODIFIED: 3,
      });
      expect(data.production.addedLines).toBe(5);
      expect(data.production.removedLines).toBe(4);
      expect(data.production.churn).toBe(9);
      expect(data.production.churnPerBaselineProductionSloc).toBe(1.5);
      expect(data.tests.churn).toBe(2);
      expect(data.tests.baselineProductionSloc).toBeNull();
      expect(data.production.importsAdded).toBe(1);
      expect(data.files.find((row) => row.state === 'RENAMED').churn).toBe(0);
      expect(data.authorReview.formattingCandidates).toEqual([
        productionRoot + '/domain/comment.ts',
      ]);
      expect(
        data.components
          .filter((row) => row.kind === 'PRODUCTION')
          .reduce((n, row) => n + row.churn, 0),
      ).toBe(9);
      await report(options.out, false);
      await seal(options.out);
      const first = await readFile(path.join(options.out, 'summary.md'));
      await report(options.out);
      expect(await readFile(path.join(options.out, 'summary.md'))).toEqual(
        first,
      );
      await verify(options.out);
      if (process.env.ELYUM_E1_VALIDATION_OUT)
        await cp(options.out, process.env.ELYUM_E1_VALIDATION_OUT, {
          recursive: true,
          force: false,
          errorOnExist: true,
        });
      await writeFile(
        path.join(options.out, data.files[0].numstatSource),
        'corrupt',
      );
      await expect(report(options.out)).rejects.toThrow('Integrity mismatch');
    });
    it('should stop without aggregates when new responsibilities are missing', async () => {
      const options = await fixtures();
      options.classification.files = {};
      await expect(collectTrees(options)).rejects.toThrow(
        'Classification requires review',
      );
      await expect(
        readFile(path.join(options.out, 'data.json')),
      ).rejects.toThrow();
    });
  },
);
