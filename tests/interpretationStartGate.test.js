const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createInterpretationStartGate,
} = require("../src/utils/interpretationStartGate");

function fixture() {
  let allow, deny;
  let appState = "active";
  const calls = [];
  const permission = new Promise((resolve, reject) => {
    allow = resolve;
    deny = reject;
  });
  const gate = createInterpretationStartGate({
    session: {
      start: (options) => calls.push(["start", options]),
      finish: () => calls.push(["finish"]),
    },
    ensurePermission: () => permission,
    getAppState: () => appState,
    onPreparing: () => calls.push(["preparing"]),
    onError: (error) => calls.push(["error", error.message]),
    onCancelled: () => calls.push(["cancelled"]),
  });
  return {
    gate,
    calls,
    allow,
    deny,
    state(next) {
      appState = next;
      gate.handleAppState(next);
    },
  };
}

test("permission dialog backgrounding preserves start intent and grants automatically start once active", async () => {
  const f = fixture();
  const options = { source: "zh-CN", target: "en" };
  const task = f.gate.start(options);
  f.state("background");
  f.allow();
  await task;
  assert.deepEqual(f.calls, [["preparing"]]);
  f.state("active");
  f.state("active");
  assert.deepEqual(f.calls, [["preparing"], ["start", options]]);
});

test("foreground grant starts immediately, temporary inactive does not stop, real background does", async () => {
  const f = fixture();
  const task = f.gate.start({ target: "en" });
  f.allow();
  await task;
  f.state("inactive");
  assert.equal(f.calls.filter((c) => c[0] === "finish").length, 0);
  f.state("background");
  assert.equal(f.calls.filter((c) => c[0] === "finish").length, 1);
});

test("cancel or unmount during permission request prevents a late grant from starting capture", async () => {
  for (const action of ["stop", "dispose"]) {
    const f = fixture();
    const task = f.gate.start({ target: "en" });
    f.gate[action]();
    f.allow();
    await task;
    f.state("active");
    assert.equal(
      f.calls.some((c) => c[0] === "start"),
      false
    );
  }
});

test("denied permission reports error without connecting or starting capture", async () => {
  const f = fixture();
  const task = f.gate.start({ target: "en" });
  f.deny(new Error("需要麦克风权限"));
  await task;
  f.state("active");
  assert.deepEqual(f.calls, [["preparing"], ["error", "需要麦克风权限"]]);
});
