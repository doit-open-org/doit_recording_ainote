// Presentation only: retain the original error/payload for diagnostics.
function audioAiError(error, fallback = "暂时无法整理录音，请稍后重试") {
  const payload = error?.payload || {};
  const info = payload.info || {};
  const values = [
    error?.code,
    payload.ret,
    info.reason,
    info.fail_reason,
    error?.fail_reason,
    error?.message,
    error?.fail_message,
    info.fail_message,
    info.message,
    payload.desc,
    typeof error === "string" ? error : "",
  ].filter((value) => typeof value === "string" || typeof value === "number");
  const text = values.join(" ");
  const status = Number(
    error?.status ||
      error?.statusCode ||
      error?.result?.statusCode ||
      text.match(/(?:网络请求失败|文件上传失败|HTTP)[（( :]*(\d{3})/i)?.[1]
  );

  if (
    String(payload.ret || error?.code) === "9" ||
    status === 401 ||
    status === 403 ||
    /token.*(?:invalid|expired)|(?:invalid|expired).*token|登录.*(?:失效|过期)/i.test(
      text
    )
  )
    return "登录已失效，请重新登录后再试";
  if (
    /insufficient[_ -]*(?:balance|credit|quota)|(?:balance|credit|quota)[_ -]*insufficient|余额不足|积分不足|额度不足|时长不足|剩余时长不足/i.test(
      text
    )
  )
    return "可用额度不足，请补充额度后再试";
  if (
    /audio[_ -]*(?:corrupted|invalid|decode[_ -]*failed)|音频损坏|音频.*解码失败/i.test(
      text
    )
  )
    return "这段录音暂时无法识别，请重新下载后再试";
  if (
    /no[_ -]*speech|empty[_ -]*audio|audio[_ -]*empty|未检测到.*(?:语音|人声)|没有.*语音|音频为空/i.test(
      text
    )
  )
    return "未识别到清晰语音，请换一段有人声的录音再试";
  if (
    status === 413 ||
    /file[_ -]*too[_ -]*large|audio[_ -]*too[_ -]*large|文件过大|文件太大|超过.*上传.*限制/i.test(
      text
    )
  )
    return "录音文件过大，请换一段较短的录音再试";
  if (
    /unsupported[_ -]*(?:audio|format)|unsupported.*(?:codec|media)|格式不支持|不支持.*(?:格式|音频)/i.test(
      text
    )
  )
    return "暂不支持这段录音的格式，请换一段录音再试";
  if (
    status === 429 ||
    /rate[_ -]*limit|too many requests|请求过于频繁|操作频繁/i.test(text)
  )
    return "操作有些频繁，请稍等片刻再试";
  if (
    status === 409 ||
    /version[_ -]*(?:conflict|mismatch)|版本冲突|任务版本/i.test(text)
  )
    return "录音处理状态已更新，请刷新页面后再试";
  if (
    status === 404 ||
    /task[_ -]*(?:not[_ -]*found|missing)|任务不存在|资源不存在/i.test(text)
  )
    return "暂时找不到这段录音的整理结果，请刷新后再试";
  if (status === 408 || status === 504 || /timeout|timed out|超时/i.test(text))
    return "等待时间较长，请稍后刷新查看处理结果";
  if (
    status >= 500 ||
    /server error|internal server|service unavailable|bad gateway|服务器错误|服务异常/i.test(
      text
    )
  )
    return "整理服务暂时繁忙，请稍后重试";
  if (
    /network request failed|failed to fetch|failed to connect|ECONN|ENETUNREACH|EHOSTUNREACH|网络请求失败|网络连接失败|无法连接.*服务器/i.test(
      text
    )
  )
    return "网络连接不可用，请检查网络后重试";
  if (/ENOENT|no such file|文件不存在|录音文件尚未下载/i.test(text))
    return "请先将录音下载到手机，再开始整理";
  if (
    /宿主|未提供服务器域名|服务器返回了无效数据|unexpected token|json.*parse/i.test(
      text
    )
  )
    return "暂时无法打开整理服务，请稍后重新进入页面";
  return fallback;
}

module.exports = { audioAiError };
