import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { APPLICATIONS } from '../../scripts/boundaries.mjs';
import {
  collect,
  inScope,
  inspect,
  pairs,
  physicalLines,
  pin,
  ratio,
  save,
  sha256,
  summarize,
} from '../../scripts/portability/collector.mjs';
import { report, seal, verify } from '../../scripts/portability/report.mjs';

const temporary = [];
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'elyum-p1-controlled-'));
  temporary.push(root);
  const manifest = { schemaVersion: 2, files: [], semanticMappings: [] };
  await mkdir(path.join(root, 'tests'), { recursive: true });
  await writeFile(
    path.join(root, 'tests/external.spec.ts'),
    '// Not production\n',
  );
  async function file(id, name, component, text) {
    const app = APPLICATIONS.find((item) => item.id === id);
    const file = `applications/${app.directory}/src/${name}`;
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), text);
    manifest.files.push({
      application: id,
      file,
      component,
      sha256: sha256(text),
      p1: { included: true },
    });
    return file;
  }
  for (const [source, target] of pairs) {
    for (const [a, b, component, before, after] of [
      [
        'domain/same.ts',
        'domain/same.ts',
        'domain',
        '// same\nexport const same = 1;\n',
        '// same\nexport const same = 1;\n',
      ],
      [
        'presentation/old.ts',
        'presentation/new.ts',
        'presentation',
        'export const marker = 1;\n',
        'export const marker = 1;\n',
      ],
      [
        'fastify/index.ts',
        'express/index.ts',
        'http',
        'import type { FastifyInstance } from "fastify";\n// retained comment\nexport const shared = 1;\nexport const value = 2;\n',
        'import type { Express } from "express";\n// retained comment\nexport const shared = 1;\nexport const value = 3;\n',
      ],
      [
        'infrastructure/removed.ts',
        null,
        'infrastructure',
        'export const removed = true;\n',
        null,
      ],
      [
        null,
        'composition.ts',
        'composition',
        null,
        'export const added = true;\n',
      ],
    ])
      manifest.semanticMappings.push({
        pair: `${source}->${target}`,
        component,
        source: a === null ? null : await file(source, a, component, before),
        target: b === null ? null : await file(target, b, component, after),
      });
  }
  for (const app of APPLICATIONS) {
    const ignored = path.join(
      root,
      `applications/${app.directory}/src/tests/ignored.ts`,
    );
    await mkdir(path.dirname(ignored), { recursive: true });
    await writeFile(ignored, 'throw new Error("not production");\n');
  }
  return { root, manifest };
}
afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe('P1 explicit semantic inventory', () => {
  it('should cover all production including launchers without route selection', async () => {
    const manifest = JSON.parse(
      await readFile(
        new URL('../../manifests/component-map.json', import.meta.url),
      ),
    );
    expect(manifest.p1.scope).toBe('COMPLETE_REFERENCE_APPLICATION');
    expect(manifest.p1).not.toHaveProperty('selectedRoutes');
    for (const app of APPLICATIONS)
      for (const name of ['index.ts', 'main.ts']) {
        const item = manifest.files.find(
          (file) => file.file === `applications/${app.directory}/src/${name}`,
        );
        expect(item.p1.included).toBe(true);
        expect(item.component).toBe('initialization');
      }
  });
  it('should accept renamed semantic peers and explicitly absent sides', async () => {
    const { root, manifest } = await fixture();
    expect((await inspect(root, manifest)).issues).toEqual([]);
  });
  it.each([
    'tests/a.ts',
    '__tests__/a.ts',
    'a.spec.ts',
    'a.test.js',
    'fixtures/a.ts',
    'scripts/a.ts',
    'dist/a.js',
    'node_modules/a.ts',
    'README.md',
    'a.d.ts',
  ])('should exclude %s from production', (name) =>
    expect(inScope(name)).toBe(false),
  );
  it('should require author review for missing mappings rather than guess similarity', async () => {
    const { root, manifest } = await fixture();
    manifest.semanticMappings.shift();
    const out = path.join(root, 'ambiguous');
    await expect(
      collect({
        root,
        manifest,
        out,
        cloc: 'not-called',
        mode: 'VALIDATION_ONLY',
      }),
    ).rejects.toThrow('Ambiguous inventory');
    const result = JSON.parse(
      await readFile(path.join(out, 'ambiguities.json')),
    );
    expect(result.state).toBe('NEEDS_REVIEW');
    expect(result.issues.some((item) => item.includes('Unmapped file'))).toBe(
      true,
    );
    await expect(readFile(path.join(out, 'data.json'))).rejects.toThrow();
  });
  it('should reject duplicate correspondences, stale hashes and excluded mappings', async () => {
    const { root, manifest } = await fixture();
    manifest.semanticMappings.push(manifest.semanticMappings[0]);
    manifest.files[0].sha256 = '0'.repeat(64);
    manifest.semanticMappings.push({
      pair: 'EF->EE',
      component: 'http',
      source: 'tests/external.spec.ts',
      target: null,
    });
    const { issues } = await inspect(root, manifest);
    expect(
      issues.some((item) => item.includes('Duplicated correspondence')),
    ).toBe(true);
    expect(issues.some((item) => item.includes('Stale hash'))).toBe(true);
    expect(issues.some((item) => item.includes('Ambiguous source'))).toBe(true);
  });
  it('should reject cross-component correspondence as ambiguous', async () => {
    const { root, manifest } = await fixture();
    manifest.semanticMappings[0].component = 'http';
    expect(
      (await inspect(root, manifest)).issues.some((item) =>
        item.includes('Ambiguous'),
      ),
    ).toBe(true);
  });
  it('should count unterminated physical lines and keep zero denominators null', () => {
    expect([
      physicalLines(''),
      physicalLines('x'),
      physicalLines('x\n'),
      physicalLines('x\n\n'),
    ]).toEqual([0, 1, 1, 2]);
    expect(ratio(0, 0)).toBeNull();
    expect(ratio(1, 2)).toBe(0.5);
  });
});

