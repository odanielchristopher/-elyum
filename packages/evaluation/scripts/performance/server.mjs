import { createRequire } from 'node:module';

import { TREATMENTS } from './scenarios.mjs';

const load = createRequire(import.meta.url);
const directory = TREATMENTS[process.argv[2]];
if (!directory) throw new Error('Unknown treatment');
const { startApplication } = load(`../../dist/${directory}/src/index.js`);
const app = await startApplication({
  host: '127.0.0.1',
  port: 0,
  logger: false,
});
process.send({ baseUrl: app.baseUrl });
let closing = false;
const close = async () => {
  if (closing) return;
  closing = true;
  await app.close();
  process.exit(0);
};
process.once('SIGTERM', close);
process.once('SIGINT', close);
process.once('disconnect', close);
