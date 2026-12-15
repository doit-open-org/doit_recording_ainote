const test = require("node:test");
const assert = require("node:assert/strict");
const { pollPlaybackPosition } = require("../src/utils/playbackPosition");
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("reads the actual playback clock independently of an unknown duration", async () => {
  const positions = [];
  const player = { getCurrentPosition: async () => 5.857 };
  const stop = pollPlaybackPosition(
    () => player,
    (p) => positions.push(p)
  );
  await tick();
  stop();
  assert.deepEqual(positions, [5.857]);
});

test("closing or replacing a player discards its pending position result", async () => {
  for (const close of [true, false]) {
    let resolve;
    let player = {
      getCurrentPosition: () =>
        new Promise((done) => {
          resolve = done;
        }),
    };
    const positions = [];
    const stop = pollPlaybackPosition(
      () => player,
      (p) => positions.push(p)
    );
    if (close) stop();
    else player = { getCurrentPosition: async () => 0 };
    resolve(8.85);
    await tick();
    stop();
    assert.deepEqual(positions, []);
  }
});

test("negative unknown-time markers and missing players never reset progress", async () => {
  for (const value of [-9223372036854776, NaN, Infinity]) {
    const positions = [];
    const player = { getCurrentPosition: async () => value };
    const stop = pollPlaybackPosition(
      () => player,
      (p) => positions.push(p)
    );
    await tick();
    stop();
    assert.deepEqual(positions, []);
  }
  const stop = pollPlaybackPosition(
    () => null,
    () => assert.fail("no player")
  );
  await tick();
  stop();
});