// External tool is deliberately opt-in in the ordinary suite; test:p1 requires it.
describe.skipIf(!process.env.ELYUM_P1_CLOC)(
  'P1 pinned cloc and real Git integration — controlled files only',
  () => {
    it('should preserve every file count, raw evidence and reproducible totals in both pairs', async () => {
      // Arrange: only disposable, synthetic trees; never the reference applications.
      const { root, manifest } = await fixture();
      const out = path.join(root, 'validated');
      // Act: run the exact collector used by the future official command.
      const data = await collect({
        root,
        manifest,
        out,
        cloc: process.env.ELYUM_P1_CLOC,
        mode: 'VALIDATION_ONLY',
        metadata: { baselineTag: 'CONTROLLED_FIXTURE', baselineSha: null },
      });
      await report(out, false);
      await seal(out);
      // Assert: hand-counted expectations, not snapshots of calculated values.
      expect(data.mode).toBe('VALIDATION_ONLY');
      expect(data.files).toHaveLength(10);
      for (const pair of data.pairs) {
        expect(pair.total.counts).toEqual({
          IDENTICAL: 2,
          MODIFIED: 1,
          ADDED: 1,
          REMOVED: 1,
        });
        expect(pair.total.sourceSloc).toBe(6);
        expect(pair.total.targetSloc).toBe(6);
        expect(pair.total.identicalSourceSloc).toBe(2);
        expect(pair.total.identicalSlocFraction).toBe(1 / 3);
        expect(pair.total.identicalFileFraction).toBe(0.5);
        expect(pair.total.addedLines).toBe(3);
        expect(pair.total.removedLines).toBe(3);
        expect(pair.total.churn).toBe(6);
        expect(pair.total.unchangedPhysicalLines).toBe(5);
        expect(pair.total.modifiedUnchangedPhysicalLines).toBe(2);
        expect(pair.total.modifiedSourcePhysicalLines).toBe(4);
        expect(pair.total.modifiedUnchangedPhysicalFraction).toBe(0.5);
        expect(pair.total.hostImportsRemoved).toBe(1);
        expect(pair.total.hostImportsAdded).toBe(1);
        const rows = data.files.filter((row) => row.pair === pair.pair);
        expect(
          pair.components.reduce((sum, item) => sum + item.sourceSloc, 0),
        ).toBe(6);
        expect(pair.components.reduce((sum, item) => sum + item.churn, 0)).toBe(
          6,
        );
        expect(pair.total).toEqual(summarize(rows));
        expect(
          rows.filter((row) => row.pathChanged && row.state === 'IDENTICAL'),
        ).toHaveLength(1);
        expect(
          rows.find((row) => row.state === 'MODIFIED').hostImportsRemoved,
        ).toEqual(['fastify']);
        expect(
          rows.find((row) => row.state === 'MODIFIED').hostImportsAdded,
        ).toEqual(['express']);
      }
      expect(data.tests.files).toHaveLength(1);
      expect(data.tests.files[0].includedInProductionMetrics).toBe(false);
      const previous = await readFile(path.join(out, 'summary.md'));
      await report(out);
      expect(await readFile(path.join(out, 'summary.md'))).toEqual(previous);
      await verify(out);
      if (process.env.ELYUM_P1_VALIDATION_OUT) {
        await cp(out, process.env.ELYUM_P1_VALIDATION_OUT, {
          recursive: true,
          errorOnExist: true,
          force: false,
        });
      }
      const row = data.files[0];
      await writeFile(
        path.join(out, row.countingSources.numstat),
        'tampered\n',
      );
      await expect(report(out)).rejects.toThrow('Integrity mismatch');
    });
    it('should refuse a wrong cloc binary before generating metrics or accepting an existing output', async () => {
      const { root, manifest } = await fixture();
      const cloc = path.join(root, 'fake.pl');
      await writeFile(cloc, 'print "2.06";');
      const out = path.join(root, 'failed');
      await expect(
        collect({
          root,
          manifest,
          out,
          cloc,
          mode: 'VALIDATION_ONLY',
          metadata: {},
        }),
      ).rejects.toThrow('hash mismatch');
      await expect(readFile(path.join(out, 'data.json'))).rejects.toThrow();
      await expect(
        collect({
          root,
          manifest,
          out,
          cloc,
          mode: 'VALIDATION_ONLY',
          metadata: {},
        }),
      ).rejects.toThrow();
      expect(pin.cloc.version).toBe('2.06');
    });
    it('should retain empty production files and detect comment-only changes without treating them as preserved SLOC', async () => {
      const { root, manifest } = await fixture();
      for (const item of manifest.files.filter(
        (row) => row.component === 'domain',
      )) {
        const text =
          item.application === 'EF'
            ? '// changed comment\nexport const same = 1;\n'
            : item.application === 'EE'
              ? '// other comment\nexport const same = 1;\n'
              : '';
        await writeFile(path.join(root, item.file), text);
        item.sha256 = sha256(text);
      }
      const data = await collect({
        root,
        manifest,
        out: path.join(root, 'empty-and-comments'),
        cloc: process.env.ELYUM_P1_CLOC,
        mode: 'VALIDATION_ONLY',
        metadata: {},
      });
      const changed = data.files.find(
        (row) => row.component === 'domain' && row.pair === 'EF->EE',
      );
      expect(changed.state).toBe('MODIFIED');
      expect(changed.sourceSloc).toBe(1);
      expect(changed.identicalSourceSloc).toBe(0);
      expect(changed.modifiedUnchangedPhysicalLines).toBe(1);
      const empty = data.files.find(
        (row) => row.component === 'domain' && row.pair === 'FN->EN',
      );
      expect(empty.state).toBe('IDENTICAL');
      expect(empty.sourceSloc).toBe(0);
      expect(empty.identicalSlocFraction).toBeNull();
      expect(empty.churn).toBe(0);
    });
    it('should reject inconsistent machine-readable aggregates even when an inventory was resealed', async () => {
      const { root, manifest } = await fixture();
      const out = path.join(root, 'aggregates');
      const data = await collect({
        root,
        manifest,
        out,
        cloc: process.env.ELYUM_P1_CLOC,
        mode: 'VALIDATION_ONLY',
        metadata: {},
      });
      data.pairs[0].total.sourceSloc = 999;
      await save(path.join(out, 'data.json'), data);
      await seal(out);
      await expect(report(out)).rejects.toThrow('Aggregate mismatch');
    });
  },
);
