import React, { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Feather from "react-native-vector-icons/Feather";

type Item = { fileName: string; size: number };
export default function DownloadQueueCard({ items, activeName, progress, status, detail, error, switching, paused, wifi,
  title, sizeLabel, onWifi, onResume, onCancel, onCancelAll }: {
  items: Item[]; activeName: string; progress: number; status: string; detail: string; error: string;
  switching: boolean; paused: boolean; wifi: boolean;
  title: (name: string) => string; sizeLabel: (bytes: number) => string;
  onWifi: () => void; onResume: () => void; onCancel: (name: string) => void; onCancelAll: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const current = items.find((item) => item.fileName === activeName) || items[0];
  const waiting = items.filter((item) => item !== current);
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.heading}>下载任务<Text style={styles.count}> · {items.length}</Text></Text>
        <View style={styles.badge}><Text style={styles.badgeText}>{status}</Text></View>
      </View>
      {current ? (
        <View style={styles.current}>
          <View style={styles.fileIcon}>
            {switching ? <ActivityIndicator color="#3478F6" size="small" /> : <Feather name={paused ? "pause" : "download"} size={20} color="#3478F6" />}
          </View>
          <View style={styles.fileBody}>
            <Text numberOfLines={1} style={styles.fileName}>{title(current.fileName)}</Text>
            <View style={styles.progressRow}>
              <View style={styles.track}><View style={[styles.fill, { width: `${Math.min(100, Math.max(0, progress))}%` }]} /></View>
              <Text style={styles.percent}>{Math.round(progress)}%</Text>
            </View>
            <Text style={styles.detail}>{switching ? "正在切换传输方式，队列已保留" : paused ? "任务已保留，等待继续下载" : detail}</Text>
          </View>
          <TouchableOpacity accessibilityLabel="取消当前文件下载" style={styles.cancelItem} onPress={() => onCancel(current.fileName)}>
            <Feather name="x" size={18} color="#87918C" />
          </TouchableOpacity>
        </View>
      ) : <Text style={styles.detail}>{switching ? "正在切换传输方式…" : "暂无待下载文件"}</Text>}
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
      {waiting.length ? (
        <>
          <TouchableOpacity style={styles.waitingHeader} onPress={() => setExpanded(!expanded)} accessibilityState={{ expanded }}>
            <Text style={styles.waitingText}>{waiting.length} 条录音等待下载</Text>
            <Feather name={expanded ? "chevron-up" : "chevron-down"} size={17} color="#87918C" />
          </TouchableOpacity>
          {expanded ? <ScrollView style={styles.list} nestedScrollEnabled>
            {waiting.map((item, index) => (
              <View key={item.fileName} style={styles.waitingItem}>
                <Text style={styles.order}>{index + 1}</Text>
                <View style={styles.fileBody}>
                  <Text numberOfLines={1} style={styles.waitingName}>{title(item.fileName)}</Text>
                  <Text style={styles.detail}>{sizeLabel(item.size)} · 等待下载</Text>
                </View>
                <TouchableOpacity accessibilityLabel="移出下载队列" style={styles.cancelItem} onPress={() => onCancel(item.fileName)}>
                  <Feather name="x" size={16} color="#87918C" />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView> : null}
        </>
      ) : null}
      <View style={styles.footer}>
        <View style={styles.primaryActions}>
          {!switching && !wifi ? <TouchableOpacity style={styles.button} onPress={onWifi}>
            <Feather name="wifi" size={14} color="#3478F6" /><Text style={styles.buttonText}>Wi-Fi 加速</Text>
          </TouchableOpacity> : null}
          {!switching && paused && items.length ? <TouchableOpacity style={[styles.button, styles.resume]} onPress={onResume}>
            <Text style={styles.resumeText}>继续下载</Text>
          </TouchableOpacity> : null}
        </View>
        {items.length ? <TouchableOpacity style={styles.cancelAll} onPress={onCancelAll}><Text style={styles.cancelText}>取消全部</Text></TouchableOpacity> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 16, padding: 14, backgroundColor: "#FFFFFF", borderRadius: 12, borderWidth: 1, borderColor: "#E2E8E4" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
  heading: { fontSize: 14, fontWeight: "600", color: "#27322D" },
  count: { fontWeight: "400", color: "#87918C" },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5, backgroundColor: "#F1F5F3" },
  badgeText: { fontSize: 11, color: "#63756B" },
  current: { flexDirection: "row", alignItems: "flex-start" },
  fileIcon: { width: 38, height: 42, backgroundColor: "#EDF3FF", borderRadius: 8, alignItems: "center", justifyContent: "center", marginRight: 10 },
  fileBody: { flex: 1, minWidth: 0 },
  fileName: { color: "#27322D", fontSize: 13, fontWeight: "500" },
  progressRow: { flexDirection: "row", alignItems: "center", marginTop: 9 },
  track: { height: 4, borderRadius: 2, backgroundColor: "#EDF1EE", flex: 1, overflow: "hidden" },
  fill: { height: 4, backgroundColor: "#3478F6" },
  percent: { minWidth: 36, marginLeft: 8, fontSize: 11, textAlign: "right", color: "#63756B", fontVariant: ["tabular-nums"] },
  detail: { marginTop: 5, color: "#87918C", fontSize: 11, lineHeight: 17 },
  cancelItem: { width: 36, minHeight: 40, alignItems: "center", justifyContent: "center" },
  error: { marginTop: 12, color: "#966A4B", fontSize: 12, lineHeight: 18 },
  waitingHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12, minHeight: 40, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#E8ECE9" },
  waitingText: { fontSize: 12, color: "#738078" },
  list: { maxHeight: 200 },
  waitingItem: { flexDirection: "row", alignItems: "center", paddingVertical: 8 },
  order: { width: 26, color: "#A0AAA4", fontSize: 12 },
  waitingName: { fontSize: 12, color: "#52605A" },
  footer: { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#E8ECE9", flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between" },
  primaryActions: { flexDirection: "row", flexWrap: "wrap" },
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 10, minHeight: 36, marginRight: 8, borderRadius: 6, backgroundColor: "#EDF3FF" },
  buttonText: { fontSize: 12, marginLeft: 5, color: "#3478F6" },
  resume: { backgroundColor: "#3478F6" },
  resumeText: { fontSize: 12, color: "#FFFFFF", fontWeight: "500" },
  cancelAll: { paddingVertical: 10, paddingHorizontal: 4 },
  cancelText: { fontSize: 12, color: "#8B9690" },
});
