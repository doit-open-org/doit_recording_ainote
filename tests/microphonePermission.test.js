const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createMicrophonePermissionRequest,
} = require("../src/utils/microphonePermission");

function fixture(initial = false, neverResolveSend = false) {
  let granted = initial,
    listener,
    sends = 0,
    removed = 0;
  const request = createMicrophonePermissionRequest({
    check: async () => granted,
    send: async () => {
      sends++;
      if (neverResolveSend) await new Promise(() => {});
    },
    subscribe: (callback) => {
      listener = callback;
      return {
        remove: () => {
          removed++;
        },
      };
    },
  });
  return {
    request,
    get sends() {
      return sends;
    },
    get removed() {
      return removed;
    },
    grant() {
      granted = true;
      listener(1);
    },
    deny() {
      listener(0);
    },
  };
}

test("already granted microphone permission skips requesting and removes its listener", async () => {
  const f = fixture(true);
  await f.request.promise;
  assert.equal(f.sends, 0);
  assert.equal(f.removed, 1);
});

test("existing permission bridge is requested once and a grant resolves the same start", async () => {
  const f = fixture();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.sends, 1);
  f.grant();
  await f.request.promise;
  assert.equal(f.sends, 1);
  assert.equal(f.removed, 1);
});

test("denial or cancellation releases the permission waiter", async () => {
  for (const action of ["deny", "cancel"]) {
    const f = fixture();
    const rejected = assert.rejects(f.request.promise);
    if (action === "deny") f.deny();
    else f.request.cancel();
    await rejected;
    assert.equal(f.removed, 1);
  }
});

test("grant completes even when the native command Promise never resolves", async () => {
  const f = fixture(false, true);
  await new Promise(resolve => setImmediate(resolve));
  f.grant();
  try {
    await Promise.race([
      f.request.promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error("permission waiter blocked")), 1000)),
    ]);
    assert.equal(f.sends, 1);
    assert.equal(f.removed, 1);
  } finally { f.request.cancel(); }
});
