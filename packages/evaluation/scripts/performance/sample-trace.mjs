// pidstat 12.6.1 flushes each report but -H truncates its timestamp to seconds.
// Preserve receipt time independently; it also detects delayed/missing reports.
export function sampleTrace(pids) {
  const frames = [];
  let current;
  let ready;
  const first = new Promise((resolve) => {
    ready = resolve;
  });
  return {
    frames,
    first,
    line(line) {
      const fields = line.trim().split(/\s+/);
      if (!/^\d+$/.test(fields[0]) || !pids.includes(Number(fields[2]))) return;
      const timestamp = Number(fields[0]);
      if (
        !current ||
        current.timestamp !== timestamp ||
        current.pids.includes(Number(fields[2]))
      ) {
        current = {
          timestamp,
          receivedEpochMs: Date.now(),
          receivedMonotonicNs: process.hrtime.bigint().toString(),
          pids: [],
        };
        frames.push(current);
      }
      current.pids.push(Number(fields[2]));
      if (pids.every((pid) => current.pids.includes(pid))) ready(current);
    },
  };
}
