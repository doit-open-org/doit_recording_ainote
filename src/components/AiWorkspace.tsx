import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Feather from "react-native-vector-icons/Feather";
import { WebView } from "react-native-webview";
import NativeLocalStorage from "../../specs/NativeLocalStorage";
import { createAudioAiApi } from "../services/audioAiApi";
import { addMindmapTitle } from "../utils/mindmap";
import { extractTranscriptSegments } from "../utils/transcript";
import FloatingNotice from "./FloatingNotice";
import { audioAiError } from "../utils/audioAiError";
import { audioFileSource } from "../utils/audioFileSource";
import { checkAudioAccess } from "../utils/audioCredits";

type AiTab = "transcript" | "summary" | "mindmap";
type DeviceFile = {
  fileName: string;
  duration: number;
  fileType: number;
  size: number;
};
type Template = {
  template_id: string;
  name: string;
  description?: string;
  labels?: string[];
};
type Category = { category_id: string; name: string; templates: Template[] };
type Language = { language_id: number; code: string; name: string };

const TASKS_KEY = "ainote.aiTasks.v1";

function readTasks() {
  try {
    return JSON.parse(NativeLocalStorage?.getItem(TASKS_KEY) || "{}");
  } catch (_) {
    return {};
  }
}

function writeTask(key: string, value: any) {
  const next = { ...readTasks(), [key]: value };
  NativeLocalStorage?.setItem(TASKS_KEY, JSON.stringify(next));
}

function parseTimestamp(fileName: string) {
  if (!/^\d{14}$/.test(fileName)) return undefined;
  const date = new Date(
    Number(fileName.slice(0, 4)),
    Number(fileName.slice(4, 6)) - 1,
    Number(fileName.slice(6, 8)),
    Number(fileName.slice(8, 10)),
    Number(fileName.slice(10, 12)),
    Number(fileName.slice(12, 14))
  );
  return Math.floor(date.getTime() / 1000);
}

function resultObject(detail: any) {
  const result = detail?.result;
  if (!result) return {};
  if (typeof result === "object") return result;
  try {
    return JSON.parse(result);
  } catch (_) {
    return {};
  }
}

function getSegments(detail: any) {
  const result = resultObject(detail);
  return extractTranscriptSegments(result, detail?.segments);
}

function getSummary(detail: any) {
  const result = resultObject(detail);
  return String(
    result.summary_md ||
      result.summaryMarkdown ||
      result.markdown ||
      detail?.summary_md ||
      ""
  );
}

function getMindmap(detail: any) {
  const result = resultObject(detail);
  const sourceMarkdown = String(
    result.mindmap_md || result.mindmapMarkdown || getSummary(detail)
  );
  return {
    markdown: addMindmapTitle(sourceMarkdown, result.title),
    hasMarkdown: Boolean(sourceMarkdown.trim()),
    url: String(result.mindmap_url || detail?.mindmap_url || ""),
  };
}

function statusLabel(status: string) {
  return (
    {
      pending: "排队中",
      processing: "AI 正在整理",
      done: "已整理",
      failed: "整理失败",
    }[status] || "正在准备"
  );
}

function InlineMarkdown({
  text,
  style,
  prefix = "",
}: {
  text: string;
  style: any;
  prefix?: string;
}) {
  const parts = String(text || "").split(/(\*\*[^*]+\*\*)/g);
  return (
    <Text style={style}>
      {prefix}
      {parts.map((part, index) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <Text key={index} style={styles.mdStrong}>
            {part.slice(2, -2)}
          </Text>
        ) : (
          part
        )
      )}
    </Text>
  );
}

function recordingTitle(fileName: string) {
  if (!/^\d{14}$/.test(fileName)) return fileName;
  return `${fileName.slice(0, 4)}-${fileName.slice(4, 6)}-${fileName.slice(
    6,
    8
  )} ${fileName.slice(8, 10)}:${fileName.slice(10, 12)}`;
}

function segmentSpeaker(segment: any, index: number) {
  const speaker = String(segment.speaker || segment.speaker_name || "").trim();
  if (!speaker || speaker.toLowerCase() === "unknown") return "未识别说话人";
  return speaker || `说话人 ${index + 1}`;
}

