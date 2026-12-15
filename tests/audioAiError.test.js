const test = require("node:test");
const assert = require("node:assert/strict");
const { audioAiError } = require("../src/utils/audioAiError");

test("business failure reason takes precedence over generic backend description", () => {
  const error = {
    message: "server error",
    payload: {
      ret: "4001",
      desc: "请求失败",
      info: { fail_reason: "audio_corrupted" },
    },
  };
  assert.equal(audioAiError(error), "这段录音暂时无法识别，请重新下载后再试");
  assert.equal(error.payload.info.fail_reason, "audio_corrupted");
});

test("task failures use the same readable text as request failures", () => {
  assert.equal(
    audioAiError({ fail_reason: "insufficient_balance" }),
    "可用额度不足，请补充额度后再试"
  );
  assert.equal(
    audioAiError({ fail_reason: "no_speech" }),
    "未识别到清晰语音，请换一段有人声的录音再试"
  );
});

test("HTTP server failure differs from device network failure", () => {
  assert.equal(
    audioAiError(new Error("网络请求失败（500）")),
    "整理服务暂时繁忙，请稍后重试"
  );
  assert.equal(
    audioAiError(new Error("Network request failed")),
    "网络连接不可用，请检查网络后重试"
  );
  assert.equal(
    audioAiError({ code: "9", message: "error" }),
    "登录已失效，请重新登录后再试"
  );
});

test("unknown backend messages never expose technical output to the user", () => {
  assert.equal(
    audioAiError(
      new Error("RuntimeException at /srv/private/job.php:123"),
      "转写未能开始，请稍后重试"
    ),
    "转写未能开始，请稍后重试"
  );
  assert.equal(
    audioAiError({ fail_reason: "unknown_provider_error" }),
    "暂时无法整理录音，请稍后重试"
  );
});
