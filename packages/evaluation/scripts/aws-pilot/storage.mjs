import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const digest = (data) => createHash('sha256').update(data).digest('hex');
export async function invoke(binary, args, { signal, timeout = 90000 } = {}) {
  const child = spawn(binary, args, {
    env: { ...process.env, AWS_PAGER: '', LC_ALL: 'C', TZ: 'UTC' },
    signal,
    killSignal: 'SIGKILL',
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (data) => {
    stdout += data;
  });
  child.stderr.on('data', (data) => {
    stderr += data;
  });
  const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
  try {
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`${binary} exited ${code}: ${stderr}`)),
      );
    });
    return stdout;
  } finally {
    clearTimeout(timer);
  }
}
export function verifyReceipt(receipt, bytes) {
  const expected = createHash('sha256').update(bytes).digest('base64');
  if (
    receipt.ChecksumSHA256 !== expected ||
    receipt.ContentLength !== bytes.length
  )
    throw new Error('S3 checksum or length mismatch');
}
export async function uploadFile({
  bucket,
  key,
  file,
  signal,
  immutable = false,
}) {
  const bytes = await readFile(file);
  const checksum = createHash('sha256').update(bytes).digest('base64');
  const publication = await mkdtemp(
    path.join(os.tmpdir(), 'elyum-publication-'),
  );
  const snapshot = path.join(publication, 'body');
  await writeFile(snapshot, bytes);
  try {
    const args = [
      's3api',
      'put-object',
      '--bucket',
      bucket,
      '--key',
      key,
      '--body',
      snapshot,
      '--checksum-algorithm',
      'SHA256',
      '--checksum-sha256',
      checksum,
      '--server-side-encryption',
      'AES256',
      ...(immutable ? ['--if-none-match', '*'] : []),
      '--output',
      'json',
    ];
    let put;
    try {
      put = JSON.parse(await invoke('aws', args, { signal }));
    } catch (error) {
      if (!immutable || !error.message.includes('PreconditionFailed'))
        throw error;
      const existing = JSON.parse(
        await invoke(
          'aws',
          [
            's3api',
            'head-object',
            '--bucket',
            bucket,
            '--key',
            key,
            '--checksum-mode',
            'ENABLED',
            '--output',
            'json',
          ],
          { signal },
        ),
      );
      verifyReceipt(existing, bytes);
      put = existing;
    }
    if (put.ChecksumSHA256 !== checksum)
      throw new Error(`Upload checksum mismatch: ${key}`);
    const head = JSON.parse(
      await invoke(
        'aws',
        [
          's3api',
          'head-object',
          '--bucket',
          bucket,
          '--key',
          key,
          '--checksum-mode',
          'ENABLED',
          '--output',
          'json',
        ],
        { signal },
      ),
    );
    verifyReceipt(head, bytes);
    if (!put.VersionId || head.VersionId !== put.VersionId)
      throw new Error(`S3 version mismatch: ${key}`);
    const temporary = await mkdtemp(path.join(os.tmpdir(), 'elyum-retrieve-'));
    try {
      const downloaded = path.join(temporary, 'object');
      const get = JSON.parse(
        await invoke(
          'aws',
          [
            's3api',
            'get-object',
            '--bucket',
            bucket,
            '--key',
            key,
            '--checksum-mode',
            'ENABLED',
            downloaded,
          ],
          { signal },
        ),
      );
      verifyReceipt(get, bytes);
      if (get.VersionId !== head.VersionId)
        throw new Error(`S3 version mismatch: ${key}`);
      if (digest(await readFile(downloaded)) !== digest(bytes))
        throw new Error(`S3 retrieval mismatch: ${key}`);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
    return {
      key,
      bytes: bytes.length,
      sha256: digest(bytes),
      checksumSHA256: checksum,
      versionId: put.VersionId,
      downloadVerifiedAt: new Date().toISOString(),
    };
  } finally {
    await rm(publication, { recursive: true, force: true });
  }
}
export async function uploadJson(destination, data) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'elyum-upload-'));
  try {
    const file = path.join(temporary, 'object.json');
    await writeFile(file, JSON.stringify(data, null, 2) + '\n');
    return await uploadFile({ ...destination, file });
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
export async function uploadCheckpoint({
  bucket,
  prefix,
  phase,
  directory,
  checkpoint,
  signal,
}) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'elyum-checkpoint-'));
  try {
    let files;
    let label = phase.toLowerCase();
    if (phase === 'BLOCK') {
      const snapshot = JSON.parse(await readFile(checkpoint, 'utf8'));
      files = snapshot.files;
      label = snapshot.blockId;
      for (const file of files) {
        if (
          digest(await readFile(path.join(directory, file.path))) !==
          file.sha256
        )
          throw new Error(`Local checkpoint hash mismatch: ${file.path}`);
      }
    }
    const archive = path.join(temporary, 'raw.tar.gz');
    if (files) {
      const list = path.join(temporary, 'files.txt');
      await writeFile(
        list,
        files
          .map((file) => file.path)
          .concat(path.relative(directory, checkpoint))
          .join('\n') + '\n',
      );
      await invoke('tar', ['-czf', archive, '-C', directory, '-T', list], {
        signal,
      });
    } else
      await invoke('tar', ['-czf', archive, '-C', directory, '.'], { signal });
    const receipt = await uploadFile({
      bucket,
      key: `${prefix}/checkpoints/${label}.tar.gz`,
      file: archive,
      immutable: true,
      signal,
    });
    // Download the archive as well: the verified S3 checksum is not a substitute for testing retrieval.
    const downloaded = path.join(temporary, 'downloaded.tar.gz');
    await invoke(
      'aws',
      [
        's3api',
        'get-object',
        '--bucket',
        bucket,
        '--key',
        receipt.key,
        downloaded,
      ],
      { signal },
    );
    if (digest(await readFile(downloaded)) !== receipt.sha256)
      throw new Error('Downloaded checkpoint hash mismatch');
    for (const name of [
      'summary.md',
      'summary.csv',
      'manifest.json',
      'run.json',
    ]) {
      await uploadFile({
        bucket,
        key: `${prefix}/${name}`,
        file: path.join(directory, name),
        signal,
      });
    }
    const marker = {
      phase,
      label,
      verifiedAt: new Date().toISOString(),
      archive: receipt,
      localRunId: path.basename(directory),
    };
    await uploadJson(
      {
        bucket,
        key: `${prefix}/checkpoints/${label}.json`,
        immutable: true,
        signal,
      },
      marker,
    );
    if (phase === 'FINAL')
      await uploadJson(
        { bucket, key: `${prefix}/delivery.json`, immutable: true, signal },
        {
          ...marker,
          state: JSON.parse(
            await readFile(path.join(directory, 'run.json'), 'utf8'),
          ).state,
          delivery: 'S3_VERIFIED',
        },
      );
    return marker;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
