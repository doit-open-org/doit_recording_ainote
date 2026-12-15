// POST SSE transport; no browser ReadableStream or additional native dependency.
function normalizeDomain(domain) {
  let value = String(domain || "").trim();
  try {
    value = decodeURIComponent(value);
  } catch (_) {}
  if (!value) throw new Error("暂时无法连接问答服务，请重新进入页面");
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  return value.replace(/\/api\/.*$/, "").replace(/\/+$/, "");
}

function apiError(payload = {}, status = 0) {
  const reason = payload.info?.reason;
  if (String(payload.ret) === "9" || status === 401 || status === 403)
    return "登录已失效，请重新登录后再试";
  const messages = {
    audio_missing: "这段录音已不存在或无法访问，请重新选择",
    folder_missing: "这个文件夹已不存在或无法访问",
    summary_not_ready: "请先完成这段录音的总结，再来提问",
    no_summaries: "还没有可用的总结，请先为录音生成 AI 总结",
    scope_too_large: "可用总结超出本次问答范围，请减少录音范围后重试",
    context_too_large: "当前对话内容过长，请新建对话后再试",
    generation_unconfigured: "问答服务暂不可用，请稍后再试",
  };
  return (
    messages[reason] ||
    payload.info?.message ||
    payload.desc ||
    (status
      ? `问答请求失败（${status}），请稍后再试`
      : "问答请求失败，请稍后再试")
  );
}

function trimHistory(history, limits = { rounds: 6, characters: 16000 }) {
  const result = history.map(({ question, answer }) => ({ question, answer }));
  const rounds = Math.min(6, limits.rounds || 6);
  const characters = Math.min(16000, limits.characters || 16000);
  const count = () =>
    result.reduce(
      (n, t) => n + Array.from(t.question).length + Array.from(t.answer).length,
      0
    );
  while (result.length && (result.length > rounds || count() > characters))
    result.shift();
  return result;
}

function createAnswerParser(onUpdate = () => {}) {
  let buffer = "";
  let ended = false;
  let sawMeta = false;
  const state = {
    paragraphs: [],
    sources: [],
    historyLimits: { rounds: 6, characters: 16000 },
    status: "streaming",
    finishReason: "",
    error: "",
    text: "",
  };
  function snapshot() {
    return {
      ...state,
      sources: state.sources.slice(),
      paragraphs: state.paragraphs.map((p) => ({
        ...p,
        citations: p.citations.slice(),
      })),
    };
  }
  function publish() {
    state.text = state.paragraphs.map((p) => p.text).join("\n\n");
    onUpdate(snapshot());
  }
  function fail(message) {
    if (ended) return;
    ended = true;
    state.status = "error";
    state.error = message;
    publish();
  }
  function event(frame) {
    if (ended) return;
    let type = "";
    const dataLines = [];
    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) type = line.slice(6).trim();
      if (line.startsWith("data:"))
        dataLines.push(line.slice(5).replace(/^ /, ""));
    }
    if (!["meta", "delta", "citations", "done", "error"].includes(type)) return;
    let data;
    try {
      data = JSON.parse(dataLines.join("\n"));
    } catch (_) {
      throw new Error("回答数据异常，请重新提问");
    }
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new Error("回答数据异常，请重新提问");
    if (type === "error") {
      fail(data.message || "回答未能完成，请重新提问");
      return;
    }
    if (type === "meta") {
      if (sawMeta || !Array.isArray(data.sources))
        throw new Error("回答来源异常，请重新提问");
      sawMeta = true;
      state.sources = data.sources;
      if (
        Number.isInteger(data.history_limits?.rounds) &&
        data.history_limits.rounds > 0 &&
        Number.isInteger(data.history_limits?.characters) &&
        data.history_limits.characters > 0
      )
        state.historyLimits = data.history_limits;
    } else {
      if (!sawMeta) throw new Error("回答缺少来源信息，请重新提问");
      if (type === "delta") {
        const id = data.paragraph_id;
        if (!Number.isInteger(id) || id < 1 || typeof data.text !== "string")
          throw new Error("回答段落异常，请重新提问");
        if (data.separator === true) {
          if (data.text !== "\n\n" || id !== state.paragraphs.length + 1)
            throw new Error("回答段落异常，请重新提问");
        } else {
          if (id === state.paragraphs.length + 1)
            state.paragraphs.push({ id, text: "", citations: [] });
          if (id !== state.paragraphs.length)
            throw new Error("回答段落顺序异常，请重新提问");
          state.paragraphs[id - 1].text += data.text;
        }
      } else if (type === "citations") {
        const paragraph = state.paragraphs[data.paragraph_id - 1];
        const target = data.target;
        const points = Array.from(paragraph?.text || "");
        const previousEnd = paragraph?.citations.slice(-1)[0]?.end || 0;
        if (
          !paragraph ||
          data.paragraph_id !== state.paragraphs.length ||
          !target ||
          !Number.isInteger(target.start) ||
          !Number.isInteger(target.end) ||
          target.start < previousEnd ||
          target.start >= target.end ||
          target.end !== points.length ||
          !target.text?.trim() ||
          points.slice(target.start, target.end).join("") !== target.text ||
          !Array.isArray(data.sources) ||
          !data.sources.length
        )
          throw new Error("回答引用校验失败，已保留收到的内容");
        const refs = [];
        for (const ref of data.sources) {
          const source = state.sources.find(
            (s) =>
              s.source_id === ref?.source_id &&
              s.audio_id === ref.audio_id &&
              s.task_id === ref.task_id
          );
          if (!source) throw new Error("回答引用来源异常，已保留收到的内容");
          if (!refs.includes(source.source_id)) refs.push(source.source_id);
        }
        paragraph.citations.push({
          start: target.start,
          end: target.end,
          sources: refs,
        });
      } else if (type === "done") {
        if (
          !["stop", "length"].includes(data.finish_reason) ||
          !state.paragraphs.some((p) => p.text.trim())
        )
          throw new Error("未收到完整回答，请重新提问");
        ended = true;
        state.status = "done";
        state.finishReason = data.finish_reason;
      }
    }
    publish();
  }
  function push(chunk, final = false) {
    if (ended) return;
    buffer += chunk;
    // Preserve a trailing CR until its possible LF arrives in the next chunk.
    let safeLength =
      !final && buffer.endsWith("\r") ? buffer.length - 1 : buffer.length;
    let normalized = buffer.slice(0, safeLength).replace(/\r\n|\r/g, "\n");
    buffer = normalized + buffer.slice(safeLength);
    let boundary;
    try {
      while (!ended && (boundary = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        event(frame);
      }
      if (final && !ended) fail("回答连接已中断，已保留收到的内容，请重新提问");
    } catch (error) {
      fail(error.message);
    }
  }
  return { push, fail, snapshot, isEnded: () => ended };
}

