import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  filesUnder,
  physicalLines,
  save,
  sha256,
  summarize,
} from './collector.mjs';

export async function seal(directory) {
  const files = [];
  for (const file of await filesUnder(directory)) {
    if (file === 'inventory.json') continue;
    const bytes = await readFile(path.join(directory, file));
    files.push({ file, bytes: bytes.length, sha256: sha256(bytes) });
  }
  await save(path.join(directory, 'inventory.json'), {
    schemaVersion: 1,
    files,
  });
}

export async function verify(directory) {
  const inventory = JSON.parse(
    await readFile(path.join(directory, 'inventory.json')),
  );
  const actual = (await filesUnder(directory))
    .filter((file) => file !== 'inventory.json')
    .sort();
  if (
    JSON.stringify(actual) !==
    JSON.stringify(inventory.files.map((item) => item.file).sort())
  )
    throw new Error('Integrity inventory file list mismatch');
  for (const item of inventory.files) {
    if (path.isAbsolute(item.file) || item.file.split('/').includes('..'))
      throw new Error('Unsafe inventory path');
    const bytes = await readFile(path.join(directory, item.file));
    if (bytes.length !== item.bytes || sha256(bytes) !== item.sha256)
      throw new Error(`Integrity mismatch: ${item.file}`);
  }
}
const csvValue = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
async function csv(directory, name, rows) {
  const keys = Object.keys(rows[0] ?? {});
  await writeFile(
    path.join(directory, name),
    [
      keys.join(','),
      ...rows.map((row) => keys.map((key) => csvValue(row[key])).join(',')),
    ].join('\n') + '\n',
  );
}

// Re-read the original counters without invoking Git, cloc or application code.
async function validateRawRows(directory, data) {
  for (const row of data.files) {
    for (const side of ['source', 'target']) {
      const count = row[`${side}Counts`];
      if (!count) {
        if (row[side] !== null || row[`${side}Sloc`] !== 0)
          throw new Error('Absent-side accounting mismatch');
        continue;
      }
      const bytes = await readFile(path.join(directory, count.snapshot));
      const raw = JSON.parse(
        await readFile(path.join(directory, count.clocSource)),
      );
      if (
        sha256(bytes) !== row[`${side}Hash`] ||
        physicalLines(bytes.toString()) !== row[`${side}PhysicalLines`] ||
        (raw[count.clocEntry]?.code ?? 0) !== row[`${side}Sloc`]
      )
        throw new Error(`Raw file counter mismatch: ${row[side]}`);
    }
    const raw = (
      await readFile(path.join(directory, row.countingSources.numstat), 'utf8')
    ).trim();
    const [added, removed] = raw
      ? raw.split('\t').slice(0, 2).map(Number)
      : [0, 0];
    if (
      added !== row.addedLines ||
      removed !== row.removedLines ||
      added + removed !== row.churn
    )
      throw new Error(`Raw numstat mismatch: ${row.source}`);
    const state =
      row.source === null
        ? 'ADDED'
        : row.target === null
          ? 'REMOVED'
          : row.sourceHash === row.targetHash
            ? 'IDENTICAL'
            : 'MODIFIED';
    if (
      state !== row.state ||
      (state === 'IDENTICAL' ? row.sourceSloc : 0) !== row.identicalSourceSloc
    )
      throw new Error('Raw classification mismatch');
  }
}