function segmentTime(segment: any) {
  const seconds = Math.max(
    0,
    Math.floor(
      Number(segment.start_ms ?? segment.start_time ?? 0) /
        (segment.start_ms !== undefined ? 1000 : 1)
    )
  );
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(
    2,
    "0"
  )}`;
}

function recordingDuration(seconds: number) {
  const value = Math.max(0, Math.floor(Number(seconds || 0)));
  const minutes = Math.floor(value / 60);
  return `${String(minutes).padStart(2, "0")}m ${String(value % 60).padStart(
    2,
    "0"
  )}s`;
}

function recordingDate(fileName: string) {
  if (!/^\d{14}$/.test(fileName)) return fileName;
  return `${fileName.slice(4, 6)}-${fileName.slice(6, 8)} ${fileName.slice(
    8,
    10
  )}:${fileName.slice(10, 12)}`;
}

function MarkdownView({ markdown }: { markdown: string }) {
  if (!markdown.trim()) return <Text style={styles.emptyText}>还没有摘要</Text>;
  return (
    <View style={styles.markdown}>
      {markdown.split(/\r?\n/).map((line, index) => {
        const heading = line.match(/^(#{1,4})\s+(.*)$/);
        if (heading) {
          const level = heading[1].length;
          return (
            <InlineMarkdown
              key={index}
              text={heading[2]}
              style={[styles.mdHeading, level > 1 && styles.mdSubheading]}
            />
          );
        }
        const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
        if (bullet) {
          return (
            <InlineMarkdown
              key={index}
              text={bullet[1]}
              prefix="• "
              style={styles.mdParagraph}
            />
          );
        }
        if (!line.trim()) return <View key={index} style={styles.mdGap} />;
        return (
          <InlineMarkdown key={index} text={line} style={styles.mdParagraph} />
        );
      })}
    </View>
  );
}

function markmapHtml(markdown: string) {
  const encoded = JSON.stringify(markdown || "# 还没有导图内容");
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><style>html,body,#map{width:100%;height:100%;margin:0;background:#fff}svg{width:100%;height:100%}.markmap-link{stroke:#a4a9b3}.markmap-node circle{fill:#3478f6}</style></head><body><svg id="map"></svg><script src="https://cdn.jsdelivr.net/npm/d3@7.9.0"></script><script src="https://cdn.jsdelivr.net/npm/markmap-view@0.15.4"></script><script src="https://cdn.jsdelivr.net/npm/markmap-lib@0.15.4"></script><script>try{const t=new markmap.Transformer();const r=t.transform(${encoded}).root;const m=markmap.Markmap.create(document.querySelector('#map'),{autoFit:true,duration:250,maxWidth:260},r);setTimeout(()=>m.fit(),100)}catch(e){document.body.innerHTML='<div style="padding:24px;font:14px sans-serif;color:#68736e">导图加载失败</div>'}</script></body></html>`;
}

