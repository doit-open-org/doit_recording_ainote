// Sample cumulative bytes once per second; keep roughly three seconds of history.
function createDownloadSpeedMeter(now = Date.now) {
  let samples = [{ time: now(), bytes: 0 }];
  return {
    sample(received) {
      const time = now();
      const bytes = Math.max(0, Number(received) || 0);
      const last = samples[samples.length - 1];
      if (bytes < last.bytes || time < last.time) {
        samples = [{ time, bytes }];
        return 0;
      }
      if (time === last.time) return 0;
      samples.push({ time, bytes });
      while (samples.length > 2 && samples[1].time <= time - 3000) samples.shift();
      const first = samples[0];
      return Math.max(0, (bytes - first.bytes) * 1000 / (time - first.time));
    },
  };
}

function formatDownloadSpeed(bytesPerSecond) {
  const speed = Math.max(0, Number(bytesPerSecond) || 0);
  return speed >= 1024 * 1024
    ? `${(speed / (1024 * 1024)).toFixed(1)} MB/s`
    : `${(speed / 1024).toFixed(1)} KB/s`;
}

module.exports = { createDownloadSpeedMeter, formatDownloadSpeed };