export async function report(directory, checkIntegrity = true) {
  if (checkIntegrity) await verify(directory);
  const data = JSON.parse(await readFile(path.join(directory, 'data.json')));
  await validateRawRows(directory, data);
  const text = [
    '# P1 — comparação estrutural',
    '',
    `Mode: ${data.mode}; rules: ${data.metadata.rulesVersion}.`,
    `Baseline: ${data.metadata.baselineTag} @ ${data.metadata.baselineSha}.`,
    `Collector SHA: ${data.metadata.collectorSha ?? 'controlled fixture'}.`,
    `cloc ${data.metadata.tools.cloc}; ${data.metadata.tools.git}; Node ${data.metadata.tools.node}; Perl ${data.metadata.tools.perl}.`,
    '',
    'SLOC conta código segundo cloc; churn e linhas inalteradas contam linhas físicas (incluem comentários/brancos).',
    'SLOC estritamente preservado inclui somente arquivos byte a byte idênticos. Frações com denominador zero: null.',
    'Mapeamento explícito, inclusive caminhos distintos; classificação sujeita à revisão do autor. Não mede tempo ou produtividade.',
    '',
    'Escopo completo de produção: domain/application/infrastructure/presentation/composition/http/initialization.',
    'Testes, fixtures, scripts, docs, dependências, lockfiles e build excluídos. Testes inventariados separadamente em data.json.',
    'Fontes por arquivo: JSON cloc, numstat, patch e snapshot em inputs/source. Comandos e códigos em raw/commands.json.',
    '',
  ];
  const componentRows = [];
  for (const pair of data.pairs) {
    const rows = data.files.filter((row) => row.pair === pair.pair);
    if (JSON.stringify(summarize(rows)) !== JSON.stringify(pair.total))
      throw new Error(`Aggregate mismatch: ${pair.pair}`);
    text.push(
      `## ${pair.pair}`,
      '',
      '| Componente | Arquivos origem/destino | Idênticos/modificados/adicionados/removidos | SLOC origem/destino | SLOC idêntico / origem | A/D/churn | Inalteradas em modificados / físicas de origem modificada | Imports −/+ |',
      '| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const component of [
      ...pair.components,
      { component: 'TOTAL', ...pair.total },
    ]) {
      const selected =
        component.component === 'TOTAL'
          ? rows
          : rows.filter((row) => row.component === component.component);
      const { component: _component, ...counts } = component;
      if (JSON.stringify(summarize(selected)) !== JSON.stringify(counts))
        throw new Error(
          `Component aggregate mismatch: ${pair.pair}/${component.component}`,
        );
      const c = component.counts;
      text.push(
        `| ${component.component} | ${component.sourceFiles}/${component.targetFiles} | ${c.IDENTICAL}/${c.MODIFIED}/${c.ADDED}/${c.REMOVED} | ${component.sourceSloc}/${component.targetSloc} | ${component.identicalSourceSloc}/${component.sourceSloc} (${component.identicalSlocFraction}) | ${component.addedLines}/${component.removedLines}/${component.churn} | ${component.modifiedUnchangedPhysicalLines}/${component.modifiedSourcePhysicalLines} (${component.modifiedUnchangedPhysicalFraction}) | ${component.hostImportsRemoved}/${component.hostImportsAdded} |`,
      );
      componentRows.push({
        pair: pair.pair,
        component: component.component,
        ...counts,
        ...c,
        counts: undefined,
      });
    }
    text.push(
      '',
      '### Conferência por arquivo',
      '',
      '| Origem | Destino | Componente/estado | SHA origem/destino | SLOC origem/destino | A/D/churn | Linhas inalteradas em modificado | Numstat |',
      '| --- | --- | --- | --- | ---: | ---: | ---: | --- |',
    );
    for (const row of rows)
      text.push(
        `| ${row.source ?? '∅'} | ${row.target ?? '∅'} | ${row.component}/${row.state}${row.pathChanged ? ' (path changed)' : ''} | ${row.sourceHash ?? '∅'}/${row.targetHash ?? '∅'} | ${row.sourceSloc}/${row.targetSloc} | ${row.addedLines}/${row.removedLines}/${row.churn} | ${row.modifiedUnchangedPhysicalLines} | ${row.countingSources.numstat} |`,
      );
    text.push(
      '',
      '### Integração presente no destino (não implica reescrita obrigatória)',
      '',
    );
    for (const item of pair.targetIntegrationFiles)
      text.push(
        `- ${item.file}: ${item.component}, ${item.state}, ${item.sloc} SLOC.`,
      );
    text.push('', '### Imports específicos removidos/adicionados', '');
    for (const row of rows.filter(
      (item) => item.hostImportsRemoved.length || item.hostImportsAdded.length,
    ))
      text.push(
        `- ${row.source ?? '∅'} → ${row.target ?? '∅'}: removidos ${JSON.stringify(row.hostImportsRemoved)}; adicionados ${JSON.stringify(row.hostImportsAdded)}.`,
      );
    text.push('');
  }
  await writeFile(path.join(directory, 'summary.md'), text.join('\n') + '\n');
  await csv(
    directory,
    'files.csv',
    data.files.map(
      ({ sourceCounts, targetCounts, countingSources, ...row }) => ({
        ...row,
        hostImportsRemoved: JSON.stringify(row.hostImportsRemoved),
        hostImportsAdded: JSON.stringify(row.hostImportsAdded),
        sourceCloc: sourceCounts?.clocSource,
        targetCloc: targetCounts?.clocSource,
        numstat: countingSources.numstat,
      }),
    ),
  );
  await csv(directory, 'components.csv', componentRows);
  if (checkIntegrity) await seal(directory);
}
