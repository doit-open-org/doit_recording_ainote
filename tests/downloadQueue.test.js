const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Exercise the panel's actual queue without mounting React Native.
const app = fs.readFileSync(path.join(__dirname, "../App.tsx"), "utf8");
const source = (
  app.slice(app.indexOf("  function enqueueDownloads("), app.indexOf("  async function refreshDevice(")) +
  app.slice(app.indexOf("  function toggleWifiTransfer("), app.indexOf("  function downloadFile(")) +
  app.slice(app.indexOf("  function startRecording("), app.indexOf("  function pauseRecording(")) +
  app.slice(app.indexOf("  function openRecorder("), app.indexOf("  function reconnect(")) +
  app.slice(app.indexOf("  function requestPanelClose("), app.indexOf("  function toggleWifiTransfer(")) +
  app.slice(app.indexOf("  function downloadSelectedFiles("), app.indexOf("  function deleteSelectedFiles(")) +
  app.slice(app.indexOf("  function requestDownloads("), app.indexOf("  function cancelDownload(")) +
  app.slice(app.indexOf("  function cancelDownload("), app.indexOf("  function confirmDelete("))
).replace(/: DeviceFile\[\]/g, "")
  .replace(/let resolveDrain!: \(\) => void;/g, "let resolveDrain;")
  .replace(/new Promise<void>/g, "new Promise")
  .replace(/\{ progress \}: \{ progress: number \}/g, "{ progress }")
  .replace(/error: any/g, "error")
  .replace(/fileName: string/g, "fileName")
  .replace(/item: DeviceFile/g, "item");
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const file = (fileName) => ({ fileName, size: 3 });

function fixture() {
  const context = {};
  const ref = (name, current) => { context[name] = { current }; };
  ref("downloadQueueRef", []);
  ref("downloadRunningRef", false);
  ref("downloadDrainRef", Promise.resolve());
  ref("downloadedPathsRef", {});
  ref("activeDownloadRef", "");
  ref("downloadStatsRef", null);
  ref("downloadCompletedRef", 0);
  ref("downloadCleanupFailedRef", 0);
  ref("wifiCloseFailedRef", false);
  ref("operationStatusRef", { recordState: 1 });
  context.downloadProgressListener = () => () => {};
  context.setDownloadStats = () => {};
  context.setQueueError = () => {};
  context.setTransferStep = () => {};
  context.setAiWorkspace = () => {};
  context.leaveSelectionMode = () => {};
  ref("skippedAutoDownloadsRef", new Set());
  for (const name of ["transferSwitchRef", "downloadCancellingRef", "queuePausedRef", "autoDownloadPausedRef", "deleteAfterDownloadRef"]) ref(name, false);
  ref("mountedRef", true);
  const calls = [];
  let current;
  context.client = {
    downloadFile(item) {
      calls.push(item.fileName);
      return new Promise((resolve, reject) => { current = { resolve, reject }; });
    },
    async cancelDownload() { current?.reject(new Error("下载已取消")); },
  };
  for (const name of ["setDownloadQueue", "setActiveDownloadName", "setDownloadProgress", "persistLocalFile", "setQueuePaused", "setAutoDownloadPaused", "showNotice"]) context[name] = () => {};
  context.storeDownloadedPaths = (paths) => { context.downloadedPathsRef.current = paths; };
  vm.createContext(context);
  vm.runInContext(source, context);
  return {
    context, calls,
    finish: () => current.resolve({ path: "/audio.aac" }),
    fail: () => current.reject(new Error("timeout")),
    names: () => Array.from(context.downloadQueueRef.current, (item) => item.fileName),
  };
}

test("downloads are FIFO; appending files does not duplicate the active or queued item", async () => {
  const f = fixture(), q = f.context;
  q.enqueueDownloads([file("a"), file("b")], true);
  q.enqueueDownloads([file("a"), file("c"), file("c")], true);
  assert.deepEqual(f.names(), ["a", "b", "c"]);
  f.finish(); await flush();
  assert.deepEqual(f.calls, ["a", "b"]);
  f.finish(); await flush();
  f.finish(); await flush();
  assert.deepEqual(f.names(), []);
});

test("switching transport retains unfinished files and resumes them in order", async () => {
  const f = fixture(), q = f.context;
  q.enqueueDownloads([file("a"), file("b")]);
  q.transferSwitchRef.current = true;
  await q.client.cancelDownload();
  await q.downloadDrainRef.current;
  assert.deepEqual(f.names(), ["a", "b"]);
  assert.deepEqual(f.calls, ["a"]);
  q.transferSwitchRef.current = false;
  void q.processDownloadQueue();
  f.finish(); await flush();
  assert.deepEqual(f.calls, ["a", "a", "b"]);
  f.finish(); await flush();
});

