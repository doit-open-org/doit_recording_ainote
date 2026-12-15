function userNotice(message) {
  const text = String(message || "操作失败，请重试");
  if (/ECONNREFUSED|connection refused/i.test(text))
    return "设备暂未准备好，请稍后重试 Wi-Fi 快传";
  if (
    /ENETUNREACH|EHOSTUNREACH|no route to host|network is unreachable/i.test(
      text
    )
  )
    return "暂时无法连接设备，请靠近录音笔后重试 Wi-Fi 快传";
  if (
    /failed to connect|connect timed out|connection timed out|ETIMEDOUT/i.test(
      text
    )
  )
    return "连接设备未成功，请确认录音笔已开机，稍后重试";
  if (
    /software caused connection abort|connection reset|broken pipe|socket closed/i.test(
      text
    )
  )
    return "设备连接已中断，请重新连接后再试";
  return text;
}

module.exports = { userNotice };
