import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { APPLICATIONS, dependencies } from '../boundaries.mjs';

import { inScope } from './scope.mjs';
export { inScope } from './scope.mjs';

export const pin = JSON.parse(
  await readFile(new URL('./toolchain.json', import.meta.url)),
);
export const components = [
  'domain',
  'application',
  'infrastructure',
  'presentation',
  'composition',
  'http',
  'initialization',
];
export const pairs = [
  ['EF', 'EE'],
  ['FN', 'EN'],
];
export const sha256 = (bytes) =>
  createHash('sha256').update(bytes).digest('hex');
export const ratio = (n, d) => (d === 0 ? null : n / d);
export const physicalLines = (text) =>
  text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
export const hostImport = (specifier) =>
  /^(fastify(?:\/|$)|@fastify\/|@elyum\/fastify(?:\/|$)|express(?:\/|$)|@elyum\/express(?:\/|$))/.test(
    specifier,
  );
export async function save(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, 2) + '\n');
}
export async function filesUnder(root, relative = '') {
  const files = [];
  for (const entry of (
    await readdir(path.join(root, relative), { withFileTypes: true })
  ).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = path.posix.join(relative, entry.name);
    if (entry.isSymbolicLink())
      throw new Error(`Symlink is not allowed: ${name}`);
    if (entry.isDirectory()) files.push(...(await filesUnder(root, name)));
    else files.push(name);
  }
  return files;
}

export async function inspect(root, manifest) {
  const issues = [];
  const records = new Map();
  for (const app of APPLICATIONS) {
    const prefix = `applications/${app.directory}/src/`;
    const actual = (await filesUnder(path.join(root, prefix)))
      .filter(inScope)
      .map((name) => prefix + name);
    for (const file of actual) {
      if (!/\.[cm]?[jt]sx?$/.test(file))
        issues.push(`Unsupported production file: ${file}`);
      const entries = manifest.files.filter((item) => item.file === file);
      if (entries.length !== 1) {
        issues.push(`Missing or duplicated inventory: ${file}`);
        continue;
      }
      const item = entries[0];
      const bytes = await readFile(path.join(root, file));
      if (
        !item.p1?.included ||
        item.application !== app.id ||
        !components.includes(item.component)
      )
        issues.push(`Invalid production classification: ${file}`);
      if (sha256(bytes) !== item.sha256) issues.push(`Stale hash: ${file}`);
      if (bytes.includes(0)) issues.push(`Binary production file: ${file}`);
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        issues.push(`Invalid UTF-8: ${file}`);
      }
      records.set(file, { ...item, bytes });
    }
  }
  for (const item of manifest.files)
    if (!records.has(item.file))
      issues.push(
        `Inventory outside production scope or missing: ${item.file}`,
      );
  for (const [source, target] of pairs) {
    const pair = `${source}->${target}`;
    const seen = new Set();
    for (const item of manifest.semanticMappings.filter(
      (row) => row.pair === pair,
    )) {
      if (!item.source && !item.target) issues.push(`Empty mapping: ${pair}`);
      for (const [side, app] of [
        ['source', source],
        ['target', target],
      ]) {
        const file = item[side];
        if (file === null) continue;
        const record = records.get(file);
        if (
          !record ||
          record.application !== app ||
          record.component !== item.component
        )
          issues.push(`Ambiguous ${side} mapping: ${pair}: ${file}`);
        if (seen.has(file))
          issues.push(`Duplicated correspondence: ${pair}: ${file}`);
        seen.add(file);
      }
    }
    for (const [file, item] of records)
      if ([source, target].includes(item.application) && !seen.has(file))
        issues.push(
          `Unmapped file (author decision required): ${pair}: ${file}`,
        );
  }
  for (const item of manifest.semanticMappings)
    if (!pairs.some(([a, b]) => item.pair === `${a}->${b}`))
      issues.push(`Unknown pair: ${item.pair}`);
  return { issues, records };
}

export function summarize(rows) {
  const sum = (field) => rows.reduce((n, row) => n + row[field], 0);
  const counts = Object.fromEntries(
    ['IDENTICAL', 'MODIFIED', 'ADDED', 'REMOVED'].map((state) => [
      state,
      rows.filter((row) => row.state === state).length,
    ]),
  );
  const sourceFiles = rows.filter((row) => row.source !== null).length;
  const targetFiles = rows.filter((row) => row.target !== null).length;
  const sourceSloc = sum('sourceSloc');
  const targetSloc = sum('targetSloc');
  const preservedSloc = sum('identicalSourceSloc');
  const added = sum('addedLines');
  const removed = sum('removedLines');
  const modifiedSourcePhysicalLines = sum('modifiedSourcePhysicalLines');
  const modifiedUnchangedPhysicalLines = sum('modifiedUnchangedPhysicalLines');
  return {
    counts,
    sourceFiles,
    targetFiles,
    sourceSloc,
    targetSloc,
    identicalSourceSloc: preservedSloc,
    identicalSlocFraction: ratio(preservedSloc, sourceSloc),
    identicalFileFraction: ratio(counts.IDENTICAL, sourceFiles),
    addedLines: added,
    removedLines: removed,
    churn: added + removed,
    churnPerSourceSloc: ratio(added + removed, sourceSloc),
    sourcePhysicalLines: sum('sourcePhysicalLines'),
    targetPhysicalLines: sum('targetPhysicalLines'),
    unchangedPhysicalLines: sum('unchangedPhysicalLines'),
    modifiedSourcePhysicalLines,
    modifiedUnchangedPhysicalLines,
    modifiedUnchangedPhysicalFraction: ratio(
      modifiedUnchangedPhysicalLines,
      modifiedSourcePhysicalLines,
    ),
    hostImportsRemoved: rows.reduce(
      (n, row) => n + row.hostImportsRemoved.length,
      0,
    ),
    hostImportsAdded: rows.reduce(
      (n, row) => n + row.hostImportsAdded.length,
      0,
    ),
  };
}