function startSummaryQuestion({
  domain,
  token,
  question,
  history = [],
  onUpdate,
  xhrFactory = () => new XMLHttpRequest(),
}) {
  const base = normalizeDomain(domain);
  if (!token) throw new Error("登录已失效，请重新登录后再试");
  const text = String(question || "").trim();
  if (!text || Array.from(text).length > 2000)
    throw new Error("请输入 1～2000 个字符的问题");
  const parser = createAnswerParser(onUpdate);
  const xhr = xhrFactory();
  let offset = 0;
  let disposed = false;
  let stopped = false;
  let sse = false;
  function drain(final) {
    if (disposed || stopped) return;
    const contentType = xhr.getResponseHeader("Content-Type") || "";
    sse =
      /text\/event-stream/i.test(contentType) &&
      xhr.status >= 200 &&
      xhr.status < 300;
    if (!sse) {
      if (final) {
        let payload = {};
        try {
          payload = JSON.parse(xhr.responseText || "{}");
        } catch (_) {}
        parser.fail(apiError(payload, xhr.status));
      }
      return;
    }
    const value = xhr.responseText || "";
    // Do not hand an unfinished UTF-16 surrogate to the parser.
    let end = value.length;
    if (!final && end && /[\uD800-\uDBFF]/.test(value.charAt(end - 1))) end--;
    if (end > offset || final) parser.push(value.slice(offset, end), final);
    offset = end;
    if (parser.isEnded() && !final) {
      stopped = true;
      xhr.abort();
    }
  }
  xhr.open(
    "POST",
    `${base}/api/app/audio_recording_translate/summary/ask`,
    true
  );
  xhr.setRequestHeader("Content-Type", "application/json");
  xhr.setRequestHeader("Accept", "text/event-stream");
  xhr.responseType = "text";
  xhr.timeout = 150000;
  xhr.onprogress = () => drain(false);
  xhr.onreadystatechange = () => {
    if (xhr.readyState === 3 || xhr.readyState === 4)
      drain(xhr.readyState === 4);
  };
  xhr.onload = () => drain(true);
  xhr.onerror = () => {
    if (!disposed && !stopped)
      parser.fail("网络连接失败，已保留收到的内容，请检查网络后重试");
  };
  xhr.ontimeout = () => {
    if (!disposed && !stopped) parser.fail("回答等待超时，请稍后重新提问");
  };
  xhr.send(
    JSON.stringify({
      token,
      question: text,
      scope: { type: "all" },
      history: trimHistory(history),
    })
  );
  return {
    cancel() {
      if (disposed || stopped || parser.isEnded()) return;
      stopped = true;
      xhr.abort();
      onUpdate({
        ...parser.snapshot(),
        status: "stopped",
        error: "已停止生成",
      });
    },
    dispose() {
      disposed = true;
      stopped = true;
      xhr.abort();
    },
  };
}

module.exports = {
  createAnswerParser,
  startSummaryQuestion,
  trimHistory,
  apiError,
};
