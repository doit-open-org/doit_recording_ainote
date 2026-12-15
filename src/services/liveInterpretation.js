import {
  DeviceEventEmitter,
  NativeEventEmitter,
  NativeModules,
  Platform,
} from "react-native";
import NativeLocalStorage from "../../specs/NativeLocalStorage";
import { parseJsonValue, parseNativeBleMessage } from "../utils/nativeBleEvent";
import {
  buildStartMessage,
  buildWebSocketUrl,
  pendingTranscript,
  utteranceKey,
} from "../utils/interpretationProtocol";

const PCM_EVENT = "callJsNativeFeature";
const PCM_START = 1516;
const PCM_STOP = 1517;
const PCM_RESPONSE = 2514;
const MAX_BUFFERED_BYTES = 512 * 1024;
const START_TIMEOUT_MS = 10000;
const PCM_START_TIMEOUT_MS = 60000;
const FINISH_FALLBACK_MS = 800;
const BASE64_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64ToArrayBuffer(value) {
  const text = String(value || "").replace(/\s/g, "");
  const bytes = [];
  let buffer = 0;
  let bits = 0;
  for (const character of text) {
    if (character === "=") break;
    const index = BASE64_ALPHABET.indexOf(character);
    if (index < 0) continue;
    buffer = (buffer << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >>> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes).buffer;
}

function createLiveInterpretationSession({ token, wsUrl }) {
  let socket = null;
  let nativeSubscription = null;
  let nativeEmitter = null;
  let status = "idle";
  let sessionId = "";
  let source = "";
  let target = "zh-CHS";
  let startTimer = null;
  let finishTimer = null;
  let finishedSent = false;
  let disposed = false;
  let droppedChunks = 0;
  let lastTranslationSequence = 0;
  let finalResultReceived = false;
  let finalTranslationReceived = false;
  let confirmedKeys = new Set();
  let confirmed = [];
  let pending = "";
  let translations = [];
  const stateListeners = new Set();
  const contentListeners = new Set();

  function stateSnapshot(error = "") {
    return { status, error, sessionId, droppedChunks };
  }

  function contentSnapshot() {
    return { confirmed, pending, translations };
  }

  function publishState(next, details = {}) {
    status = next;
    const snapshot = { ...stateSnapshot(), ...details };
    stateListeners.forEach((listener) => listener(snapshot));
  }

  function publishContent() {
    const snapshot = contentSnapshot();
    contentListeners.forEach((listener) => listener(snapshot));
  }

  function clearTimers() {
    if (startTimer) clearTimeout(startTimer);
    if (finishTimer) clearTimeout(finishTimer);
    startTimer = null;
    finishTimer = null;
  }

  function sendNative(type, data) {
    if (!NativeLocalStorage?.sendDataByType)
      throw new Error("当前版本暂不支持手机麦克风，请更新应用后重试");
    Promise.resolve(
      NativeLocalStorage.sendDataByType(JSON.stringify({ type, data }))
    ).catch(() => undefined);
  }

  function stopNative() {
    if (!sessionId) return;
    try {
      sendNative(PCM_STOP, { sessionId });
    } catch (_) {}
  }

  function closeSocket() {
    const current = socket;
    socket = null;
    if (current) {
      current.onopen = null;
      current.onmessage = null;
      current.onerror = null;
      current.onclose = null;
      try {
        current.close();
      } catch (_) {}
    }
  }

  function fail(message) {
    if (disposed) return;
    clearTimers();
    stopNative();
    closeSocket();
    publishState("error", { error: String(message || "同声传译失败") });
  }

  function sendFinish() {
    if (finishedSent || !socket || socket.readyState !== 1) return;
    finishedSent = true;
    socket.send(JSON.stringify({ type: "finish" }));
  }

  function addConfirmed(text, key) {
    const normalized = String(text || "").trim();
    if (!normalized || confirmedKeys.has(key)) return;
    confirmedKeys.add(key);
    confirmed = [...confirmed, { key, text: normalized }];
  }

  function completeWhenFinalMessagesArrive() {
    if (!finalResultReceived || !finalTranslationReceived) return;
    clearTimers();
    closeSocket();
    publishState("done");
  }

  function handleResult(message) {
    const result = message?.payload?.result || {};
    const fullText = String(result.text || "");
    const utterances = Array.isArray(result.utterances)
      ? result.utterances
      : [];
    utterances.forEach((utterance) => {
      if (utterance?.definite && utterance.text)
        addConfirmed(utterance.text, utteranceKey(utterance));
    });
    const confirmedText = confirmed.map((item) => item.text).join("");
    pending = pendingTranscript(fullText, confirmedText);
    if (message.is_last && pending.trim()) {
      addConfirmed(pending, `final-${confirmed.length}`);
      pending = "";
    }
    if (message.is_last) finalResultReceived = true;
    publishContent();
    completeWhenFinalMessagesArrive();
  }

  function handleTranslation(message) {
    const sequence = Number(message.sequence || 0);
    const duplicate = sequence && sequence <= lastTranslationSequence;
    if (sequence && !duplicate) lastTranslationSequence = sequence;
    const translatedText = String(message?.payload?.result?.text || "").trim();
    if (translatedText && !duplicate) {
      translations = [
        ...translations,
        {
          sequence,
          text: translatedText,
          sourceText: String(message?.payload?.source_text || ""),
        },
      ];
      publishContent();
    }
    if (message.is_last) {
      finalTranslationReceived = true;
      completeWhenFinalMessagesArrive();
    }
  }

  function handleServerMessage(raw) {
    let message;
    try {
      message = JSON.parse(String(raw));
    } catch (_) {
      fail("服务端返回了无效数据");
      return;
    }
    if (message.type === "started") {
      if (startTimer) clearTimeout(startTimer);
      publishState("requestingPermission");
      try {
        sendNative(PCM_START, {
          sessionId,
          sampleRate: 16000,
          channels: 1,
          bits: 16,
          chunkSamples: 3200,
        });
        startTimer = setTimeout(
          () => fail("麦克风启动超时，请重试"),
          PCM_START_TIMEOUT_MS
        );
      } catch (error) {
        fail(error.message);
      }
      return;
    }
    if (message.type === "result") {
      handleResult(message);
      return;
    }
    if (message.type === "translation") {
      handleTranslation(message);
      return;
    }
    if (message.type === "error") {
      fail(
        message.message ||
          message?.payload?.message ||
          `服务端错误 ${message.code}`
      );
      return;
    }
    if (message.type === "closed" && !["done", "idle"].includes(status))
      fail(message.reason || "识别服务已关闭");
  }

  function handleNativeEvent(raw) {
    const message = parseNativeBleMessage(raw);
    if (Number(message?.type) !== PCM_RESPONSE) return;
    const data = parseJsonValue(message.data) || {};
    if (String(data.sessionId || "") !== sessionId) return;
    const nativeState = String(data.state || "");
    if (nativeState === "started") {
      if (startTimer) clearTimeout(startTimer);
      startTimer = null;
      publishState("streaming");
      return;
    }
    if (nativeState === "data") {
      if (status !== "streaming" || !socket || socket.readyState !== 1) return;
      if (Number(socket.bufferedAmount || 0) > MAX_BUFFERED_BYTES) {
        droppedChunks += 1;
        if (droppedChunks % 5 === 1) publishState(status);
        return;
      }
      socket.send(base64ToArrayBuffer(data.base64));
      return;
    }
    if (nativeState === "stopped") {
      if (finishTimer) clearTimeout(finishTimer);
      finishTimer = null;
      sendFinish();
      return;
    }
    if (nativeState === "permissionDenied") {
      fail("没有麦克风权限");
      return;
    }
    if (nativeState === "interrupted") {
      fail("麦克风采集被系统中断");
      return;
    }
    if (nativeState === "error") fail(data.message || "麦克风采集失败");
  }

  function listenNative() {
    if (nativeSubscription) return;
    const iosModule = NativeModules?.NativeEventSendModule;
    if (Platform.OS === "ios" && iosModule) {
      iosModule.myInit?.();
      nativeEmitter = new NativeEventEmitter(iosModule);
      nativeSubscription = nativeEmitter.addListener(
        PCM_EVENT,
        handleNativeEvent
      );
    } else {
      nativeSubscription = DeviceEventEmitter.addListener(
        PCM_EVENT,
        handleNativeEvent
      );
    }
  }

  function resetContent() {
    droppedChunks = 0;
    lastTranslationSequence = 0;
    finalResultReceived = false;
    finalTranslationReceived = false;
    confirmedKeys = new Set();
    confirmed = [];
    pending = "";
    translations = [];
    publishContent();
  }

  function start(options) {
    if (disposed) throw new Error("同声传译页面已关闭");
    if (!token) throw new Error("登录信息已失效，请重新登录");
    if (!/^wss?:\/\/[^\s]+$/i.test(String(wsUrl || "")))
      throw new Error("同传服务地址不可用，请重新进入页面后重试");
    if (!["idle", "done", "error"].includes(status)) return;
    clearTimers();
    stopNative();
    closeSocket();
    resetContent();
    source = String(options?.source || "");
    target = String(options?.target || "zh-CHS");
    const startMessage = buildStartMessage(source, target);
    sessionId = `interpret-${Date.now()}`;
    finishedSent = false;
    listenNative();
    publishState("connecting");
    const current = new WebSocket(buildWebSocketUrl(wsUrl, token));
    socket = current;
    current.onopen = () => {
      if (socket !== current) return;
      current.send(JSON.stringify(startMessage));
      startTimer = setTimeout(
        () => fail("等待识别服务响应超时"),
        START_TIMEOUT_MS
      );
    };
    current.onmessage = (event) => {
      if (socket === current && typeof event.data === "string")
        handleServerMessage(event.data);
    };
    current.onerror = () => {
      if (socket === current) fail("无法连接同声传译服务");
    };
    current.onclose = () => {
      if (socket === current && !["done", "idle", "error"].includes(status))
        fail("同声传译连接意外关闭");
    };
  }

  function finish() {
    if (["idle", "done", "error", "finishing"].includes(status)) return;
    if (status === "connecting") {
      stopNative();
      closeSocket();
      clearTimers();
      publishState("idle");
      return;
    }
    publishState("finishing");
    stopNative();
    finishTimer = setTimeout(sendFinish, FINISH_FALLBACK_MS);
  }

  function dispose() {
    if (disposed) return;
    stopNative();
    closeSocket();
    clearTimers();
    nativeSubscription?.remove();
    nativeSubscription = null;
    nativeEmitter = null;
    disposed = true;
    status = "idle";
  }

  function onStateChange(listener) {
    stateListeners.add(listener);
    listener(stateSnapshot());
    return () => stateListeners.delete(listener);
  }

  function onContentChange(listener) {
    contentListeners.add(listener);
    listener(contentSnapshot());
    return () => contentListeners.delete(listener);
  }

  return { dispose, finish, onContentChange, onStateChange, start };
}

export { createLiveInterpretationSession };
