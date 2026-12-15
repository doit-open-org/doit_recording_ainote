const test = require("node:test");
const assert = require("node:assert/strict");
const { createDownloadSpeedMeter, formatDownloadSpeed } = require("../src/utils/downloadSpeed");

test("speed uses byte deltas and falls to zero after three idle seconds", () => {
  let time = 0;
  const meter = createDownloadSpeedMeter(() => time);
  time = 1000;
  assert.equal(meter.sample(1024), 1024);
  time = 2000;
  assert.equal(meter.sample(4096), 2048);
  time = 3000; meter.sample(4096);
  time = 4000; meter.sample(4096);
  time = 5000;
  assert.equal(meter.sample(4096), 0);
});

test("a new transfer has no previous speed; reset bytes never yield negative speed", () => {
  let time = 0;
  const meter = createDownloadSpeedMeter(() => time);
  time = 1000; assert.equal(meter.sample(2048), 2048);
  time = 2000; assert.equal(meter.sample(0), 0);
  time = 3000; assert.equal(meter.sample(1024), 1024);
  const next = createDownloadSpeedMeter(() => time);
  time = 4000; assert.equal(next.sample(512), 512);
});

test("speed formatting uses readable KB/s and MB/s units", () => {
  assert.equal(formatDownloadSpeed(0), "0.0 KB/s");
  assert.equal(formatDownloadSpeed(256 * 1024), "256.0 KB/s");
  assert.equal(formatDownloadSpeed(1.5 * 1024 * 1024), "1.5 MB/s");
});
