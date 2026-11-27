// execve keeps the PID monitored by pidstat when replacing the idle gate with oha.
process.once('message', () => {
  process.send(
    {
      executing: true,
      epochMs: Date.now(),
      monotonicNs: process.hrtime.bigint().toString(),
    },
    () => {
      process.disconnect();
      process.execve(process.argv[2], process.argv.slice(2), process.env);
    },
  );
});
process.send({ ready: true });
