import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import ts from 'typescript';

import { dependencies } from '../boundaries.mjs';
import {
  components,
  filesUnder,
  inScope,
  pin,
  ratio,
  save,
  sha256,
} from '../portability/collector.mjs';

export const specificImport = (name) =>
  /^(@elyum\/|fastify(?:\/|$)|@fastify\/)/.test(name);
function tokens(text) {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    true,
    ts.LanguageVariant.Standard,
    text,
  );
  const values = [];
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken)
    values.push([scanner.getToken(), scanner.getTokenText()]);
  return JSON.stringify(values);
}
function baselineRole(file, productionRoot) {
  if (!file.startsWith(productionRoot + '/'))
    return { component: 'tests', responsibility: 'local test' };
  const relative = file.slice(productionRoot.length + 1);
  const layer = relative.split('/')[0];
  const component = [
    'domain',
    'application',
    'infrastructure',
    'presentation',
  ].includes(layer)
    ? layer
    : layer === 'di' || relative === 'composition.ts'
      ? 'composition'
      : layer === 'fastify'
        ? 'http'
        : ['index.ts', 'main.ts'].includes(relative)
          ? 'initialization'
          : null;
  return {
    component,
    responsibility: `baseline:${path.posix.dirname(relative)}`,
  };
}
async function tree(root, productionRoot) {
  const found = new Map();
  for (const dir of [productionRoot, 'tests']) {
    for (const name of await filesUnder(path.join(root, dir))) {
      if (dir === productionRoot && !inScope(name)) continue;
      if (!/\.[cm]?[jt]sx?$/.test(name)) {
        if (dir === productionRoot)
          throw new Error(`Unsupported production file: ${name}`);
        continue;
      }
      const file = `${dir}/${name}`;
      const bytes = await readFile(path.join(root, file));
      if (bytes.includes(0))
        throw new Error(`Binary source is not supported: ${file}`);
      new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      found.set(file, bytes);
    }
  }
  return found;
}
export function ledger(before, after, productionRoot, classification) {
  const issues = [];
  const mappings = [];
  const used = new Set();
  for (const { source, target } of classification.renames ?? []) {
    if (
      !before.has(source) ||
      after.has(source) ||
      !after.has(target) ||
      before.has(target) ||
      used.has(source) ||
      used.has(target)
    )
      issues.push(`Ambiguous rename: ${source} -> ${target}`);
    mappings.push({ source, target, state: 'RENAMED' });
    used.add(source);
    used.add(target);
  }
  for (const file of new Set([...before.keys(), ...after.keys()])) {
    if (used.has(file)) continue;
    const a = before.get(file);
    const b = after.get(file);
    if (a && b && a.equals(b)) continue;
    mappings.push({
      source: a ? file : null,
      target: b ? file : null,
      state: !a ? 'ADDED' : !b ? 'REMOVED' : 'MODIFIED',
    });
  }
  for (const mapping of mappings) {
    const file = mapping.target ?? mapping.source;
    const kind = file.startsWith(productionRoot + '/') ? 'PRODUCTION' : 'TESTS';
    const role =
      classification.files?.[file] ??
      baselineRole(mapping.source ?? file, productionRoot);
    if (
      (mapping.source === null ||
        mapping.state === 'RENAMED' ||
        kind === 'TESTS') &&
      !classification.files?.[file]
    )
      issues.push(`Explicit responsibility required: ${file}`);
    if (
      !role?.component ||
      !role?.responsibility ||
      ![
        ...components,
        'tests',
        ...(classification.newComponents ?? []),
      ].includes(role.component)
    )
      issues.push(`Unknown component/responsibility: ${file}`);
    if (
      mapping.source &&
      mapping.source.startsWith(productionRoot + '/') !==
        (kind === 'PRODUCTION')
    )
      issues.push(`Rename crosses production/test boundary: ${file}`);
    if (
      (kind === 'PRODUCTION' && role.component === 'tests') ||
      (kind === 'TESTS' && role.component !== 'tests') ||
      !/^[a-z][a-z0-9-]*$/.test(role.component ?? '')
    )
      issues.push(`Production/test component mismatch: ${file}`);
    Object.assign(mapping, {
      component: role.component,
      responsibility: role.responsibility,
      kind,
    });
  }
  for (const a of mappings.filter((row) => row.state === 'REMOVED'))
    for (const b of mappings.filter((row) => row.state === 'ADDED')) {
      if (
        before.get(a.source).equals(after.get(b.target)) &&
        !(classification.confirmedAddRemove ?? []).some(
          (row) => row.source === a.source && row.target === b.target,
        )
      )
        issues.push(
          `Identical add/remove requires explicit decision: ${a.source} -> ${b.target}`,
        );
    }
  return { mappings, issues };
}
export function totals(rows, baselineSloc, kind) {
  const selected = rows.filter((row) => row.kind === kind);
  const counts = Object.fromEntries(
    ['ADDED', 'REMOVED', 'RENAMED', 'MODIFIED'].map((state) => [
      state,
      selected.filter((row) => row.state === state).length,
    ]),
  );
  const addedLines = selected.reduce((n, row) => n + row.addedLines, 0);
  const removedLines = selected.reduce((n, row) => n + row.removedLines, 0);
  return {
    counts,
    touchedFiles: selected.length,
    addedLines,
    removedLines,
    churn: addedLines + removedLines,
    baselineProductionSloc: kind === 'PRODUCTION' ? baselineSloc : null,
    churnPerBaselineProductionSloc:
      kind === 'PRODUCTION'
        ? ratio(addedLines + removedLines, baselineSloc)
        : null,
    importsAdded: selected.reduce((n, row) => n + row.importsAdded.length, 0),
    importsRemoved: selected.reduce(
      (n, row) => n + row.importsRemoved.length,
      0,
    ),
  };
}
export async function collectTrees({
  beforeRoot,
  afterRoot,
  productionRoot,
  classification,
  cloc,
  out,
  metadata,
  mode,
}) {
  await mkdir(path.dirname(out), { recursive: true });
  await mkdir(out);
  try {
    if (!['VALIDATION_ONLY', 'OFFICIAL'].includes(mode))
      throw new Error('Explicit mode required');
    const before = await tree(beforeRoot, productionRoot);
    const after = await tree(afterRoot, productionRoot);
    const planned = ledger(before, after, productionRoot, classification);
    if (planned.issues.length) {
      await save(path.join(out, 'ambiguities.json'), planned);
      throw new Error('Classification requires review');
    }
    const commands = [];
    async function run(command, label, accepted = [0]) {
      const startedAt = new Date().toISOString();
      const result = spawnSync(command[0], command.slice(1), {
        cwd: out,
        encoding: 'utf8',
        timeout: 60000,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          LC_ALL: 'C',
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: '/dev/null',
        },
      });
      await mkdir(path.join(out, 'raw'), { recursive: true });
      for (const stream of ['stdout', 'stderr'])
        await writeFile(
          path.join(out, 'raw', `${label}.${stream}`),
          result[stream] ?? '',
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
        throw new Error(`Tool failure: ${label}`);
      return result.stdout;
    }
    if (sha256(await readFile(cloc)) !== pin.cloc.sha256)
      throw new Error('cloc hash mismatch');
    const clocVersion = (
      await run(['perl', cloc, '--version'], 'cloc-version')
    ).trim();
    if (clocVersion !== pin.cloc.version)
      throw new Error('cloc version mismatch');
    const gitVersion = (await run(['git', '--version'], 'git-version')).trim();
    const perlVersion = (
      await run(['perl', '-e', 'print $^V'], 'perl-version')
    ).trim();
    await save(path.join(out, 'metadata.json'), {
      ...metadata,
      mode,
      rules: 'e1-structural-v1',
      tools: {
        cloc: clocVersion,
        perl: perlVersion,
        clocSha256: pin.cloc.sha256,
        git: gitVersion,
        node: process.version,
      },
    });
    await save(path.join(out, 'classification.json'), classification);
    for (const [side, files] of [
      ['before', before],
      ['after', after],
    ])
      for (const [file, bytes] of files) {
        const dest = path.join(out, 'inputs', side, file);
        await mkdir(path.dirname(dest), { recursive: true });
        await writeFile(dest, bytes);
      }
    const empty = path.join(out, 'inputs/empty.ts');
    await writeFile(empty, '');
    const config = path.join(out, 'inputs/cloc-config.txt');
    await writeFile(config, '# Ignore ambient options\n');
    let counter = 0;
    async function sloc(side, file) {
      const snapshot = path.join('inputs', side, file);
      const absolute = path.join(out, snapshot);
      const label = `cloc-${++counter}`;
      const raw = JSON.parse(
        await run(
          [
            'perl',
            cloc,
            '--config',
            config,
            '--json',
            '--by-file',
            '--skip-uniqueness',
            '--quiet',
            absolute,
          ],
          label,
        ),
      );
      if (!raw[absolute] && (await readFile(absolute, 'utf8')).trim())
        throw new Error(`Missing cloc row: ${file}`);
      return {
        file,
        snapshot,
        sloc: raw[absolute]?.code ?? 0,
        sha256: sha256(await readFile(absolute)),
        source: `raw/${label}.stdout`,
        entry: absolute,
      };
    }
    const baselineFiles = [];
    for (const file of before.keys())
      if (file.startsWith(productionRoot + '/'))
        baselineFiles.push(await sloc('before', file));
    const baselineSloc = baselineFiles.reduce((n, row) => n + row.sloc, 0);
    const options = [
      'git',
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
    await run(
      [
        ...options,
        '--binary',
        '--full-index',
        '--',
        path.join(out, 'inputs/before'),
        path.join(out, 'inputs/after'),
      ],
      'snapshot-full-patch',
      [0, 1],
    );
    await run(
      [
        ...options,
        '--numstat',
        '--',
        path.join(out, 'inputs/before'),
        path.join(out, 'inputs/after'),
      ],
      'snapshot-full-numstat',
      [0, 1],
    );
    const rows = [];
    for (const [index, mapping] of planned.mappings.entries()) {
      const source = mapping.source ? before.get(mapping.source) : null;
      const target = mapping.target ? after.get(mapping.target) : null;
      const label = `file-${index + 1}`;
      const left = mapping.source
        ? path.join(out, 'inputs/before', mapping.source)
        : empty;
      const right = mapping.target
        ? path.join(out, 'inputs/after', mapping.target)
        : empty;
      const numstat = (
        await run(
          [...options, '--numstat', '--', left, right],
          label + '-numstat',
          [0, 1],
        )
      ).trim();
      await run(
        [...options, '--binary', '--full-index', '--', left, right],
        label + '-patch',
        [0, 1],
      );
      if (numstat && !/^\d+\t\d+\t[^\n]+$/.test(numstat))
        throw new Error('Invalid aligned numstat');
      const [addedLines, removedLines] = numstat
        ? numstat.split('\t').slice(0, 2).map(Number)
        : [0, 0];
      const imports = (bytes) => {
        if (!bytes) return [];
        const found = dependencies('source.ts', bytes.toString());
        if (found.computed.length) throw new Error('Computed module loading');
        return found.imports.filter(specificImport);
      };
      const previous = imports(source);
      const next = imports(target);
      rows.push({
        ...mapping,
        sourceHash: source ? sha256(source) : null,
        targetHash: target ? sha256(target) : null,
        addedLines,
        removedLines,
        churn: addedLines + removedLines,
        importsAdded: next.filter((name) => !previous.includes(name)),
        importsRemoved: previous.filter((name) => !next.includes(name)),
        reviewFormatting: Boolean(
          source &&
          target &&
          !source.equals(target) &&
          tokens(source.toString()) === tokens(target.toString()),
        ),
        numstatSource: `raw/${label}-numstat.stdout`,
        patchSource: `raw/${label}-patch.stdout`,
      });
    }
    const data = {
      schemaVersion: 1,
      mode,
      metadata: JSON.parse(await readFile(path.join(out, 'metadata.json'))),
      baselineFiles,
      files: rows,
      production: totals(rows, baselineSloc, 'PRODUCTION'),
      tests: totals(rows, baselineSloc, 'TESTS'),
      components: [
        ...new Set(rows.map((row) => `${row.kind}/${row.component}`)),
      ].map((key) => {
        const [kind, component] = key.split('/');
        return {
          kind,
          component,
          ...totals(
            rows.filter((row) => row.component === component),
            baselineSloc,
            kind,
          ),
        };
      }),
      authorReview: {
        architectureConcepts: 'NOT_AUTOMATICALLY_INFERRED',
        formattingCandidates: rows
          .filter((row) => row.reviewFormatting)
          .map((row) => row.target),
        responsibilities: [...new Set(rows.map((row) => row.responsibility))],
      },
    };
    await save(path.join(out, 'data.json'), data);
    return data;
  } catch (error) {
    await save(path.join(out, 'failure.json'), {
      state: 'FAILED',
      reason: error.message,
    });
    throw error;
  }
}
