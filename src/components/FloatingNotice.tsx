import React, { useEffect, useRef } from "react";
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Feather from "react-native-vector-icons/Feather";
import { userNotice } from "../utils/userNotice";

export default function FloatingNotice({
  message,
  onDismiss,
  bottom = 16,
  tone,
}: {
  message: string;
  onDismiss: () => void;
  bottom?: number;
  tone?: "success" | "error" | "info";
}) {
  const appearance = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!message) {
      appearance.setValue(0);
      return;
    }
    let cancelled = false;
    let animation: Animated.CompositeAnimation | undefined;
    appearance.setValue(0);
    // Respect Reduce Motion; a native-driver animation never blocks list layout.
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduceMotion) => {
        if (cancelled) return;
        if (reduceMotion) {
          appearance.setValue(1);
          return;
        }
        animation = Animated.timing(appearance, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        });
        animation.start();
      })
      .catch(() => {
        if (!cancelled) appearance.setValue(1);
      });
    return () => {
      cancelled = true;
      animation?.stop();
    };
  }, [message, appearance]);

  if (!message) return null;
  const text = userNotice(message);
  const kind =
    tone ||
    (/失败|超时|未成功|未准备好|无法|中断|异常|不足|过低|失效|未开启/.test(text)
      ? "error"
      : /已连接|已关闭|已取消|已移入|已恢复|已永久删除|已加入|已更新|已整理|已将/.test(
          text
        )
      ? "success"
      : "info");
  const foreground = kind === "error" ? "#873F3B" : "#24549B";
  return (
    <View pointerEvents="box-none" style={[styles.overlay, { bottom }]}>
      <Animated.View
        accessibilityLiveRegion={kind === "error" ? "assertive" : "polite"}
        style={[
          styles.notice,
          kind === "error" ? styles.errorNotice : styles.blueNotice,
          {
            opacity: appearance,
            transform: [
              {
                translateY: appearance.interpolate({
                  inputRange: [0, 1],
                  outputRange: [10, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.icon}>
          <Feather
            name={
              kind === "error"
                ? "alert-circle"
                : kind === "success"
                ? "check"
                : "info"
            }
            size={17}
            color={foreground}
          />
        </View>
        <Text style={[styles.text, { color: foreground }]}>{text}</Text>
        <TouchableOpacity
          accessibilityLabel="关闭提示"
          onPress={onDismiss}
          style={styles.close}
        >
          <Feather name="x" size={18} color={foreground} />
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 100,
    alignItems: "center",
  },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    maxWidth: 360,
    minHeight: 44,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 6,
    shadowColor: "#1D3154",
    shadowOpacity: 0.16,
    shadowOffset: { width: 0, height: 3 },
    shadowRadius: 8,
  },
  blueNotice: { backgroundColor: "#DCE9FF", borderColor: "#AEC8F0" },
  errorNotice: { backgroundColor: "#FBE1DD", borderColor: "#E6B6AF" },
  icon: {
    width: 20,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 8,
    flexShrink: 0,
  },
  text: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 20,
  },
  close: {
    width: 36,
    height: 36,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
  },
});