test("cancelling one active file continues the remaining queue; cancelling all stops it", async () => {
  const f = fixture(), q = f.context;
  q.enqueueDownloads([file("a"), file("b"), file("c")]);
  q.cancelDownload("a"); await flush();
  assert.equal(q.autoDownloadPausedRef.current, false);
  assert.equal(q.skippedAutoDownloadsRef.current.has("a"), true);
  assert.deepEqual(f.calls, ["a", "b"]);
  assert.deepEqual(f.names(), ["b", "c"]);
  q.cancelDownload("b", true); await flush();
  assert.deepEqual(f.names(), []);
  assert.deepEqual(f.calls, ["a", "b"]);
});

test("opening Wi-Fi during recording saves the recording without starting downloads", async () => {
  const f = fixture(), q = f.context;
  Object.assign(q, { busy: false, wifiBusy: false, wifiReady: false, recordState: 1 });
  for (const name of ["setSwitchingTransfer", "setAction", "applyRecordingResult", "setDeviceFileNames", "setFiles", "setTab"]) q[name] = () => {};
  const actions = [];
  q.client.stopRecording = async () => { actions.push("stop"); return { file: file("new") }; };
  q.client.queryFileList = async () => [file("new")];
  q.client.openWifiTransport = async () => { actions.push("wifi"); };
  let confirm;
  q.setTransferConfirm = (request) => { confirm = request.onConfirm; };
  q.toggleWifiTransfer();
  assert.deepEqual(actions, []);
  confirm(); await flush();
  assert.deepEqual(actions, ["stop", "wifi"]);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.names(), []);
  assert.equal(q.autoDownloadPausedRef.current, true);
  assert.equal(q.queuePausedRef.current, false);
  q.enqueueDownloads([file("new")], true);
  assert.deepEqual(f.calls, ["new"]);
  f.finish(); await flush();
});

test("failure pauses and preserves the queue for an explicit retry", async () => {
  const f = fixture(), q = f.context;
  q.enqueueDownloads([file("a"), file("b")]);
  f.fail(); await flush();
  assert.deepEqual(f.names(), ["a", "b"]);
  assert.equal(q.queuePausedRef.current, true);
  q.enqueueDownloads([file("c")]);
  assert.deepEqual(f.calls, ["a"]);
  q.queuePausedRef.current = false;
  void q.processDownloadQueue();
  assert.deepEqual(f.calls, ["a", "a"]);
  q.cancelDownload("a", true); await flush();
});

test("recording download requires confirmation, then stops before queuing selected files", async () => {
  const f = fixture(), q = f.context;
  q.recordState = 1;
  q.operationStatusRef = { current: { busy: false, recordState: 1 } };
  for (const name of ["setAction", "leaveSelectionMode", "setTab"]) q[name] = () => {};
  q.applyRecordingResult = () => { q.operationStatusRef.current.recordState = 0; };
  const actions = [];
  q.client.stopRecording = async () => { actions.push("stop"); return {}; };
  q.client.queryFileList = async () => [file("selected"), file("other")];
  let confirm;
  q.setTransferConfirm = (request) => { confirm = request.onConfirm; };
  q.requestDownloads([file("selected")]);
  assert.deepEqual(actions, []);
  assert.deepEqual(f.calls, []);
  await confirm();
  assert.deepEqual(actions, ["stop"]);
  assert.deepEqual(f.calls, ["selected"]);
  f.finish(); await flush();
});

test("recording after Wi-Fi confirmation pauses the queue and closes Wi-Fi first", async () => {
  const f = fixture(), q = f.context;
  Object.assign(q, { info: { battery: 80, remainingKb: 10000 }, wifiTransfer: { state: "ready" }, wifiReady: true, wifiBusy: false, downloading: true });
  q.operationStatusRef = { current: { busy: false, wifiBusy: false, recordState: 0 } };
  for (const name of ["setAction", "applyRecordingResult", "setTab"]) q[name] = () => {};
  const actions = [];
  q.client.closeWifiTransport = async () => { actions.push("close-wifi"); };
  q.client.startRecording = async () => { actions.push("record"); return {}; };
  let confirm;
  q.setTransferConfirm = (request) => { confirm = request.onConfirm; };
  q.enqueueDownloads([file("a"), file("b")]);
  q.startRecording();
  assert.deepEqual(actions, []);
  await confirm();
  assert.deepEqual(actions, ["close-wifi", "record"]);
  assert.deepEqual(f.names(), ["a", "b"]);
  assert.equal(q.queuePausedRef.current, true);
  assert.deepEqual(f.calls, ["a"]);
});

