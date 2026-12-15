import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Feather from "react-native-vector-icons/Feather";
import { startSummaryQuestion, trimHistory } from "../services/summaryQuestion";

type Turn = {
  id: number;
  question: string;
  paragraphs: Array<{
    id: number;
    text: string;
    citations: Array<{ start: number; end: number; sources: string[] }>;
  }>;
  sources: any[];
  status: string;
  finishReason?: string;
  error?: string;
  text?: string;
};

export default function SummaryQuestion({
  domain,
  token,
  onClose,
}: {
  domain: string;
  token: string;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState<any>(null);
  const request = useRef<any>(null);
  const sending = useRef(false);
  const history = useRef<Array<{ question: string; answer: string }>>([]);
  const limits = useRef({ rounds: 6, characters: 16000 });
  const scroll = useRef<ScrollView>(null);
  const nearBottom = useRef(true);
  const alive = useRef(true);
  const sequence = useRef(0);
  const timer = useRef<any>(null);
  const pending = useRef<any>(null);

  function flush() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!alive.current || !pending.current) return;
    const { id, data } = pending.current;
    pending.current = null;
    setTurns((previous) =>
      previous.map((turn) => (turn.id === id ? { ...turn, ...data } : turn))
    );
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      request.current?.dispose();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (source) setSource(null);
      else onClose();
      return true;
    });
    return () => sub.remove();
  }, [source, onClose]);

  function send(value = question) {
    const text = value.trim();
    if (sending.current || !text) return;
    if (Array.from(text).length > 2000) {
      Alert.alert("问题过长", "请输入不超过 2000 个字符的问题");
      return;
    }
    if (!token) {
      Alert.alert("请重新登录", "登录信息已失效，请重新登录后再试");
      return;
    }
    const id = ++sequence.current;
    let remembered = false;
    sending.current = true;
    setTurns((previous) => [
      ...previous,
      { id, question: text, paragraphs: [], sources: [], status: "streaming" },
    ]);
    setQuestion("");
    setBusy(true);
    nearBottom.current = true;
    try {
      request.current = startSummaryQuestion({
        domain,
        token,
        question: text,
        history: history.current,
        onUpdate: (data: any) => {
          if (!alive.current) return;
          pending.current = { id, data };
          const terminal = data.status !== "streaming";
          if (terminal) {
            flush();
            sending.current = false;
            setBusy(false);
            if (
              !remembered &&
              data.status === "done" &&
              data.finishReason === "stop"
            ) {
              remembered = true;
              limits.current = data.historyLimits;
              history.current = trimHistory(
                [...history.current, { question: text, answer: data.text }],
                limits.current
              );
            }
          } else if (!timer.current) timer.current = setTimeout(flush, 60);
        },
      });
    } catch (error: any) {
      sending.current = false;
      setBusy(false);
      setTurns((previous) =>
        previous.map((turn) =>
          turn.id === id
            ? { ...turn, status: "error", error: error.message }
            : turn
        )
      );
    }
  }

  function newConversation() {
    if (!turns.length) return;
    Alert.alert("开始新对话？", "当前对话将被清空。录音和总结会保留。", [
      { text: "取消", style: "cancel" },
      {
        text: "新对话",
        onPress: () => {
          request.current?.dispose();
          if (timer.current) clearTimeout(timer.current);
          timer.current = null;
          pending.current = null;
          history.current = [];
          sending.current = false;
          setTurns([]);
          setQuestion("");
          setBusy(false);
          setSource(null);
        },
      },
    ]);
  }

  function renderParagraph(turn: Turn, paragraph: Turn["paragraphs"][number]) {
    const points = Array.from(paragraph.text);
    let offset = 0;
    const children: React.ReactNode[] = [];
    paragraph.citations.forEach((citation, index) => {
      children.push(points.slice(offset, citation.end).join(""));
      citation.sources.forEach((ref) => {
        const item = turn.sources.find((s) => s.source_id === ref);
        if (item)
          children.push(
            <Text
              key={`${index}:${ref}`}
              accessibilityRole="button"
              accessibilityLabel={`查看引用：${item.title}`}
              style={styles.citation}
              onPress={() => setSource(item)}
            >
              {" "}
              [{ref}]{" "}
            </Text>
          );
      });
      offset = citation.end;
    });
    children.push(points.slice(offset).join(""));
    return (
      <Text selectable key={paragraph.id} style={styles.answerText}>
        {children}
      </Text>
    );
  }

  if (source)
    return (
      <View style={styles.page}>
        <View style={styles.header}>
          <TouchableOpacity
            accessibilityLabel="返回问答"
            style={styles.iconButton}
            onPress={() => setSource(null)}
          >
            <Feather name="chevron-left" size={24} color="#26322D" />
          </TouchableOpacity>
          <Text style={styles.title}>引用来源</Text>
          <View style={styles.iconButton} />
        </View>
        <ScrollView contentContainerStyle={styles.sourceContent}>
          <Text style={styles.sourceTitle}>{source.title || "录音总结"}</Text>
          <Text style={styles.sourceHint}>本次回答使用的总结内容</Text>
          <Text selectable style={styles.sourceText}>
            {source.summary_md}
          </Text>
          {Array.isArray(source.todos) && source.todos.length ? (
            <>
              <Text style={styles.sourceTitle}>相关待办</Text>
              {source.todos.map((todo: any, index: number) => (
                <Text selectable key={index} style={styles.sourceText}>
                  •{" "}
                  {typeof todo === "string"
                    ? todo
                    : `${todo.content || ""}${
                        todo.assignee ? `（${todo.assignee}）` : ""
                      }${todo.deadline ? ` · ${todo.deadline}` : ""}`}
                </Text>
              ))}
            </>
          ) : null}
        </ScrollView>
      </View>
    );

  return (
    <KeyboardAvoidingView
      style={styles.page}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={styles.header}>
        <TouchableOpacity
          accessibilityLabel="返回文件"
          style={styles.iconButton}
          onPress={onClose}
        >
          <Feather name="chevron-left" size={24} color="#26322D" />
        </TouchableOpacity>
        <View style={styles.heading}>
          <Text style={styles.title}>AI 问答</Text>
          <Text style={styles.subtitle}>基于已完成的录音总结</Text>
        </View>
        <TouchableOpacity
          accessibilityLabel="新对话"
          style={styles.iconButton}
          onPress={newConversation}
        >
          <Feather name="edit" size={20} color="#52615A" />
        </TouchableOpacity>
      </View>
      <View style={styles.scope}>
        <Feather name="layers" size={14} color="#65746D" />
        <Text style={styles.scopeText}>全部已完成总结</Text>
      </View>
      <ScrollView
        ref={scroll}
        style={styles.messages}
        contentContainerStyle={styles.messageContent}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={100}
        onScroll={({ nativeEvent: e }) => {
          nearBottom.current =
            e.contentSize.height -
              e.contentOffset.y -
              e.layoutMeasurement.height <
            100;
        }}
        onContentSizeChange={() => {
          if (nearBottom.current)
            scroll.current?.scrollToEnd({ animated: false });
        }}
      >
        {!turns.length ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Feather name="message-square" size={28} color="#3478F6" />
            </View>
            <Text style={styles.emptyTitle}>聊聊录音里的内容</Text>
            <Text style={styles.emptyText}>
              查找重点、梳理待办，或继续追问细节。回答会附上可查看的总结来源。
            </Text>
            {["最近的会议有哪些待办？", "帮我梳理近期录音的重点"].map(
              (text) => (
                <TouchableOpacity
                  key={text}
                  style={styles.suggestion}
                  onPress={() => setQuestion(text)}
                >
                  <Text style={styles.suggestionText}>{text}</Text>
                  <Feather name="arrow-up-left" size={15} color="#87928C" />
                </TouchableOpacity>
              )
            )}
            <Text style={styles.sessionHint}>对话仅在当前页面保留</Text>
          </View>
        ) : null}
        {turns.map((turn) => (
          <View key={turn.id} style={styles.turn}>
            <View style={styles.questionBubble}>
              <Text selectable style={styles.questionText}>
                {turn.question}
              </Text>
            </View>
            <View style={styles.answerHeader}>
              <Feather name="message-square" size={15} color="#3478F6" />
              <Text style={styles.answerLabel}>AI 回答</Text>
            </View>
            {turn.paragraphs.map((paragraph) =>
              renderParagraph(turn, paragraph)
            )}
            {turn.status === "streaming" ? (
              <View style={styles.statusRow}>
                <ActivityIndicator size="small" color="#3478F6" />
                <Text style={styles.statusText}>
                  {turn.paragraphs.length ? "正在回答…" : "正在查找相关总结…"}
                </Text>
              </View>
            ) : null}
            {turn.status === "error" || turn.status === "stopped" ? (
              <View style={styles.failure}>
                <Text style={styles.failureText}>
                  {turn.error || "本次回答未完成"}
                </Text>
                {turn.status === "error" ? (
                  <TouchableOpacity
                    disabled={busy}
                    onPress={() => send(turn.question)}
                    style={styles.retry}
                  >
                    <Text style={styles.retryText}>重新提问</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
            {turn.finishReason === "length" ? (
              <Text style={styles.statusText}>
                回答已达长度上限，可以缩小问题后重新提问
              </Text>
            ) : null}
            {turn.status === "done" &&
            !turn.paragraphs.some((p) => p.citations.length) ? (
              <Text style={styles.statusText}>本次回答未附引用</Text>
            ) : null}
          </View>
        ))}
      </ScrollView>
      <View style={styles.composer}>
        {busy ? (
          <TouchableOpacity
            style={styles.stop}
            onPress={() => request.current?.cancel()}
          >
            <Feather name="square" size={13} color="#52615A" />
            <Text style={styles.stopText}>停止生成</Text>
          </TouchableOpacity>
        ) : null}
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            multiline
            placeholder="问问录音中的重点或待办…"
            placeholderTextColor="#939DA5"
            value={question}
            onChangeText={setQuestion}
            accessibilityLabel="输入问题"
          />
          <TouchableOpacity
            accessibilityLabel="发送问题"
            disabled={busy || !question.trim()}
            onPress={() => send()}
            style={[styles.send, (busy || !question.trim()) && styles.disabled]}
          >
            <Feather name="arrow-up" size={21} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        <Text style={styles.disclaimer}>
          AI 回答仅供参考，重要信息请核对录音总结
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#F5F6FA" },
  header: {
    height: 62,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E1E5EA",
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  heading: { flex: 1, alignItems: "center" },
  title: {
    flexShrink: 1,
    textAlign: "center",
    fontSize: 17,
    fontWeight: "600",
    color: "#26322D",
  },
  subtitle: { marginTop: 3, fontSize: 11, color: "#85908A" },
  scope: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  scopeText: { marginLeft: 7, fontSize: 12, color: "#65746D" },
  messages: { flex: 1 },
  messageContent: { paddingHorizontal: 20, paddingBottom: 18 },
  empty: { paddingTop: 40, paddingBottom: 24 },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: "#EAF0FF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 21, fontWeight: "600", color: "#26322D" },
  emptyText: {
    fontSize: 13,
    lineHeight: 22,
    color: "#7A8580",
    marginTop: 10,
    marginBottom: 24,
  },
  suggestion: {
    padding: 14,
    marginBottom: 10,
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  suggestionText: { color: "#52615A", fontSize: 13 },
  sessionHint: { marginTop: 12, fontSize: 11, color: "#939DA5" },
  turn: { marginVertical: 15 },
  questionBubble: {
    alignSelf: "flex-end",
    maxWidth: "90%",
    padding: 13,
    borderRadius: 12,
    backgroundColor: "#3478F6",
    marginBottom: 22,
  },
  questionText: { fontSize: 15, lineHeight: 23, color: "#FFFFFF" },
  answerHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  answerLabel: { marginLeft: 7, fontSize: 12, color: "#7A8580" },
  answerText: {
    fontSize: 15,
    lineHeight: 26,
    color: "#26322D",
    marginBottom: 12,
  },
  citation: { color: "#2467E8", fontSize: 12, backgroundColor: "#E8EEFC" },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusText: { color: "#87928C", fontSize: 12, lineHeight: 20 },
  failure: { padding: 12, backgroundColor: "#FFF0EE", borderRadius: 8 },
  failureText: { color: "#9B5149", fontSize: 13, lineHeight: 20 },
  retry: { alignSelf: "flex-start", paddingVertical: 10 },
  retryText: { color: "#3478F6", fontSize: 13 },
  composer: {
    flexShrink: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E1E5EA",
    backgroundColor: "#FFFFFF",
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    padding: 8,
    borderRadius: 12,
    backgroundColor: "#F3F5F8",
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    paddingHorizontal: 6,
    paddingVertical: 8,
    fontSize: 15,
    color: "#26322D",
  },
  send: {
    width: 36,
    height: 36,
    marginBottom: 2,
    borderRadius: 18,
    backgroundColor: "#3478F6",
    alignItems: "center",
    justifyContent: "center",
  },
  disabled: { opacity: 0.35 },
  stop: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginBottom: 10,
    borderRadius: 15,
    backgroundColor: "#EFF2F6",
  },
  stopText: { marginLeft: 7, color: "#52615A", fontSize: 12 },
  disclaimer: {
    marginTop: 8,
    textAlign: "center",
    fontSize: 10,
    color: "#939DA5",
  },
  sourceContent: { padding: 22 },
  sourceTitle: {
    fontSize: 19,
    fontWeight: "600",
    color: "#26322D",
    marginBottom: 12,
  },
  sourceHint: { color: "#87928C", fontSize: 12, marginBottom: 20 },
  sourceText: {
    fontSize: 15,
    lineHeight: 26,
    color: "#34423C",
    marginBottom: 20,
  },
});
