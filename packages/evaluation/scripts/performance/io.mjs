import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeSync } from 'node:fs';
import {
  open,
  readFile,
  readdir,
  rename,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

export const sha256 = (bytes) =>
  createHash('sha256').update(bytes).digest('hex');
export async function json(file, data) {
  const temporary = `${file}.tmp`;
  await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, {
    mode: 0o600,
  });
  await rename(temporary, file);
}
export const readJson = async (file) =>
  JSON.parse(await readFile(file, 'utf8'));
export const checkpointFiles = (files) =>
  files.filter(
    (file) =>
      file.path.startsWith('executions/') ||
      ['config.json', 'plan.json', 'metadata.json'].includes(file.path),
  );
export async function inventory(directory, prefix = '') {
  const files = [];
  for (const entry of (
    await readdir(path.join(directory, prefix), { withFileTypes: true })
  ).sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory())
      files.push(...(await inventory(directory, relative)));
    else if (entry.isFile()) {
      const bytes = await readFile(path.join(directory, relative));
      files.push({
        path: relative,
        bytes: bytes.length,
        sha256: sha256(bytes),
      });
    } else throw new Error(`Unsupported artifact: ${relative}`);
  }
  return files;
}
export async function executable(file) {
  for (const candidate of file.includes('/')
    ? [path.resolve(file)]
    : (process.env.PATH ?? '')
        .split(path.delimiter)
        .map((directory) => path.join(directory, file))) {
    try {
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {
      /* Try the next PATH entry. */
    }
  }
  throw new Error(`Tool not found: ${file}`);
}
export async function command(binary, args, options = {}) {
  const child = spawn(binary, args, {
    env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
    ...options,
  });
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (data) => {
    stdout += data;
  });
  child.stderr?.on('data', (data) => {
    stderr += data;
  });
  const timeout = setTimeout(() => child.kill('SIGKILL'), 15000);
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
  } finally {
    clearTimeout(timeout);
  }
  if (code !== 0)
    throw new Error(
      `Command failed (${code}): ${binary} ${args.join(' ')}\n${stderr}`,
    );
  return { stdout, stderr };
}
export async function startProcess(
  binary,
  args,
  directory,
  name,
  ipc = false,
  observeLine,
) {
  const stdout = await open(path.join(directory, `${name}.stdout`), 'w', 0o600);
  const stderr = await open(path.join(directory, `${name}.stderr`), 'w', 0o600);
  const child = spawn(binary, args, {
    env: { ...process.env, LC_ALL: 'C', TZ: 'UTC', NODE_ENV: 'production' },
    stdio: [
      'ignore',
      observeLine ? 'pipe' : stdout.fd,
      stderr.fd,
      ...(ipc ? ['ipc'] : []),
    ],
  });
  let pending = '';
  if (observeLine)
    child.stdout.on('data', (bytes) => {
      writeSync(stdout.fd, bytes);
      pending += bytes.toString();
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        observeLine(pending.slice(0, end));
        pending = pending.slice(end + 1);
      }
    });
  const done = new Promise((resolve) => {
    child.once('error', (error) =>
      resolve({ code: null, error: error.message }),
    );
    child.once('close', async (code, signal) => {
      if (observeLine) await stdout.close();
      resolve({ code, signal });
    });
  });
  let readiness;
  if (ipc) {
    readiness = new Promise((resolve) => child.once('message', resolve));
  }
  await Promise.all([...(observeLine ? [] : [stdout.close()]), stderr.close()]);
  return { child, done, binary, args, readiness };
}
export async function stopProcess(process) {
  if (!process) return;
  process.child.kill('SIGTERM');
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      process.child.kill('SIGKILL');
      resolve();
    }, 3000);
  });
  await Promise.race([process.done, timeout]);
  clearTimeout(timer);
  await process.done;
}
export async function message(process, timeoutMs = 10000) {
  let timeout;
  try {
    return await Promise.race([
      process.readiness,
      process.done.then((result) => {
        throw new Error(
          `Process exited before readiness: ${JSON.stringify(result)}`,
        );
      }),
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error('Process readiness timeout')),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}
