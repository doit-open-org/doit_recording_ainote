// Permission dialogs may temporarily deactivate the app. Obtain permission before
// opening the WebSocket so those lifecycle events cannot cancel a live session.
function createInterpretationStartGate({
  session,
  ensurePermission,
  getAppState,
  onPreparing,
  onError,
  onCancelled,
  cancelPermission = () => {},
}) {
  let version = 0;
  let preparing = false;
  let pending = null;
  let disposed = false;

  function continueStart() {
    if (disposed || !pending || getAppState() !== "active") return;
    const options = pending;
    pending = null;
    preparing = false;
    try {
      session.start(options);
    } catch (error) {
      onError(error);
    }
  }

  async function start(options) {
    if (disposed || preparing) return;
    const current = ++version;
    preparing = true;
    onPreparing();
    try {
      await ensurePermission();
      if (disposed || current !== version) return;
      pending = options;
      continueStart();
    } catch (error) {
      if (disposed || current !== version) return;
      preparing = false;
      pending = null;
      onError(error);
    }
  }

  function stop() {
    version++;
    cancelPermission();
    pending = null;
    const wasPreparing = preparing;
    preparing = false;
    session.finish();
    if (wasPreparing) onCancelled();
  }

  function handleAppState(next) {
    if (disposed) return;
    if (next === "active") continueStart();
    // iOS permission dialogs use inactive; Android permission preflight has no
    // session yet. Preserve the user's start intent until the app is active.
    else if (next === "background" && !preparing) session.finish();
  }

  function dispose() {
    disposed = true;
    version++;
    cancelPermission();
    pending = null;
    preparing = false;
  }

  return { start, stop, handleAppState, dispose };
}

module.exports = { createInterpretationStartGate };
