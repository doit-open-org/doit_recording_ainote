const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createAnswerParser,
  startSummaryQuestion,
  trimHistory,
} = require("../src/services/summaryQuestion");

const source = {
  source_id: "S1",
  audio_id: "a1",
  task_id: "t1",
  title: "周会",
  summary_md: "周五提交",
};
const frame = (event, data, newline = "\n") =>
  `event: ${event}${newline}data: ${JSON.stringify(data)}${newline}${newline}`;
const meta = frame("meta", { sources: [source] });

test("SSE handles CRLF split at every character, heartbeats and code-point citations", () => {
  const parser = createAnswerParser();
  const text = "😀周五";
  const wire =
    ": keep-alive\r\n\r\n" +
    meta.replace(/\n/g, "\r\n") +
    frame("delta", { paragraph_id: 1, text }, "\r\n") +
    frame(
      "citations",
      {
        paragraph_id: 1,
        target: { text, start: 0, end: 3 },
        sources: [source, source],
      },
      "\r\n"
    ) +
    frame("delta", { paragraph_id: 2, text: "\n\n", separator: true }, "\r\n") +
    frame("delta", { paragraph_id: 2, text: "提交。" }, "\r\n") +
    frame("done", { finish_reason: "stop" }, "\r\n");
  for (const character of wire) parser.push(character);
  const result = parser.snapshot();
  assert.equal(result.status, "done");
  assert.equal(result.text, "😀周五\n\n提交。");
  assert.deepEqual(result.paragraphs[0].citations[0].sources, ["S1"]);
});

test("invalid citation terminates the response and preserves existing body", () => {
  const parser = createAnswerParser();
  parser.push(
    meta +
      frame("delta", { paragraph_id: 1, text: "周五" }) +
      frame("citations", {
        paragraph_id: 1,
        target: { text: "周六", start: 0, end: 2 },
        sources: [source],
      })
  );
  parser.push(frame("done", { finish_reason: "stop" }));
  assert.equal(parser.snapshot().status, "error");
  assert.equal(parser.snapshot().text, "周五");
});

test("stream errors and EOF without done cannot become completed turns", () => {
  for (const ending of [
    frame("error", { code: "generation_timeout", message: "超时" }),
    "",
  ]) {
    const parser = createAnswerParser();
    parser.push(
      meta + frame("delta", { paragraph_id: 1, text: "部分内容" }) + ending,
      true
    );
    assert.equal(parser.snapshot().status, "error");
    assert.equal(parser.snapshot().text, "部分内容");
  }
});

test("history trims oldest complete turns and counts Unicode code points", () => {
  assert.deepEqual(
    trimHistory(
      [
        { question: "旧", answer: "旧" },
        { question: "😀", answer: "😀" },
      ],
      { rounds: 6, characters: 2 }
    ),
    [{ question: "😀", answer: "😀" }]
  );
  assert.equal(
    trimHistory(
      Array.from({ length: 8 }, (_, n) => ({
        question: String(n),
        answer: "好",
      }))
    ).length,
    6
  );
});

class FakeXHR {
  open(method, url) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader() {}
  getResponseHeader() {
    return this.contentType || "text/event-stream";
  }
  send(body) {
    this.body = JSON.parse(body);
  }
  abort() {
    this.aborted = true;
  }
  append(text, final = false) {
    this.status = 200;
    this.responseText = (this.responseText || "") + text;
    this.readyState = final ? 4 : 3;
    this.onreadystatechange();
  }
}

test("POST transport consumes incremental response only once and aborts after done", () => {
  const xhr = new FakeXHR();
  const updates = [];
  startSummaryQuestion({
    domain: "https://example.com/",
    token: "user-token",
    question: "何时？",
    onUpdate: (s) => updates.push(s),
    xhrFactory: () => xhr,
  });
  assert.equal(
    xhr.url,
    "https://example.com/api/app/audio_recording_translate/summary/ask"
  );
  assert.equal(xhr.body.token, "user-token");
  assert.deepEqual(xhr.body.scope, { type: "all" });
  xhr.append(meta + frame("delta", { paragraph_id: 1, text: "周五" }));
  xhr.onprogress();
  xhr.append(frame("done", { finish_reason: "stop" }));
  assert.equal(updates.at(-1).text, "周五");
  assert.equal(updates.at(-1).status, "done");
  assert.equal(xhr.aborted, true);
});

test("HTTP 200 JSON business errors are shown instead of treated as SSE", () => {
  const xhr = new FakeXHR();
  xhr.contentType = "application/json";
  let state;
  startSummaryQuestion({
    domain: "example.com",
    token: "t",
    question: "问",
    onUpdate: (s) => {
      state = s;
    },
    xhrFactory: () => xhr,
  });
  xhr.append(
    JSON.stringify({ ret: "4001", info: { reason: "no_summaries" } }),
    true
  );
  assert.equal(state.status, "error");
  assert.match(state.error, /还没有可用的总结/);
});

test("stopping preserves received text and ignores late network output", () => {
  const xhr = new FakeXHR();
  let state;
  const request = startSummaryQuestion({
    domain: "example.com",
    token: "t",
    question: "问",
    onUpdate: (s) => {
      state = s;
    },
    xhrFactory: () => xhr,
  });
  xhr.append(meta + frame("delta", { paragraph_id: 1, text: "部分" }));
  request.cancel();
  xhr.append(frame("done", { finish_reason: "stop" }));
  assert.equal(state.status, "stopped");
  assert.equal(state.text, "部分");
});
