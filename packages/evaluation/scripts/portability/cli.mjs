import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { collect, filesUnder, pin, save, sha256 } from './collector.mjs';
import { report, seal } from './report.mjs';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const workspace = path.resolve(root, '../..');
const [command, ...args] = process.argv.slice(2);
function option(flag) {
  const at = args.indexOf(flag);
  if (at < 0 || !args[at + 1] || args[at + 1].startsWith('--'))
    throw new Error(`Missing ${flag}`);
  return path.resolve(args[at + 1]);
}
const git = (...args) =>
  execFileSync('git', args, { cwd: workspace, encoding: 'utf8' }).trim();
if (command === 'tools') {
  const target = option('--out');
  const response = await fetch(pin.cloc.url);
  if (!response.ok) throw new Error(`cloc download HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== pin.cloc.sha256)
    throw new Error('Downloaded cloc SHA-256 mismatch');
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes, { flag: 'wx' });
  process.stdout.write(`Pinned cloc saved: ${target}\n`);
} else if (command === 'report') {
  await report(option('--run'));
  process.stdout.write(
    'P1 report regenerated from preserved data; no collection.\n',
  );
} else if (command === 'collect') {
  const out = option('--out');
  const cloc = option('--cloc');
  const tagSha = git('rev-parse', `${pin.baselineTag}^{commit}`);
  if (tagSha !== pin.baselineSha) throw new Error('Baseline tag mismatch');
  const status = git('status', '--porcelain', '--untracked-files=all')
    .split('\n')
    .filter(Boolean);
  if (
    status.some((line) => line !== '?? docs/evaluation/reports/campaign.json')
  )
    throw new Error('Collector checkout must be clean');
  execFileSync(process.execPath, [path.join(root, 'scripts/manifests.mjs')], {
    cwd: root,
    stdio: 'pipe',
  });
  const manifest = JSON.parse(
    await readFile(path.join(root, 'manifests/component-map.json')),
  );
  const tree = git(
    'ls-tree',
    '-r',
    '--name-only',
    pin.baselineSha,
    '--',
    'packages/evaluation/applications',
  )
    .split('\n')
    .filter((file) => /\/src\//.test(file));
  const inventory = manifest.files
    .map((row) => `packages/evaluation/${row.file}`)
    .sort();
  if (JSON.stringify(tree.sort()) !== JSON.stringify(inventory))
    throw new Error('Production inventory differs from V2');
  for (const file of tree) {
    const bytes = execFileSync('git', ['show', `${pin.baselineSha}:${file}`], {
      cwd: workspace,
    });
    if (sha256(bytes) !== sha256(await readFile(path.join(workspace, file))))
      throw new Error(`Production differs from V2: ${file}`);
  }
  const hashes = {};
  for (const file of await filesUnder(path.join(root, 'scripts/portability')))
    hashes[file] = sha256(
      await readFile(path.join(root, 'scripts/portability', file)),
    );
  const data = await collect({
    root,
    manifest,
    out,
    cloc,
    mode: 'OFFICIAL',
    metadata: {
      baselineTag: pin.baselineTag,
      baselineSha: tagSha,
      collectorSha: git('rev-parse', 'HEAD'),
      collectorHashes: hashes,
      command: process.argv,
      manifestHash: sha256(
        await readFile(path.join(root, 'manifests/component-map.json')),
      ),
      sourceProvenance: JSON.parse(
        await readFile(path.join(root, 'manifests/provenance.json')),
      ),
      historicalUntrackedFileExcluded: status.includes(
        '?? docs/evaluation/reports/campaign.json',
      ),
      contractTagOverride:
        'Author requested V2; contracts v2.1 section 10 still references historical V1.',
    },
  });
  await report(out, false);
  await seal(out);
  await save(path.join(out, 'completion.json'), {
    state: 'COLLECTED_FOR_REVIEW',
    mode: data.mode,
  });
  await seal(out);
  process.stdout.write(`P1 structural data preserved for review: ${out}\n`);
} else {
  throw new Error(
    'Use tools --out FILE | collect --cloc FILE --out NEW_DIR | report --run DIR',
  );
}
