import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  DeviceEventEmitter,
  PermissionsAndroid,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Feather from "react-native-vector-icons/Feather";
import { createLiveInterpretationSession } from "../services/liveInterpretation";
import { createInterpretationStartGate } from "../utils/interpretationStartGate";
import { createMicrophonePermissionRequest } from "../utils/microphonePermission";
import { parseJsonValue, parseNativeBleMessage } from "../utils/nativeBleEvent";
import NativeLocalStorage from "../../specs/NativeLocalStorage";
import {
  SOURCE_LANGUAGES,
  TARGET_LANGUAGES,
} from "../utils/interpretationProtocol";

type Status =
  | "idle"
  | "connecting"
  | "requestingPermission"
  | "streaming"
  | "finishing"
  | "done"
  | "error";

const STATUS_TEXT: Record<Status, string> = {
  idle: "准备开始",
  connecting: "正在连接",
  requestingPermission: "正在启用麦克风",
  streaming: "正在同传",
  finishing: "正在整理最后内容",
  done: "本轮已结束",
  error: "连接失败",
};

function formatDuration(seconds: number) {
  const minute = Math.floor(seconds / 60);
  const second = seconds % 60;
  return `${String(minute).padStart(2, "0")}:${String(second).padStart(
    2,
    "0"
  )}`;
}

