import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Feather from "react-native-vector-icons/Feather";

export type TransferConfirmation = {
  title: string;
  message: string;
  cancelLabel: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
};

export default function TransferConfirm({ request, onClose, progress }: {
  request: TransferConfirmation;
  onClose: () => void;
  progress?: string;
}) {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const timer = setTimeout(() => setSlow(true), 10000);
    return () => clearTimeout(timer);
  }, [busy]);
  async function confirm() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await request.onConfirm();
      onClose();
    } catch (next: any) {
      setError(next?.message || "操作未完成，请重试");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal transparent animationType="fade" statusBarTranslucent onRequestClose={() => { if (!running.current) onClose(); }}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <View style={styles.icon}><Feather name="repeat" size={22} color="#3478F6" /></View>
          <Text style={styles.title}>{request.title}</Text>
          <Text style={styles.message}>{request.message}</Text>
          {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
          <View style={styles.actions}>
            <TouchableOpacity disabled={busy} onPress={onClose} style={[styles.button, styles.cancel, busy && styles.disabled]}>
              <Text style={styles.cancelText}>{error ? "关闭" : request.cancelLabel}</Text>
            </TouchableOpacity>
            <TouchableOpacity disabled={busy} onPress={() => void confirm()} style={[styles.button, styles.confirm]} accessibilityState={{ busy, disabled: busy }}>
              {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.confirmText}>{error ? "重试" : request.confirmLabel}</Text>}
            </TouchableOpacity>
          </View>
          {busy ? <Text accessibilityLiveRegion="polite" style={styles.pending}>{progress || "正在准备…"}{slow ? "\n设备响应较慢，请保持连接" : ""}</Text> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "rgba(20,30,25,0.38)", padding: 28 },
  card: { width: "100%", maxWidth: 360, padding: 22, borderRadius: 16, backgroundColor: "#FFFFFF" },
  icon: { width: 42, height: 42, borderRadius: 12, backgroundColor: "#EDF3FF", justifyContent: "center", alignItems: "center", marginBottom: 16 },
  title: { fontSize: 18, fontWeight: "600", color: "#27322D" },
  message: { marginTop: 10, fontSize: 14, lineHeight: 22, color: "#738078" },
  error: { marginTop: 12, fontSize: 12, lineHeight: 18, color: "#A13D3D" },
  actions: { flexDirection: "row", marginTop: 22, gap: 10 },
  button: { flex: 1, minHeight: 46, paddingHorizontal: 8, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  cancel: { backgroundColor: "#F1F4F2" },
  confirm: { backgroundColor: "#3478F6" },
  cancelText: { color: "#52605A", fontSize: 13, fontWeight: "500" },
  confirmText: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  disabled: { opacity: 0.5 },
  pending: { marginTop: 12, textAlign: "center", fontSize: 12, color: "#738078" },
});
