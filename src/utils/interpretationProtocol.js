const SOURCE_LANGUAGES = Object.freeze([
  { value: "", label: "自动识别" },
  { value: "zh-CN", label: "中文" },
  { value: "en-US", label: "英语" },
  { value: "ja-JP", label: "日语" },
  { value: "ko-KR", label: "韩语" },
  { value: "de-DE", label: "德语" },
  { value: "fr-FR", label: "法语" },
  { value: "ru-RU", label: "俄语" },
  { value: "es-MX", label: "西班牙语" },
  { value: "pt-BR", label: "葡萄牙语" },
  { value: "vi-VN", label: "越南语" },
  { value: "th-TH", label: "泰语" },
  { value: "id-ID", label: "印尼语" },
]);

const TARGET_LANGUAGES = Object.freeze([
  { value: "zh-CHS", label: "中文" },
  { value: "en", label: "英语" },
  { value: "ja", label: "日语" },
  { value: "ko", label: "韩语" },
  { value: "de", label: "德语" },
  { value: "fr", label: "法语" },
  { value: "ru", label: "俄语" },
  { value: "es", label: "西班牙语" },
  { value: "pt", label: "葡萄牙语" },
  { value: "vi", label: "越南语" },
  { value: "th", label: "泰语" },
  { value: "id", label: "印尼语" },
]);

function buildStartMessage(source, target) {
  const normalizedTarget = String(target || "").trim();
  if (!normalizedTarget) throw new Error("请选择翻译目标语言");
  return {
    type: "start",
    target: normalizedTarget,
    format: "pcm",
    rate: 16000,
    bits: 16,
    channel: 1,
    ...(source ? { language: source } : {}),
  };
}

function buildWebSocketUrl(address, token) {
  const separator = String(address).includes("?") ? "&" : "?";
  return `${address}${separator}token=${encodeURIComponent(
    String(token || "")
  )}`;
}

function utteranceKey(utterance) {
  return `${utterance?.start_time ?? ""}-${utterance?.end_time ?? ""}`;
}

function pendingTranscript(fullText, confirmedText) {
  const text = String(fullText || "");
  const confirmed = String(confirmedText || "");
  if (!confirmed) return text;
  if (text.startsWith(confirmed)) return text.slice(confirmed.length);
  const compactConfirmed = confirmed.replace(/[\p{P}\s]/gu, "");
  let matched = 0;
  let end = 0;
  for (const character of text) {
    if (matched === compactConfirmed.length) {
      return text.slice(end).replace(/^[。！？!?.;；…\p{Pe}\p{Pf}\s]+/u, "");
    }
    if (!/[\p{P}\s]/u.test(character)) {
      if (!compactConfirmed.startsWith(character, matched)) return text;
      matched += character.length;
    }
    end += character.length;
  }
  return matched === compactConfirmed.length ? "" : text;
}

module.exports = {
  SOURCE_LANGUAGES,
  TARGET_LANGUAGES,
  buildStartMessage,
  buildWebSocketUrl,
  pendingTranscript,
  utteranceKey,
};
