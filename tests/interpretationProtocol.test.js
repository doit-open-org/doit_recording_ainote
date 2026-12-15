const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildStartMessage,
  buildWebSocketUrl,
  pendingTranscript,
  utteranceKey,
} = require("../src/utils/interpretationProtocol");

test("builds the demo streaming start message", () => {
  assert.deepEqual(buildStartMessage("zh-CN", "en"), {
    type: "start",
    target: "en",
    format: "pcm",
    rate: 16000,
    bits: 16,
    channel: 1,
    language: "zh-CN",
  });
  assert.equal(buildStartMessage("", "zh-CHS").language, undefined);
  assert.throws(() => buildStartMessage("zh-CN", ""), /目标语言/);
});

test("adds an encoded token without overwriting an existing query", () => {
  assert.equal(
    buildWebSocketUrl("ws://192.168.5.5:9508/ws/relay-asr", "a+b"),
    "ws://192.168.5.5:9508/ws/relay-asr?token=a%2Bb"
  );
  assert.equal(
    buildWebSocketUrl("ws://example.test/socket?debug=1", "token"),
    "ws://example.test/socket?debug=1&token=token"
  );
});

test("separates confirmed and pending transcript text", () => {
  assert.equal(pendingTranscript("你好。今天开会", "你好。"), "今天开会");
  assert.equal(pendingTranscript("Hello, world", "Hello"), ", world");
  assert.equal(utteranceKey({ start_time: 10, end_time: 20 }), "10-20");
});