test("cleanup failure preserves the downloaded file and does not stop subsequent downloads", async () => {
  const f = fixture(), q = f.context;
  q.deleteAfterDownloadRef.current = true;
  q.client.deleteFile = async () => { throw new Error("device cleanup failed"); };
  q.enqueueDownloads([file("a"), file("b")]);
  f.finish(); await flush();
  assert.deepEqual(f.calls, ["a", "b"]);
  assert.equal(q.downloadedPathsRef.current.a, "/audio.aac");
  assert.equal(q.queuePausedRef.current, false);
  f.finish(); await flush();
  assert.deepEqual(f.names(), []);
});

test("Wi-Fi retry after recording saved does not stop recording again or auto download", async () => {
  const f = fixture(), q = f.context;
  Object.assign(q, { busy: false, wifiBusy: false, wifiReady: false, recordState: 1 });
  for (const name of ["setSwitchingTransfer", "setAction", "applyRecordingResult", "setDeviceFileNames", "setFiles", "setTab"]) q[name] = () => {};
  let stops = 0, connections = 0, confirm;
  q.client.stopRecording = async () => { stops++; return {}; };
  q.client.queryFileList = async () => [file("new")];
  q.client.openWifiTransport = async () => { if (++connections === 1) throw new Error("timeout"); };
  q.setTransferConfirm = (request) => { confirm = request.onConfirm; };
  q.toggleWifiTransfer();
  await assert.rejects(confirm(), /录音已保存/);
  await confirm();
  assert.equal(stops, 1);
  assert.equal(connections, 2);
  assert.deepEqual(f.calls, []);
});

test("closing Wi-Fi failure blocks recording and permits retry", async () => {
  const f = fixture(), q = f.context;
  Object.assign(q, { info: { battery: 80, remainingKb: 10000 }, wifiTransfer: { state: "ready" }, wifiReady: true, wifiBusy: false, downloading: false });
  q.operationStatusRef.current = { busy: false, wifiBusy: false, recordState: 0 };
  for (const name of ["setAction", "applyRecordingResult", "setTab"]) q[name] = () => {};
  let closed = 0, started = 0, confirm;
  q.client.closeWifiTransport = async () => { if (++closed === 1) throw new Error("close failed"); };
  q.client.startRecording = async () => { started++; return {}; };
  q.setTransferConfirm = (request) => { confirm = request.onConfirm; };
  q.startRecording();
  await assert.rejects(confirm(), /close failed/);
  assert.equal(started, 0);
  assert.equal(q.wifiCloseFailedRef.current, true);
  await confirm();
  assert.equal(started, 1);
  assert.equal(q.wifiCloseFailedRef.current, false);
});

test("opening recording confirmation does not navigate before confirmation", () => {
  const f = fixture(), q = f.context;
  Object.assign(q, { recordState: 0, info: { battery: 80, remainingKb: 10000 }, wifiTransfer: { state: "ready" }, wifiReady: true, wifiBusy: false, downloading: false });
  let navigation = 0, dialogs = 0;
  q.setTab = () => navigation++;
  q.setTransferConfirm = () => dialogs++;
  q.openRecorder();
  assert.equal(dialogs, 1);
  assert.equal(navigation, 0);
});

test("batch selection remains intact until the recording confirmation is accepted", () => {
  const f = fixture(), q = f.context;
  q.recordState = 1;
  q.deviceFileNames = { a: true };
  q.getSelectedDeviceFiles = () => [file("a")];
  let cleared = 0, dialogs = 0;
  q.leaveSelectionMode = () => cleared++;
  q.setTransferConfirm = () => dialogs++;
  q.downloadSelectedFiles();
  assert.equal(dialogs, 1);
  assert.equal(cleared, 0);
  assert.deepEqual(f.calls, []);
});

test("exit asks first, then stops the active transfer before closing the panel", async () => {
  const f = fixture(), q = f.context;
  Object.assign(q, { tab: "files", launch: { deviceId: "device" } });
  let closed = 0, confirm;
  q.closePanel = () => { closed++; };
  q.setTransferConfirm = (request) => { confirm = request.onConfirm; };
  q.enqueueDownloads([file("a"), file("b")]);
  q.requestPanelClose();
  assert.equal(closed, 0);
  assert.deepEqual(f.names(), ["a", "b"]);
  await confirm();
  assert.equal(closed, 1);
  assert.equal(q.downloadRunningRef.current, false);
  assert.deepEqual(f.names(), []);
});
