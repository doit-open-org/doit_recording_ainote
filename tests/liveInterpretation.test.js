const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const nativeEvents = require("../src/utils/nativeBleEvent");
const protocol = require("../src/utils/interpretationProtocol");

function fixture() {
  const listeners = new Map();
  const nativeCalls = [];
  const sockets = [];

  class Emitter {
    addListener(name, listener) {
      listeners.set(name, listener);
      return { remove: () => listeners.delete(name) };
    }
  }

  class MockWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.bufferedAmount = 0;
      this.sent = [];
      sockets.push(this);
    }
    send(value) {
      this.sent.push(value);
    }
    close() {
      this.readyState = 3;
    }
    open() {
      this.readyState = 1;
      this.onopen?.();
    }
    message(value) {
      this.onmessage?.({ data: JSON.stringify(value) });
    }
  }

  const source = fs
    .readFileSync(
      path.join(__dirname, "../src/services/liveInterpretation.js"),
      "utf8"
    )
    .replace(/^import[\s\S]*?from\s*["'][^"']+["'];\s*/gm, "")
    .replace(
      "export { createLiveInterpretationSession };",
      "globalThis.createSession = createLiveInterpretationSession;"
    );
  const context = {
    ...nativeEvents,
    ...protocol,
    ArrayBuffer,
    Uint8Array,
    Promise,
    Date,
    JSON,
    Map,
    Set,
    String,
    Number,
    encodeURIComponent,
    setTimeout,
    clearTimeout,
    WebSocket: MockWebSocket,
    Platform: { OS: "android" },
    DeviceEventEmitter: new Emitter(),
    NativeEventEmitter: Emitter,
    NativeModules: {},
    NativeLocalStorage: {
      sendDataByType(raw) {
        nativeCalls.push(JSON.parse(raw));
        return Promise.resolve("1");
      },
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return {
    nativeCalls,
    sockets,
    emitNative(data) {
      listeners.get("callJsNativeFeature")?.({ type: 2514, data });
    },
    createSession: context.createSession,
  };
}

test("streams PCM only after both server and native microphone are ready", () => {
  const f = fixture();
  const states = [];
  const session = f.createSession({
    token: "demo token",
    wsUrl: "ws://192.168.5.5:9508/ws/relay-asr",
  });
  session.onStateChange((state) => states.push(state.status));
  session.start({ source: "zh-CN", target: "en" });

  const socket = f.sockets[0];
  assert.equal(
    socket.url,
    "ws://192.168.5.5:9508/ws/relay-asr?token=demo%20token"
  );
  socket.open();
  assert.deepEqual(JSON.parse(socket.sent[0]), {
    type: "start",
    target: "en",
    format: "pcm",
    rate: 16000,
    bits: 16,
    channel: 1,
    language: "zh-CN",
  });

  socket.message({ type: "started" });
  assert.equal(f.nativeCalls[0].type, 1516);
  const sessionId = f.nativeCalls[0].data.sessionId;
  f.emitNative({ state: "started", sessionId });
  f.emitNative({ state: "data", sessionId, sequence: 0, base64: "AAEC" });
  assert.equal(socket.sent[1] instanceof ArrayBuffer, true);
  assert.equal(socket.sent[1].byteLength, 3);

  session.finish();
  assert.equal(f.nativeCalls[1].type, 1517);
  f.emitNative({ state: "stopped", sessionId });
  assert.deepEqual(JSON.parse(socket.sent[2]), { type: "finish" });
  assert.equal(states.includes("streaming"), true);
  assert.equal(states.at(-1), "finishing");
  session.dispose();
});

test("keeps the socket open after final ASR until final translation arrives", () => {
  const f = fixture();
  const states = [];
  const session = f.createSession({
    token: "demo-token",
    wsUrl: "ws://192.168.5.5:9508/ws/relay-asr",
  });
  session.onStateChange((state) => states.push(state.status));
  session.start({ source: "zh-CN", target: "en" });

  const socket = f.sockets[0];
  socket.open();
  socket.message({ type: "started" });
  const sessionId = f.nativeCalls[0].data.sessionId;
  f.emitNative({ state: "started", sessionId });
  session.finish();
  f.emitNative({ state: "stopped", sessionId });

  socket.message({
    type: "result",
    is_last: true,
    sequence: 4,
    payload: { result: { text: "测试完成。", utterances: [] } },
  });
  assert.equal(socket.readyState, 1);
  assert.equal(states.at(-1), "finishing");

  socket.message({
    type: "translation",
    is_last: false,
    sequence: 1,
    payload: {
      result: { text: "The test is complete." },
      source_text: "测试完成。",
    },
  });
  assert.equal(socket.readyState, 1);

  socket.message({
    type: "translation",
    is_last: true,
    sequence: 2,
    payload: { result: { text: "" }, source_text: "" },
  });
  assert.equal(socket.readyState, 3);
  assert.equal(states.at(-1), "done");
  session.dispose();
});
