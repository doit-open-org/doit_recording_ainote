const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../src/services/aiM8Ble.js"), "utf8");
const close = source.slice(source.indexOf("  async function closeWifiTransport()"), source.indexOf("  function sendWifiFrame("));
function fixture(failAt) {
  const calls = [];
  const context = {
    wifiState: "ready", wifiSessionId: "session", wifiInfo: {}, wifiControlBuffer: null,
    activeDownload: null, isConnected: true, COMMAND: { WIFI_SWITCH: 0xf3 }, WIFI_RESPONSE_TIMEOUT_MS: 1000,
    setWifiState: (state) => { context.wifiState = state; },
    request: async () => { calls.push("device"); if (failAt === "device") throw new Error("timeout"); },
    sendWifiNative: async () => { calls.push("native"); if (failAt === "native") throw new Error("timeout"); },
  };
  vm.createContext(context); vm.runInContext(close, context);
  return { context, calls };
}
for (const failAt of ["device", "native"]) {
  test(`Wi-Fi close reports ${failAt} failure and retains session for retry`, async () => {
    const { context, calls } = fixture(failAt);
    await assert.rejects(context.closeWifiTransport(), /快传未能关闭/);
    assert.equal(context.wifiState, "error");
    assert.equal(context.wifiSessionId, "session");
    if (failAt === "device") assert.deepEqual(calls, ["device"]);
    context.request = async () => {};
    context.sendWifiNative = async () => {};
    await context.closeWifiTransport();
    assert.equal(context.wifiState, "idle");
    assert.equal(context.wifiSessionId, "");
  });
}
