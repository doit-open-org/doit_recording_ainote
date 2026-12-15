function assertAudioCredits(info, operation) {
  const balances = info?.balances;
  if (!balances || typeof balances !== "object") throw new Error("暂时无法确认可用额度，请稍后重试");
  const keys = operation === "summary" ? ["ai_credit"] : ["recording", "ai_credit"];
  for (const key of keys) {
    const value = balances[key];
    const label = key === "recording" ? "录音转写额度" : "AI 总结额度";
    if (value === undefined || (Array.isArray(balances) && !balances.length))
      throw new Error(`暂无可用的${label}，请前往“我的”查看权益`);
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("暂时无法确认可用额度，请稍后重试");
    if (value <= 0) throw new Error(`${label}不足，请前往“我的”查看权益`);
  }
}
function hasActiveAudioSubscription(info, now = Date.now()) {
  const list = Array.isArray(info?.list) ? info.list : info?.list?.target != null ? [info.list] : null;
  if (!list) throw new Error("暂时无法确认订阅状态，请稍后重试");
  // Same millisecond expiry convention as the subscription screen.
  return list.some(item => item && item.target != null &&
    (item.group_id == null || Number(item.group_id) === 1) &&
    ![false, 0, "0", "false"].includes(item.is_active) &&
    Number(item.end_time ?? item.expire_time) > now);
}

async function checkAudioAccess({ api, getIdentity, operation }) {
  let subscriptionError;
  let subscribed = false;
  try {
    const response = await api.getUserSubscriptions();
    subscribed = hasActiveAudioSubscription(response.info);
  } catch (error) { subscriptionError = error; }
  if (subscribed) {
    // Only file creation needs device identity for its upload fields.
    return operation === "create" ? await getIdentity() : { pid: "", manufacture: "" };
  }
  const identity = await getIdentity();
  const response = await api.getDeviceEntitlements(identity);
  try { assertAudioCredits(response.info, operation); }
  catch (error) {
    if (subscriptionError) throw new Error("设备额度不足，且暂时无法确认订阅状态，请稍后重试");
    throw error;
  }
  return identity;
}

module.exports = { assertAudioCredits, hasActiveAudioSubscription, checkAudioAccess };