export default function LiveInterpretation({
  token,
  wsUrl,
}: {
  token: string;
  wsUrl: string;
}) {
  const session = useMemo(
    () => createLiveInterpretationSession({ token, wsUrl }),
    [token, wsUrl]
  );
  const [source, setSource] = useState("zh-CN");
  const [target, setTarget] = useState("en");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [droppedChunks, setDroppedChunks] = useState(0);
  const [confirmed, setConfirmed] = useState<
    Array<{ key: string; text: string }>
  >([]);
  const [pending, setPending] = useState("");
  const [translations, setTranslations] = useState<
    Array<{ sequence: number; text: string; sourceText: string }>
  >([]);
  const [seconds, setSeconds] = useState(0);
  const permissionRequest = useRef<any>(null);

  const startGate = useMemo(
    () =>
      createInterpretationStartGate({
        session,
        getAppState: () => AppState.currentState,
        ensurePermission: async () => {
          if (Platform.OS !== "android") return;
          const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
          const current = createMicrophonePermissionRequest({
            check: () => PermissionsAndroid.check(permission),
            send: () =>
              NativeLocalStorage.sendDataByType(
                JSON.stringify({ type: 92, data: {} })
              ),
            subscribe: (listener: (value: unknown) => void) =>
              DeviceEventEmitter.addListener("getDeviceData", (raw) => {
                const message = parseNativeBleMessage(raw);
                const data = parseJsonValue(message?.data);
                const value = data?.["92"];
                if (value !== undefined && value !== null) listener(value);
              }),
          });
          permissionRequest.current = current;
          try {
            await current.promise;
          } finally {
            if (permissionRequest.current === current)
              permissionRequest.current = null;
          }
        },
        cancelPermission: () => permissionRequest.current?.cancel(),
        onPreparing: () => {
          setStatus("requestingPermission");
          setError("");
        },
        onError: (nextError: any) => {
          setStatus("error");
          setError(nextError?.message || "无法开始同声传译");
        },
        onCancelled: () => {
          setStatus("idle");
          setError("");
        },
      }),
    [session]
  );

  const active = [
    "connecting",
    "requestingPermission",
    "streaming",
    "finishing",
  ].includes(status);

  useEffect(() => {
    const removeState = session.onStateChange((next: any) => {
      setStatus(next.status);
      setError(next.error || "");
      setDroppedChunks(Number(next.droppedChunks || 0));
      if (next.status === "connecting") setSeconds(0);
    });
    const removeContent = session.onContentChange((next: any) => {
      setConfirmed(next.confirmed || []);
      setPending(next.pending || "");
      setTranslations(next.translations || []);
    });
    const appState = AppState.addEventListener("change", (next) => {
      startGate.handleAppState(next);
    });
    return () => {
      removeState();
      removeContent();
      appState.remove();
      startGate.dispose();
      session.dispose();
    };
  }, [session, startGate]);

  useEffect(() => {
    if (status !== "streaming") return;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [status]);

  function start() {
    void startGate.start({ source, target });
  }

  function renderLanguages(
    items: ReadonlyArray<{ value: string; label: string }>,
    value: string,
    onChange: (next: string) => void
  ) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.languageOptions}
      >
        {items.map((item) => {
          const selected = value === item.value;
          return (
            <TouchableOpacity
              key={item.value || "auto"}
              disabled={active}
              style={[
                styles.languageOption,
                selected && styles.languageOptionActive,
              ]}
              onPress={() => onChange(item.value)}
            >
              <Text
                style={[
                  styles.languageOptionText,
                  selected && styles.languageOptionTextActive,
                ]}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    );
  }

  return (
    <View style={styles.page}>
      <View style={styles.languageRow}>
        <View style={styles.languageColumn}>
          <Text style={styles.label}>说话语言</Text>
          {renderLanguages(SOURCE_LANGUAGES, source, setSource)}
        </View>
        <Feather name="arrow-down" size={18} color="#89938E" />
        <View style={styles.languageColumn}>
          <Text style={styles.label}>翻译为</Text>
          {renderLanguages(TARGET_LANGUAGES, target, setTarget)}
        </View>
      </View>

      <View style={styles.sessionLine}>
        <View
          style={[
            styles.statusDot,
            status === "streaming" && styles.statusDotActive,
            status === "error" && styles.statusDotError,
          ]}
        />
        <Text style={styles.statusText}>{STATUS_TEXT[status]}</Text>
        <Text style={styles.timer}>{formatDuration(seconds)}</Text>
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {droppedChunks ? (
        <Text style={styles.warningText}>
          网络较慢，已跳过 {droppedChunks} 个音频片段
        </Text>
      ) : null}

      <View style={styles.transcriptSection}>
        <View style={styles.sectionTitleRow}>
          <Text style={styles.sectionTitle}>原文</Text>
          {status === "streaming" ? (
            <View style={styles.liveBadge}>
              <Text style={styles.liveBadgeText}>实时</Text>
            </View>
          ) : null}
        </View>
        {confirmed.length || pending ? (
          <View>
            {confirmed.map((item) => (
              <Text key={item.key} style={styles.confirmedText}>
                {item.text}
              </Text>
            ))}
            {pending ? <Text style={styles.pendingText}>{pending}</Text> : null}
          </View>
        ) : (
          <Text style={styles.emptyText}>开始后，识别到的内容会显示在这里</Text>
        )}
      </View>

      <View style={styles.translationSection}>
        <Text style={styles.sectionTitle}>译文</Text>
        {translations.length ? (
          translations.map((item) => (
            <View
              key={`${item.sequence}-${item.text}`}
              style={styles.translationItem}
            >
              <Text style={styles.translationText}>{item.text}</Text>
              {item.sourceText ? (
                <Text numberOfLines={2} style={styles.sourceText}>
                  {item.sourceText}
                </Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text style={styles.emptyText}>确认后的译文会逐句显示</Text>
        )}
      </View>

      <TouchableOpacity
        disabled={status === "finishing"}
        style={[
          styles.actionButton,
          active && styles.actionButtonStop,
          status === "finishing" && styles.actionButtonDisabled,
        ]}
        onPress={active ? startGate.stop : start}
      >
        {["connecting", "requestingPermission", "finishing"].includes(
          status
        ) ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Feather name={active ? "square" : "mic"} size={21} color="#FFFFFF" />
        )}
        <Text style={styles.actionButtonText}>
          {active
            ? status === "finishing"
              ? "正在结束"
              : "结束同传"
            : "开始同传"}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingBottom: 28 },
  languageRow: { alignItems: "center" },
  languageColumn: { width: "100%" },
  label: {
    marginBottom: 8,
    color: "#66716C",
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0,
  },
  languageOptions: { paddingBottom: 10 },
  languageOption: {
    height: 34,
    marginRight: 8,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#D4DAD7",
    borderRadius: 6,
    backgroundColor: "#FFFFFF",
  },
  languageOptionActive: { borderColor: "#3478F6", backgroundColor: "#EDF3FF" },
  languageOptionText: { color: "#5E6964", fontSize: 12, letterSpacing: 0 },
  languageOptionTextActive: { color: "#2467E8", fontWeight: "700" },
  sessionLine: {
    minHeight: 48,
    marginTop: 18,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: "#DDE2DF",
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#A5ADA9",
  },
  statusDotActive: { backgroundColor: "#2EA56F" },
  statusDotError: { backgroundColor: "#C94A4A" },
  statusText: {
    marginLeft: 8,
    color: "#4D5953",
    fontSize: 12,
    letterSpacing: 0,
  },
  timer: {
    marginLeft: "auto",
    color: "#27322D",
    fontSize: 14,
    fontVariant: ["tabular-nums"],
    letterSpacing: 0,
  },
  errorText: { marginTop: 12, color: "#A53D3D", fontSize: 12, lineHeight: 18 },
  warningText: {
    marginTop: 12,
    color: "#8C6418",
    fontSize: 12,
    lineHeight: 18,
  },
  transcriptSection: { marginTop: 22 },
  translationSection: {
    marginTop: 22,
    paddingTop: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#DDE2DF",
  },
  sectionTitleRow: { flexDirection: "row", alignItems: "center" },
  sectionTitle: {
    color: "#27322D",
    fontSize: 15,
    fontWeight: "700",
    letterSpacing: 0,
  },
  liveBadge: {
    marginLeft: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: "#E8F6EF",
  },
  liveBadgeText: { color: "#25835A", fontSize: 10, fontWeight: "700" },
  confirmedText: {
    marginTop: 12,
    color: "#27322D",
    fontSize: 15,
    lineHeight: 25,
  },
  pendingText: {
    marginTop: 12,
    color: "#9AA29E",
    fontSize: 15,
    lineHeight: 25,
  },
  emptyText: { marginTop: 14, color: "#969F9A", fontSize: 13, lineHeight: 20 },
  translationItem: {
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E1E5E3",
  },
  translationText: { color: "#27322D", fontSize: 15, lineHeight: 25 },
  sourceText: { marginTop: 5, color: "#929B96", fontSize: 11, lineHeight: 17 },
  actionButton: {
    height: 50,
    marginTop: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#3478F6",
    borderRadius: 6,
  },
  actionButtonStop: { backgroundColor: "#303A35" },
  actionButtonDisabled: { opacity: 0.65 },
  actionButtonText: {
    marginLeft: 9,
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0,
  },
});