async function collectData({ root, manifest, out, cloc, metadata, mode }) {
  if (!['VALIDATION_ONLY', 'OFFICIAL'].includes(mode))
    throw new Error('An explicit collection mode is required');
  const { issues, records } = await inspect(root, manifest);
  if (issues.length) {
    await save(path.join(out, 'ambiguities.json'), {
      state: 'NEEDS_REVIEW',
      issues,
    });
    throw new Error('Ambiguous inventory; see ambiguities.json');
  }
  const commands = [];
  const run = async (binary, args, label, accepted = [0]) => {
    const command = [binary, ...args];
    const startedAt = new Date().toISOString();
    const result = spawnSync(binary, args, {
      encoding: 'utf8',
      cwd: out,
      maxBuffer: 32 * 1024 * 1024,
      timeout: 60000,
      env: {
        ...process.env,
        LC_ALL: 'C',
        LANG: 'C',
        TZ: 'UTC',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
      },
    });
    await mkdir(path.join(out, 'raw'), { recursive: true });
    await writeFile(
      path.join(out, 'raw', `${label}.stdout`),
      result.stdout ?? '',
    );
    await writeFile(
      path.join(out, 'raw', `${label}.stderr`),
      result.stderr ?? '',
    );
    commands.push({
      command,
      label,
      startedAt,
      endedAt: new Date().toISOString(),
      exitCode: result.status,
      error: result.error?.message ?? null,
    });
    await save(path.join(out, 'raw/commands.json'), commands);
    if (result.error || !accepted.includes(result.status))
      throw new Error(`Tool failed: ${label}`);
    return result.stdout;
  };
  cloc = path.resolve(cloc);
  if (sha256(await readFile(cloc)) !== pin.cloc.sha256)
    throw new Error('cloc executable hash mismatch');
  const version = (
    await run('perl', [cloc, '--version'], 'cloc-version')
  ).trim();
  if (version !== pin.cloc.version) throw new Error('cloc version mismatch');
  const gitVersion = (await run('git', ['--version'], 'git-version')).trim();
  const perlVersion = await run('perl', ['-e', 'print $^V'], 'perl-version');
  await save(path.join(out, 'inputs/component-map.json'), manifest);
  await save(path.join(out, 'inputs/metadata.json'), {
    ...metadata,
    mode,
    rulesVersion: pin.rulesVersion,
    toolchain: pin,
    tools: {
      cloc: version,
      git: gitVersion,
      perl: perlVersion,
      node: process.version,
    },
  });
  const empty = path.join(out, 'inputs/empty.ts');
  await writeFile(empty, '');
  const config = path.join(out, 'inputs/cloc-options.txt');
  await writeFile(config, '# Explicit empty config; ignore user defaults.\n');
  const measured = new Map();
  let index = 0;
  for (const [file, record] of records) {
    const target = path.join(out, 'inputs/source', file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, record.bytes);
    const label = `cloc-${String(++index).padStart(4, '0')}`;
    const raw = await run(
      'perl',
      [
        cloc,
        '--config',
        config,
        '--json',
        '--by-file',
        '--skip-uniqueness',
        '--quiet',
        target,
      ],
      label,
    );
    const parsed = JSON.parse(raw);
    const row = parsed[target];
    if (!row && record.bytes.toString().trim() !== '')
      throw new Error(`Missing cloc file count: ${file}`);
    const sloc = row?.code ?? 0;
    if (!Number.isSafeInteger(sloc) || sloc < 0)
      throw new Error(`Invalid cloc count: ${file}`);
    const found = dependencies(file, record.bytes.toString());
    if (found.computed.length)
      throw new Error(`Computed module loading: ${file}`);
    measured.set(file, {
      snapshot: target,
      sha256: record.sha256,
      sloc,
      blank: row?.blank ?? 0,
      comment: row?.comment ?? 0,
      physicalLines: physicalLines(record.bytes.toString()),
      clocSource: `raw/${label}.stdout`,
      clocEntry: target,
      hostImports: found.imports.filter(hostImport).sort(),
    });
  }
  const rows = [];
  index = 0;
  for (const mapping of manifest.semanticMappings) {
    const source =
      mapping.source === null ? null : measured.get(mapping.source);
    const target =
      mapping.target === null ? null : measured.get(mapping.target);
    const state = !source
      ? 'ADDED'
      : !target
        ? 'REMOVED'
        : source.sha256 === target.sha256
          ? 'IDENTICAL'
          : 'MODIFIED';
    const label = `diff-${String(++index).padStart(4, '0')}`;
    const common = [
      '--no-pager',
      'diff',
      '--no-index',
      '--no-renames',
      '--no-ext-diff',
      '--no-textconv',
      '--text',
      '--diff-algorithm=myers',
      '--no-indent-heuristic',
    ];
    const operands = [
      '--',
      source?.snapshot ?? empty,
      target?.snapshot ?? empty,
    ];
    const raw = await run(
      'git',
      [...common, '--numstat', ...operands],
      label + '-numstat',
      [0, 1],
    );
    await run(
      'git',
      [...common, '--unified=3', ...operands],
      label + '-patch',
      [0, 1],
    );
    const stats = raw.trim() ? raw.trim().split('\n') : [];
    if (stats.length > 1 || (stats[0] && !/^\d+\t\d+\t/.test(stats[0])))
      throw new Error(`Invalid numstat: ${label}`);
    const [addedLines, removedLines] = stats[0]
      ? stats[0].split('\t').slice(0, 2).map(Number)
      : [0, 0];
    const unchanged =
      source && target ? source.physicalLines - removedLines : 0;
    if (
      unchanged < 0 ||
      (source && target && unchanged !== target.physicalLines - addedLines)
    )
      throw new Error(`Line accounting mismatch: ${label}`);
    rows.push({
      ...mapping,
      state,
      pathChanged: Boolean(
        source &&
        target &&
        mapping.source.replace(/^applications\/[^/]+\/src\//, '') !==
          mapping.target.replace(/^applications\/[^/]+\/src\//, ''),
      ),
      sourceHash: source?.sha256 ?? null,
      targetHash: target?.sha256 ?? null,
      sourceSloc: source?.sloc ?? 0,
      targetSloc: target?.sloc ?? 0,
      sourceCounts: source
        ? { ...source, snapshot: path.relative(out, source.snapshot) }
        : null,
      targetCounts: target
        ? { ...target, snapshot: path.relative(out, target.snapshot) }
        : null,
      sourcePhysicalLines: source?.physicalLines ?? 0,
      targetPhysicalLines: target?.physicalLines ?? 0,
      addedLines,
      removedLines,
      churn: addedLines + removedLines,
      unchangedPhysicalLines: unchanged,
      modifiedSourcePhysicalLines:
        state === 'MODIFIED' ? source.physicalLines : 0,
      modifiedUnchangedPhysicalLines: state === 'MODIFIED' ? unchanged : 0,
      identicalSourceSloc: state === 'IDENTICAL' ? source.sloc : 0,
      identicalSlocFraction: ratio(
        state === 'IDENTICAL' ? source.sloc : 0,
        source?.sloc ?? 0,
      ),
      modifiedUnchangedPhysicalFraction:
        state === 'MODIFIED' ? ratio(unchanged, source.physicalLines) : null,
      hostImportsRemoved: (source?.hostImports ?? []).filter(
        (name) => !target?.hostImports.includes(name),
      ),
      hostImportsAdded: (target?.hostImports ?? []).filter(
        (name) => !source?.hostImports.includes(name),
      ),
      countingSources: {
        numstat: `raw/${label}-numstat.stdout`,
        patch: `raw/${label}-patch.stdout`,
        sourceSloc: source?.clocSource ?? null,
        targetSloc: target?.clocSource ?? null,
      },
    });
  }
  const tests = [];
  for (const name of await filesUnder(path.join(root, 'tests'))) {
    const file = `tests/${name}`;
    tests.push({
      file,
      sha256: sha256(await readFile(path.join(root, file))),
      includedInProductionMetrics: false,
    });
  }
  const data = {
    schemaVersion: 1,
    mode,
    metadata: JSON.parse(
      await readFile(path.join(out, 'inputs/metadata.json')),
    ),
    files: rows,
    tests: { kind: 'SEPARATE_SHARED_TEST_INVENTORY', files: tests },
    pairs: pairs.map(([a, b]) => {
      const pair = `${a}->${b}`;
      const selected = rows.filter((row) => row.pair === pair);
      return {
        pair,
        total: summarize(selected),
        components: components.map((component) => ({
          component,
          ...summarize(selected.filter((row) => row.component === component)),
        })),
        targetIntegrationFiles: selected
          .filter(
            (row) =>
              row.target &&
              ['composition', 'http', 'initialization'].includes(row.component),
          )
          .map((row) => ({
            file: row.target,
            component: row.component,
            state: row.state,
            sloc: row.targetSloc,
          })),
      };
    }),
  };
  await save(path.join(out, 'data.json'), data);
  return data;
}

export async function collect(options) {
  await mkdir(path.dirname(options.out), { recursive: true });
  await mkdir(options.out); // Never overwrite or resume a collection.
  try {
    return await collectData(options);
  } catch (error) {
    await save(path.join(options.out, 'failure.json'), {
      state: 'FAILED',
      mode: options.mode,
      reason: error.message,
    });
    throw error;
  }
}
