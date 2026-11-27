import path from 'node:path';

import { readJson } from './io.mjs';
import { generateReport } from './report.mjs';
import { runEvaluation } from './runner.mjs';

try {
  const [action, ...args] = process.argv.slice(2);
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (
      !['--config', '--out', '--run', '--approval'].includes(args[i]) ||
      !args[i + 1]
    )
      throw new Error('Invalid command options');
    options[args[i].slice(2)] = args[i + 1];
  }
  if (action === 'report' && options.run) {
    const manifest = await generateReport(path.resolve(options.run));
    process.stdout.write(`${JSON.stringify(manifest.counts)}\n`);
  } else if (['pilot', 'collect'].includes(action) && options.config) {
    const result = await runEvaluation(
      await readJson(path.resolve(options.config)),
      {
        mode: action,
        outputRoot: options.out,
        approval: options.approval
          ? await readJson(path.resolve(options.approval))
          : null,
      },
    );
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (result.state !== 'SUCCEEDED') process.exitCode = 1;
  } else
    throw new Error(
      'Usage: cli.mjs pilot|collect --config FILE [--out DIR] [--approval FILE]; report --run DIR',
    );
} catch (error) {
  process.stderr.write(`${error.stack ?? error.message}\n`);
  process.exitCode = 1;
}