export default function AiWorkspace({
  visible,
  initialTab,
  file,
  localPath,
  deviceId,
  domain,
  token,
  lang,
  onClose,
  onNeedDownload,
  getCreditIdentity,
}: {
  visible: boolean;
  initialTab: AiTab;
  file: DeviceFile | null;
  localPath?: string;
  deviceId: string;
  domain: string;
  token: string;
  lang: string;
  onClose: () => void;
  onNeedDownload: (file: DeviceFile) => void;
  getCreditIdentity: () => Promise<{ pid: string; manufacture: string }>;
}) {
  const api = useMemo(
    () => createAudioAiApi({ domain, token, lang }),
    [domain, token, lang]
  );
  const pollTimer = useRef<any>(null);
  const submittingRef = useRef(false);
  const creditCheckRef = useRef(false);
  const [tab, setTab] = useState<AiTab>(initialTab);
  const [categories, setCategories] = useState<Category[]>([]);
  const [languages, setLanguages] = useState<Language[]>([]);
  const [templateId, setTemplateId] = useState("meeting_minutes");
  const [sourceLang, setSourceLang] = useState("auto");
  const [taskId, setTaskId] = useState("");
  const [detail, setDetail] = useState<any>(null);
  const [phase, setPhase] = useState<
    "loading" | "setup" | "uploading" | "result"
  >("loading");
  const [setupMode, setSetupMode] = useState<"create" | "summary">("create");
  const [setupSubmitting, setSetupSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState("");
  const taskKey = file ? `${deviceId}:${file.fileName}` : "";
  const progressRuns = useRef(new Map<string, { startedAt: number; value: number }>());
  const [estimatedProgress, setEstimatedProgress] = useState(1);
  const progressKey = `${taskKey}:${taskId}:${detail?.task_version || 1}`;
  const taskProcessing = ["pending", "processing"].includes(detail?.status);

  useEffect(() => {
    if (!visible || !taskId || !taskProcessing) return;
    let run = progressRuns.current.get(progressKey);
    if (!run) {
      run = { startedAt: Date.now(), value: 1 };
      progressRuns.current.set(progressKey, run);
    }
    const currentRun = run;
    const update = () => {
      const seconds = Math.max(0, (Date.now() - currentRun.startedAt) / 1000);
      const reported = Number(detail?.progress);
      // Estimated feedback only: task status, never this value, determines completion.
      const estimate = Math.floor(100 * (1 - Math.exp(-seconds / 65)));
      currentRun.value = Math.min(99, Math.max(
        currentRun.value,
        estimate,
        Number.isFinite(reported) ? reported : 0
      ));
      setEstimatedProgress(currentRun.value);
    };
    update();
    const timer = setInterval(update, 2000);
    return () => clearInterval(timer);
  }, [visible, taskId, progressKey, taskProcessing, detail?.progress]);

  function persistTask(info: any) {
    if (!taskKey || !info?.task_id) return;
    writeTask(taskKey, {
      taskId: info.task_id,
      taskVersion: Number(info.task_version || 1),
      status: info.status || "pending",
      templateId: info.template_id || templateId,
    });
  }

  function failedTaskFromError(nextError: any, fallbackTaskId = taskId) {
    const info = nextError?.payload?.info;
    if (!info || info.status !== "failed") return null;
    return {
      ...info,
      task_id: info.task_id || fallbackTaskId,
      task_version: Number(info.task_version || 1),
    };
  }

  async function refreshTask(id = taskId, silent = false) {
    if (!id) return;
    try {
      if (!silent) setPhase("loading");
      const response = await api.getTaskInfo(id);
      setDetail(response.info);
      persistTask(response.info);
      setPhase("result");
      setError("");
    } catch (nextError: any) {
      const failedInfo = failedTaskFromError(nextError, id);
      if (failedInfo) {
        setDetail(failedInfo);
        persistTask(failedInfo);
        setError("");
      } else {
        setError(audioAiError(nextError, "暂时无法刷新整理结果，请稍后再试"));
      }
      setPhase("result");
    }
  }

  useEffect(() => {
    if (!visible || !file) return;
    setTab(initialTab);
    setError("");
    setSetupSubmitting(false);
    setPhase("loading");
    setSetupMode("create");
    const cached = readTasks()[`${deviceId}:${file.fileName}`];
    const cachedTaskId = String(cached?.taskId || "");
    setTaskId(cachedTaskId);
    void Promise.all([
      api.getTemplates(),
      api.getLanguages(),
      api.getAudioList(1, 50).catch(() => ({ info: { list: [] } })),
    ])
      .then(([templateResponse, languageResponse, listResponse]) => {
        const nextCategories = templateResponse.info?.categories || [];
        const nextLanguages = languageResponse.info?.languages || [];
        const remoteTask = (listResponse.info?.list || []).find(
          (item: any) =>
            item.filename === file.fileName ||
            item.filename === `${file.fileName}.aac`
        );
        const restoredTaskId =
          cachedTaskId || String(remoteTask?.task_id || "");
        setCategories(nextCategories);
        setLanguages(nextLanguages);
        const firstTemplate = nextCategories[0]?.templates?.[0]?.template_id;
        setTemplateId(
          cached?.templateId ||
            remoteTask?.template_id ||
            firstTemplate ||
            "meeting_minutes"
        );
        setSourceLang("auto");
        setTaskId(restoredTaskId);
        if (restoredTaskId) {
          if (!cachedTaskId) persistTask(remoteTask);
          void refreshTask(restoredTaskId);
        } else setPhase("setup");
      })
      .catch((nextError) => {
        setError(audioAiError(nextError, "暂时无法打开整理服务，请稍后再试"));
        setPhase(cachedTaskId ? "result" : "setup");
      });
    return () => {
      if (pollTimer.current) clearTimeout(pollTimer.current);
    };
  }, [visible, file?.fileName, initialTab]);

  useEffect(() => {
    if (
      !visible ||
      !taskId ||
      !["pending", "processing"].includes(detail?.status)
    )
      return;
    pollTimer.current = setInterval(() => void refreshTask(taskId, true), 3000);
    return () => clearInterval(pollTimer.current);
  }, [visible, taskId, detail?.status]);

  useEffect(() => {
    if (!visible || Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        onClose();
        return true;
      }
    );
    return () => subscription.remove();
  }, [visible, onClose]);

  async function checkCredits(operation: "create" | "transcript" | "summary") {
    try {
      return await checkAudioAccess({ api, getIdentity: getCreditIdentity, operation });
    } catch (reason: any) {
      const message = String(reason?.message || "");
      setError(/额度|设备标识|订阅状态/.test(message) ? message :
        String(reason?.code) === "2001" ? "暂未查询到这台设备的权益，请稍后重试或联系售后" :
        audioAiError(reason, "暂时无法查询可用额度，请稍后重试"));
      return false;
    }
  }

  async function createTask(identity: { pid: string; manufacture: string }) {
    if (!file || submittingRef.current) return;
    if (!localPath) {
      onNeedDownload(file);
      setError("正在下载这段录音，完成后即可整理");
      return;
    }
    setPhase("uploading");
    submittingRef.current = true;
    setUploadProgress(0);
    setError("");
    try {
      const upload = api.createTask({
        filePath: localPath,
        fileName: file.fileName,
        templateId,
        sourceLang,
        fileSource: audioFileSource(file),
        pid: identity.pid,
        tpDeviceId: identity.manufacture,
        fileCreateTimestamp: parseTimestamp(file.fileName),
        onProgress: setUploadProgress,
      });
      const response = await upload.promise;
      const id = String(response.info?.task_id || "");
      if (!id) throw new Error("暂时无法开始整理，请稍后重试");
      setTaskId(id);
      setDetail(response.info);
      persistTask(response.info);
      setPhase("result");
    } catch (nextError: any) {
      const failedInfo = failedTaskFromError(nextError, taskId);
      if (failedInfo?.task_id) {
        setTaskId(String(failedInfo.task_id));
        setDetail(failedInfo);
        persistTask(failedInfo);
        setError("");
        setPhase("result");
      } else {
        setError(audioAiError(nextError, "录音未能上传成功，请稍后重试"));
        setPhase("setup");
      }
    } finally {
      submittingRef.current = false;
    }
  }

  async function submitSetup() {
    if (setupSubmitting || creditCheckRef.current) return;
    creditCheckRef.current = true;
    setSetupSubmitting(true);
    const feedbackStartedAt = Date.now();
    try {
      const identity = await checkCredits(setupMode === "create" ? "create" : "summary");
      if (!identity) return;
      if (setupMode === "create") {
        await createTask(identity);
        return;
      }
      if (!taskId || !detail?.task_version) return;
      setError("");
      const response = await api.resummarize({
        taskId,
        taskVersion: detail.task_version,
        templateId,
      });
      const info = response.info || {
        ...detail,
        status: "pending",
        operation: "summarize",
        task_version: detail.task_version + 1,
      };
      const feedbackRemaining = 400 - (Date.now() - feedbackStartedAt);
      if (feedbackRemaining > 0)
        await new Promise((resolve) => setTimeout(resolve, feedbackRemaining));
      setDetail(info);
      persistTask({ ...info, task_id: taskId, template_id: templateId });
      setPhase("result");
    } catch (nextError: any) {
      const feedbackRemaining = 400 - (Date.now() - feedbackStartedAt);
      if (feedbackRemaining > 0)
        await new Promise((resolve) => setTimeout(resolve, feedbackRemaining));
      const failedInfo = failedTaskFromError(nextError);
      if (failedInfo) {
        setDetail(failedInfo);
        persistTask(failedInfo);
        setError("");
      } else {
        setError(audioAiError(nextError, "摘要未能更新，请稍后重试"));
      }
      setPhase("result");
    } finally {
      creditCheckRef.current = false;
      setSetupSubmitting(false);
    }
  }

  async function restart(kind: "transcript" | "summary") {
    if (!taskId || !detail?.task_version || creditCheckRef.current) return;
    creditCheckRef.current = true;
    setPhase("loading");
    setError("");
    try {
      if (!await checkCredits(kind)) { setPhase("result"); return; }
      const response =
        kind === "transcript"
          ? await api.retranscribe({
              taskId,
              taskVersion: detail.task_version,
              sourceLang,
            })
          : await api.resummarize({
              taskId,
              taskVersion: detail.task_version,
              templateId,
            });
      const info = response.info || {
        ...detail,
        status: "pending",
        task_version: detail.task_version + 1,
      };
      setDetail(info);
      persistTask({ ...info, task_id: taskId });
      setPhase("result");
    } catch (nextError: any) {
      const failedInfo = failedTaskFromError(nextError);
      if (failedInfo) {
        setDetail(failedInfo);
        persistTask(failedInfo);
        setError("");
      } else {
        setError(audioAiError(nextError, "暂时无法重新整理，请稍后再试"));
      }
      setPhase("result");
    } finally {
      creditCheckRef.current = false;
    }
  }

  if (!visible || !file) return null;
  const segments = getSegments(detail);
  const summary = getSummary(detail);
  const mindmap = getMindmap(detail);
  const processing = ["pending", "processing"].includes(detail?.status);
  const contentTitle = String(resultObject(detail).title || "").trim();
  const failed = detail?.status === "failed";
  const hasTranscript = segments.length > 0;
  const hasSummary = Boolean(summary.trim());
  const hasMindmap = Boolean(mindmap.hasMarkdown || mindmap.url);
  const selectedHasContent =
    tab === "transcript"
      ? hasTranscript
      : tab === "summary"
      ? hasSummary
      : hasMindmap;
  const failureMessage = error || audioAiError(detail);

  function openSummarySetup() {
    setSetupMode("summary");
    setPhase("setup");
  }

  function retryCurrentTab() {
    void restart(tab === "transcript" ? "transcript" : "summary");
  }

  function renderResultState(mode: "processing" | "failed" | "empty") {
    const labels = {
      transcript: {
        processing: "正在整理文字",
        failed: "转写未完成",
        empty: "暂无转写内容",
        hint: "完成转写后，可继续生成总结和思维导图。",
        action: "重新转写",
      },
      summary: {
        processing: "正在生成总结",
        failed: "总结未生成",
        empty: "暂无 AI 总结",
        hint: "选择合适的摘要样式，生成更易阅读的重点内容。",
        action: "重新生成总结",
      },
      mindmap: {
        processing: "正在生成思维导图",
        failed: "思维导图未生成",
        empty: "暂无思维导图",
        hint: "思维导图会根据转写和总结整理内容结构。",
        action: "重新生成导图",
      },
    }[tab];
    const icon =
      mode === "failed"
        ? "alert-circle"
        : mode === "processing"
        ? "loader"
        : tab === "mindmap"
        ? "share-2"
        : tab === "summary"
        ? "align-left"
        : "file-text";
    return (
      <View style={styles.resultState}>
        <View
          style={[
            styles.resultStateIcon,
            mode === "failed" && styles.resultStateIconFailed,
          ]}
        >
          {mode === "processing" ? (
            <ActivityIndicator color="#3478F6" />
          ) : (
            <Feather
              name={icon}
              size={24}
              color={mode === "failed" ? "#A13D3D" : "#68746E"}
            />
          )}
        </View>
        <Text style={styles.resultStateTitle}>{labels[mode]}</Text>
        <Text style={styles.resultStateText}>
          {mode === "failed"
            ? failureMessage
            : mode === "processing"
            ? `预计进度 ${estimatedProgress}% · 可以离开页面，完成后会保留结果`
            : labels.hint}
        </Text>
        {mode === "processing" ? (
          <View style={styles.resultProgressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${estimatedProgress}%`,
                },
              ]}
            />
          </View>
        ) : (
          <View style={styles.resultStateActions}>
            <TouchableOpacity
              style={styles.resultPrimaryAction}
              onPress={retryCurrentTab}
            >
              <Feather name="rotate-ccw" size={16} color="#FFFFFF" />
              <Text style={styles.resultPrimaryActionText}>
                {labels.action}
              </Text>
            </TouchableOpacity>
            {tab !== "transcript" ? (
              <TouchableOpacity
                style={styles.resultSecondaryAction}
                onPress={openSummarySetup}
              >
                <Text style={styles.resultSecondaryActionText}>
                  更换摘要样式
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#F7F8F7" />
      <View style={styles.header}>
        <TouchableOpacity
          accessibilityLabel="关闭"
          style={styles.iconButton}
          onPress={onClose}
        >
          <Feather name="chevron-left" size={25} color="#1E2823" />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={styles.title}>
            {contentTitle || recordingTitle(file.fileName)}
          </Text>
          <Text style={styles.subtitle}>
            {detail ? statusLabel(detail.status) : "AI 整理"}
          </Text>
        </View>
        <TouchableOpacity
          accessibilityLabel="刷新"
          style={styles.iconButton}
          onPress={() => void refreshTask()}
        >
          <Feather name="refresh-cw" size={19} color="#52605A" />
        </TouchableOpacity>
      </View>

      {phase === "loading" ? (
        <View style={styles.center}>
          <ActivityIndicator color="#3478F6" />
          <Text style={styles.centerText}>正在打开这段录音</Text>
        </View>
      ) : null}

      {phase === "setup" ? (
        <View style={styles.setupPage}>
          <ScrollView
            style={styles.setupScroll}
            contentContainerStyle={styles.setup}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.setupTitle}>
              {setupMode === "create" ? "整理这段录音" : "更换摘要样式"}
            </Text>
            <Text style={styles.setupHint}>
              {setupMode === "create"
                ? "选择录音语言和摘要样式，之后可随时查看文字、摘要和导图。"
                : "文字内容保持不变，只更新摘要和导图。"}
            </Text>
            {setupMode === "create" ? (
              <>
                <Text style={styles.groupTitle}>录音语言</Text>
                <View style={styles.chips}>
                  {languages.map((item) => (
                    <TouchableOpacity
                      key={item.code}
                      style={[
                        styles.chip,
                        sourceLang === item.code && styles.chipActive,
                      ]}
                      onPress={() => setSourceLang(item.code)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          sourceLang === item.code && styles.chipTextActive,
                        ]}
                      >
                        {item.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            ) : null}
            <Text style={styles.groupTitle}>摘要样式</Text>
            {categories.map((category) => (
              <View key={category.category_id} style={styles.category}>
                <Text style={styles.categoryTitle}>{category.name}</Text>
                {category.templates.map((template) => (
                  <TouchableOpacity
                    key={template.template_id}
                    disabled={setupSubmitting}
                    style={[
                      styles.templateRow,
                      templateId === template.template_id &&
                        styles.templateRowActive,
                    ]}
                    onPress={() => setTemplateId(template.template_id)}
                  >
                    <View style={styles.templateIcon}>
                      <Feather name="file-text" size={18} color="#536A60" />
                    </View>
                    <View style={styles.templateText}>
                      <Text style={styles.templateName}>{template.name}</Text>
                      <Text numberOfLines={1} style={styles.templateLabels}>
                        {template.labels?.join(" · ") || template.description}
                      </Text>
                    </View>
                    {templateId === template.template_id ? (
                      <Feather
                        name="check"
                        size={18}
                        color="#3478F6"
                        style={styles.templateCheck}
                      />
                    ) : null}
                  </TouchableOpacity>
                ))}
              </View>
            ))}
          </ScrollView>
          <View style={styles.setupFooter}>
            <TouchableOpacity
              accessibilityState={{
                busy: setupSubmitting,
                disabled: setupSubmitting,
              }}
              disabled={setupSubmitting}
              style={[
                styles.primaryButton,
                setupSubmitting && styles.primaryButtonDisabled,
              ]}
              onPress={() => void submitSetup()}
            >
              {setupSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Feather name="check" size={18} color="#FFFFFF" />
              )}
              <Text style={styles.primaryButtonText}>
                {setupSubmitting
                  ? setupMode === "create"
                    ? "正在提交"
                    : "正在更新"
                  : setupMode === "create"
                  ? "开始整理"
                  : "更新摘要"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {phase === "uploading" ? (
        <View style={styles.center}>
          <View style={styles.uploadProgress}>
            <View style={styles.uploadProgressHeader}>
              <Text style={styles.uploadProgressTitle}>正在上传录音</Text>
              <Text style={styles.progressValue}>{uploadProgress}%</Text>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[styles.progressFill, { width: `${uploadProgress}%` }]}
              />
            </View>
          </View>
          <Text style={styles.centerText}>上传完成后会自动开始 AI 整理</Text>
        </View>
      ) : null}

      {phase === "result" ? (
        <>
          <View style={styles.tabs}>
            {(
              [
                ["transcript", "转写", "file-text"],
                ["summary", "AI 总结", "align-left"],
                ["mindmap", "思维导图", "share-2"],
              ] as const
            ).map(([key, label, icon]) => (
              <TouchableOpacity
                key={key}
                style={[styles.tab, tab === key && styles.tabActive]}
                onPress={() => setTab(key)}
              >
                <Feather
                  name={icon}
                  size={15}
                  color={tab === key ? "#2467E8" : "#87918C"}
                />
                <Text
                  style={[styles.tabText, tab === key && styles.tabTextActive]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <Feather name="clock" size={15} color="#9398A1" />
              <Text style={styles.metaText}>
                {recordingDuration(file.duration)}
              </Text>
            </View>
            <View style={styles.metaItem}>
              <Feather name="calendar" size={15} color="#9398A1" />
              <Text style={styles.metaText}>
                {recordingDate(file.fileName)}
              </Text>
            </View>
            <View style={styles.metaItem}>
              <Feather name="mic" size={15} color="#9398A1" />
              <Text style={styles.metaText}>
                {file.fileType === 0 ? "通话" : "录音笔"}
              </Text>
            </View>
          </View>
          {processing && selectedHasContent ? (
            <View style={styles.resultNotice}>
              <ActivityIndicator size="small" color="#3478F6" />
              <View style={styles.resultNoticeText}>
                <Text style={styles.resultNoticeTitle}>
                  {statusLabel(detail.status)}
                </Text>
                <Text style={styles.resultNoticeHint}>
                  预计进度 {estimatedProgress}% · 当前显示上一次完整结果
                </Text>
              </View>
            </View>
          ) : null}
          {failed && selectedHasContent ? (
            <View style={[styles.resultNotice, styles.resultNoticeFailed]}>
              <Feather name="alert-circle" size={20} color="#A13D3D" />
              <View style={styles.resultNoticeText}>
                <Text
                  style={[
                    styles.resultNoticeTitle,
                    styles.resultNoticeTitleFailed,
                  ]}
                >
                  本次更新失败，已保留上一次结果
                </Text>
                <Text numberOfLines={2} style={styles.resultNoticeHint}>
                  {failureMessage}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.resultNoticeAction}
                onPress={retryCurrentTab}
              >
                <Text style={styles.resultNoticeActionText}>重试</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {processing && !selectedHasContent
            ? renderResultState("processing")
            : null}
          {failed && !selectedHasContent ? renderResultState("failed") : null}
          {!processing && !failed && !selectedHasContent
            ? renderResultState("empty")
            : null}
          {tab === "transcript" && hasTranscript ? (
            <ScrollView contentContainerStyle={styles.resultContent}>
              {segments.map((segment: any, index: number) => (
                <View
                  key={`${segment.start_ms || segment.start_time || index}`}
                  style={styles.segment}
                >
                  <View style={styles.segmentMeta}>
                    <Text style={styles.speaker}>
                      {segmentSpeaker(segment, index)}
                    </Text>
                    <Text style={styles.time}>{segmentTime(segment)}</Text>
                  </View>
                  <Text style={styles.segmentText}>
                    {segment.text || segment.content || ""}
                  </Text>
                </View>
              ))}
              {!processing ? (
                <TouchableOpacity
                  style={styles.textAction}
                  onPress={() => void restart("transcript")}
                >
                  <Feather name="rotate-ccw" size={16} color="#3478F6" />
                  <Text style={styles.textActionLabel}>重新转写</Text>
                </TouchableOpacity>
              ) : null}
            </ScrollView>
          ) : null}
          {tab === "summary" && hasSummary ? (
            <ScrollView contentContainerStyle={styles.resultContent}>
              <MarkdownView markdown={summary} />
              {!processing ? (
                <TouchableOpacity
                  style={styles.textAction}
                  onPress={openSummarySetup}
                >
                  <Feather name="repeat" size={16} color="#3478F6" />
                  <Text style={styles.textActionLabel}>更换摘要样式</Text>
                </TouchableOpacity>
              ) : null}
            </ScrollView>
          ) : null}
          {tab === "mindmap" && hasMindmap ? (
            <View style={styles.webContainer}>
              {!mindmap.hasMarkdown && mindmap.url ? (
                <WebView
                  source={{ uri: mindmap.url }}
                  originWhitelist={["*"]}
                />
              ) : (
                <WebView
                  source={{ html: markmapHtml(mindmap.markdown) }}
                  originWhitelist={["*"]}
                  javaScriptEnabled
                  domStorageEnabled
                />
              )}
            </View>
          ) : null}
        </>
      ) : null}
      <FloatingNotice
        message={error}
        tone="error"
        onDismiss={() => setError("")}
        bottom={phase === "setup" ? 86 : 16}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F5F6FA",
  },
  header: {
    height: 58,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E2E5E3",
  },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, minWidth: 0, alignItems: "center" },
  title: {
    color: "#202B26",
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: 0,
  },
  subtitle: { marginTop: 2, color: "#7A8580", fontSize: 11, letterSpacing: 0 },
  center: {
    flex: 1,
    paddingHorizontal: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  centerTitle: {
    marginTop: 15,
    color: "#26322D",
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: 0,
  },
  centerText: {
    marginTop: 8,
    color: "#7A8580",
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    letterSpacing: 0,
  },
  setupPage: { flex: 1 },
  setupScroll: { flex: 1 },
  setup: { paddingHorizontal: 22, paddingTop: 24, paddingBottom: 24 },
  setupFooter: {
    height: 70,
    minHeight: 70,
    flexShrink: 0,
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: "#F5F6FA",
  },
  setupTitle: {
    color: "#202B26",
    fontSize: 20,
    fontWeight: "700",
    letterSpacing: 0,
  },
  setupHint: {
    marginTop: 8,
    color: "#77817C",
    fontSize: 13,
    lineHeight: 20,
    letterSpacing: 0,
  },
  groupTitle: {
    marginTop: 24,
    marginBottom: 10,
    color: "#6E7873",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0,
  },
  chips: { flexDirection: "row", flexWrap: "wrap" },
  chip: {
    height: 34,
    marginRight: 8,
    marginBottom: 8,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 0,
    borderRadius: 17,
    backgroundColor: "#F0F2F0",
  },
  chipActive: { backgroundColor: "#E1EAFF" },
  chipText: { color: "#69746F", fontSize: 12, letterSpacing: 0 },
  chipTextActive: { color: "#2467E8", fontWeight: "700" },
  category: {
    marginBottom: 12,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  categoryTitle: {
    width: "100%",
    marginBottom: 6,
    color: "#89928E",
    fontSize: 11,
    letterSpacing: 0,
  },
  templateRow: {
    width: "48.5%",
    minHeight: 94,
    marginBottom: 9,
    padding: 11,
    alignItems: "flex-start",
    backgroundColor: "#FFFFFF",
    borderRadius: 6,
  },
  templateRowActive: {
    borderWidth: 2,
    borderColor: "#3478F6",
    padding: 9,
  },
  templateIcon: {
    width: 30,
    height: 30,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E9EFEB",
  },
  templateText: { minWidth: 0, marginTop: 8 },
  templateCheck: { position: "absolute", top: 10, right: 10 },
  templateName: {
    color: "#29352F",
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0,
  },
  templateLabels: {
    marginTop: 4,
    color: "#8A948F",
    fontSize: 10,
    letterSpacing: 0,
  },
  primaryButton: {
    height: 48,
    minHeight: 48,
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 5,
    backgroundColor: "#3478F6",
  },
  primaryButtonDisabled: { opacity: 0.72 },
  primaryButtonText: {
    marginLeft: 8,
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0,
  },
  uploadProgress: {
    width: "100%",
    maxWidth: 360,
  },
  uploadProgressHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  uploadProgressTitle: {
    color: "#26322D",
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 0,
  },
  progressValue: {
    color: "#2467E8",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0,
  },
  progressTrack: {
    height: 4,
    marginTop: 12,
    overflow: "hidden",
    backgroundColor: "#E3E7E4",
    borderRadius: 2,
  },
  progressFill: { height: 4, backgroundColor: "#3478F6" },
  tabs: {
    height: 50,
    paddingHorizontal: 12,
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#DCE1DE",
    backgroundColor: "#FFFFFF",
  },
  metaRow: {
    minHeight: 46,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#E5E7EC",
  },
  metaItem: { flexDirection: "row", alignItems: "center", marginRight: 18 },
  metaText: {
    marginLeft: 5,
    color: "#8A8F98",
    fontSize: 11,
    letterSpacing: 0,
  },
  tab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabActive: { borderBottomColor: "#3478F6" },
  tabText: { marginLeft: 6, color: "#7B8580", fontSize: 13, letterSpacing: 0 },
  tabTextActive: { color: "#3478F6", fontWeight: "700" },
  resultNotice: {
    minHeight: 58,
    paddingHorizontal: 18,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#DDE3E0",
    backgroundColor: "#F3F7FF",
  },
  resultNoticeFailed: {
    borderBottomColor: "#E5C3C3",
    backgroundColor: "#FFF5F5",
  },
  resultNoticeText: { flex: 1, minWidth: 0, marginLeft: 10 },
  resultNoticeTitle: {
    color: "#334D74",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0,
  },
  resultNoticeTitleFailed: { color: "#8F3535" },
  resultNoticeHint: {
    marginTop: 3,
    color: "#7B8680",
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 0,
  },
  resultNoticeAction: {
    height: 34,
    marginLeft: 10,
    paddingHorizontal: 13,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#D7A9A9",
    borderRadius: 5,
    backgroundColor: "#FFFFFF",
  },
  resultNoticeActionText: {
    color: "#933C3C",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0,
  },
  resultState: {
    flex: 1,
    paddingHorizontal: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  resultStateIcon: {
    width: 54,
    height: 54,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 27,
    backgroundColor: "#EEF1EF",
  },
  resultStateIconFailed: { backgroundColor: "#FFF0F0" },
  resultStateTitle: {
    marginTop: 16,
    color: "#27322D",
    fontSize: 17,
    fontWeight: "700",
    letterSpacing: 0,
  },
  resultStateText: {
    maxWidth: 320,
    marginTop: 8,
    color: "#7B8580",
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    letterSpacing: 0,
  },
  resultProgressTrack: {
    width: 190,
    height: 4,
    marginTop: 20,
    overflow: "hidden",
    borderRadius: 2,
    backgroundColor: "#E3E7E4",
  },
  resultStateActions: { marginTop: 20, alignItems: "center" },
  resultPrimaryAction: {
    minWidth: 156,
    height: 44,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    backgroundColor: "#3478F6",
  },
  resultPrimaryActionText: {
    marginLeft: 7,
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0,
  },
  resultSecondaryAction: {
    height: 40,
    marginTop: 7,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  resultSecondaryActionText: {
    color: "#63706A",
    fontSize: 12,
    fontWeight: "600",
    letterSpacing: 0,
  },
  resultContent: {
    paddingHorizontal: 22,
    paddingTop: 16,
    paddingBottom: 40,
    backgroundColor: "#FFFFFF",
  },
  segment: {
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#DDE2DF",
  },
  segmentMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  speaker: {
    color: "#3478F6",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0,
  },
  time: {
    color: "#8C9691",
    fontSize: 11,
    fontVariant: ["tabular-nums"],
    letterSpacing: 0,
  },
  segmentText: {
    marginTop: 7,
    color: "#303B36",
    fontSize: 15,
    lineHeight: 24,
    letterSpacing: 0,
  },
  emptyText: {
    paddingVertical: 48,
    color: "#8A948F",
    fontSize: 13,
    textAlign: "center",
    letterSpacing: 0,
  },
  markdown: { paddingBottom: 8 },
  mdHeading: {
    marginTop: 10,
    marginBottom: 7,
    color: "#202B26",
    fontSize: 20,
    fontWeight: "700",
    lineHeight: 28,
    letterSpacing: 0,
  },
  mdSubheading: { fontSize: 16, lineHeight: 23 },
  mdStrong: { color: "#20252D", fontWeight: "700" },
  mdParagraph: {
    marginBottom: 7,
    color: "#36413C",
    fontSize: 14,
    lineHeight: 22,
    letterSpacing: 0,
  },
  mdGap: { height: 8 },
  webContainer: { flex: 1, overflow: "hidden", backgroundColor: "#FFFFFF" },
  textAction: {
    height: 44,
    marginTop: 20,
    flexDirection: "row",
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  textActionLabel: {
    marginLeft: 7,
    color: "#3478F6",
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 0,
  },
});
