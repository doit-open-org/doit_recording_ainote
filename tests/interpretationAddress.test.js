const test = require("node:test");
const assert = require("node:assert/strict");
const { interpretationAddress } = require("../src/utils/interpretationAddress");

test("derives the relay URL from the app domain and preserves explicit scheme and port", () => {
  assert.equal(interpretationAddress("api-cn.doiting.com"), "wss://api-cn.doiting.com/ws/relay-asr");
  assert.equal(interpretationAddress("https://api-cn.doiting.com/api/app/"), "wss://api-cn.doiting.com/ws/relay-asr");
  assert.equal(interpretationAddress("http://192.168.5.5:9508/"), "ws://192.168.5.5:9508/ws/relay-asr");
  assert.equal(interpretationAddress("https%3A%2F%2Fexample.com"), "wss://example.com/ws/relay-asr");
});
test("missing or invalid domains have no test-server fallback", () => {
  for (const value of [undefined, "", "ftp://example.com", "bad domain"]) assert.equal(interpretationAddress(value), "");
});
