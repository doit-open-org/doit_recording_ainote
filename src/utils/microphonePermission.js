// Reuse the host's existing type=92 PermissionX flow. PermissionsAndroid.request
// requires PermissionAwareActivity, which this embedded RN host does not expose.
function createMicrophonePermissionRequest({
  check,
  send,
  subscribe,
  timeoutMs = 60000,
}) {
  let ended = false;
  let polling = false;
  let requested = false;
  let timer, interval, subscription;
  let resolvePromise, rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  function complete(error) {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    clearInterval(interval);
    subscription?.remove();
    if (error) rejectPromise(error);
    else resolvePromise();
  }
  async function poll() {
    if (ended || polling) return;
    polling = true;
    try {
      const granted = await check();
      if (ended) return;
      if (granted) complete();
      else if (!requested) {
        requested = true;
        // The embedded host dispatches this command without resolving its
        // Promise. Permission completion comes from the event/check, not send.
        Promise.resolve(send()).catch(error => complete(error));
      }
    } catch (error) {
      complete(error);
    } finally {
      polling = false;
    }
  }
  subscription = subscribe((value) => {
    if (Number(value) === 0)
      complete(
        new Error(
          "需要允许使用麦克风才能开始同传；如已拒绝，请在系统设置中开启"
        )
      );
    else if (Number(value) === 1) void poll();
  });
  timer = setTimeout(
    () => complete(new Error("麦克风授权等待超时，请重试")),
    timeoutMs
  );
  interval = setInterval(poll, 300);
  void poll();
  return { promise, cancel: () => complete(new Error("已取消启动同传")) };
}

module.exports = { createMicrophonePermissionRequest };
