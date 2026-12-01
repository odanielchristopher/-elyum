import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { seal, verify } from '../portability/report.mjs';

import { totals } from './collector.mjs';

export async function report(out, validate = true) {
  if (validate) await verify(out);
  const data = JSON.parse(await readFile(path.join(out, 'data.json')));
  for (const baseline of data.baselineFiles) {
    const raw = JSON.parse(await readFile(path.join(out, baseline.source)));
    if ((raw[baseline.entry]?.code ?? 0) !== baseline.sloc)
      throw new Error('Baseline cloc mismatch');
  }
  for (const row of data.files) {
    const raw = (
      await readFile(path.join(out, row.numstatSource), 'utf8')
    ).trim();
    const [a, d] = raw ? raw.split('\t').slice(0, 2).map(Number) : [0, 0];
    if (a !== row.addedLines || d !== row.removedLines || a + d !== row.churn)
      throw new Error('Raw numstat mismatch');
  }
  const sloc = data.baselineFiles.reduce((n, row) => n + row.sloc, 0);
  for (const kind of ['PRODUCTION', 'TESTS'])
    if (
      JSON.stringify(totals(data.files, sloc, kind)) !==
      JSON.stringify(kind === 'PRODUCTION' ? data.production : data.tests)
    )
      throw new Error('Aggregate mismatch');
  for (const component of data.components) {
    const { kind, component: name, ...counts } = component;
    if (
      JSON.stringify(
        totals(
          data.files.filter((row) => row.component === name),
          sloc,
          kind,
        ),
      ) !== JSON.stringify(counts)
    )
      throw new Error('Component aggregate mismatch');
  }
  const text = [
    '# E1 — structural patch report',
    '',
    `Mode: ${data.mode}; scenario/treatment: ${data.metadata.scenario}/${data.metadata.treatment}.`,
    `Baseline: ${data.metadata.baselineTag ?? 'controlled fixture'} @ ${data.metadata.baselineSha ?? 'controlled fixture'}.`,
    `cloc ${data.metadata.tools.cloc}; ${data.metadata.tools.git}; Node ${data.metadata.tools.node}.`,
    '',
    'Physical Git lines include comments/whitespace; baseline SLOC is cloc code. Tests are separate. No productivity or composite score.',
    'Renames use explicit correspondence. Full raw diff may represent them as delete/add; aligned numstat is the churn source.',
    '',
    '| Set | Added/removed/renamed/modified files | A/D/churn | Baseline production SLOC | Churn/baseline production SLOC |',
    '| --- | --- | ---: | ---: | ---: |',
  ];
  for (const [kind, value] of [
    ['PRODUCTION', data.production],
    ['TESTS', data.tests],
  ])
    text.push(
      `| ${kind} | ${Object.values(value.counts).join('/')} | ${value.addedLines}/${value.removedLines}/${value.churn} | ${value.baselineProductionSloc} | ${value.churnPerBaselineProductionSloc} |`,
    );
  text.push(
    '',
    '| File before | File after | Set/component/responsibility | State | A/D/churn | Imports −/+ | Formatting/comment candidate |',
    '| --- | --- | --- | --- | ---: | --- | --- |',
  );
  for (const row of data.files)
    text.push(
      `| ${row.source ?? '∅'} | ${row.target ?? '∅'} | ${row.kind}/${row.component}/${row.responsibility} | ${row.state} | ${row.addedLines}/${row.removedLines}/${row.churn} | ${JSON.stringify(row.importsRemoved)}/${JSON.stringify(row.importsAdded)} | ${row.reviewFormatting} |`,
    );
  text.push(
    '',
    '## Components',
    '',
    '| Set/component | Touched files | A/D/churn |',
    '| --- | ---: | ---: |',
  );
  for (const row of data.components)
    text.push(
      `| ${row.kind}/${row.component} | ${row.touchedFiles} | ${row.addedLines}/${row.removedLines}/${row.churn} |`,
    );
  text.push(
    '',
    'Architectural concepts and causal interpretation require author review. Formatting candidates remain in every total.',
    'Baseline cloc per file is preserved in data.json/baselineFiles; numstat sources and patches are linked per file.',
    '',
  );
  await writeFile(path.join(out, 'summary.md'), text.join('\n'));
  const csv = async (name, rows) => {
    const keys = Object.keys(rows[0] ?? {});
    const quote = (x) => `"${String(x ?? '').replaceAll('"', '""')}"`;
    await writeFile(
      path.join(out, name),
      [
        keys.join(','),
        ...rows.map((row) =>
          keys
            .map((key) =>
              quote(
                typeof row[key] === 'object'
                  ? JSON.stringify(row[key])
                  : row[key],
              ),
            )
            .join(','),
        ),
      ].join('\n') + '\n',
    );
  };
  await csv('files.csv', data.files);
  await csv('components.csv', data.components);
  if (validate) await seal(out);
}
