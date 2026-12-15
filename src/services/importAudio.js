import RNFS from "react-native-fs";

export async function importPhoneAudio() {
  let picker;
  try {
    picker = require("@react-native-documents/picker");
  } catch (_) {
    throw new Error("当前版本暂不支持手机文件导入，请更新应用后重试");
  }
  let selected;
  try {
    [selected] = await picker.pick({
      type: [picker.types.audio],
      allowMultiSelection: false,
      mode: "import",
    });
  } catch (error) {
    if (
      picker.isErrorWithCode(error) &&
      error.code === picker.errorCodes.OPERATION_CANCELED
    )
      return null;
    throw new Error("暂时无法打开手机文件，请稍后重试");
  }
  if (!selected) return null;
  const extension = String(selected.name || "")
    .split(".")
    .pop()
    .toLowerCase();
  if (!["aac", "m4a", "mp3", "wav"].includes(extension))
    throw new Error("请选择 AAC、M4A、MP3 或 WAV 音频文件");
  const fileName = `import_${Date.now()}_${Math.random()
    .toString(16)
    .slice(2, 10)}.${extension}`;
  const [copy] = await picker.keepLocalCopy({
    files: [{ uri: selected.uri, fileName }],
    destination: "cachesDirectory",
  });
  if (copy.status !== "success")
    throw new Error("音频复制失败，请检查可用空间后重试");
  const source = decodeURIComponent(copy.localUri.replace(/^file:\/\//, ""));
  const directory = `${RNFS.DocumentDirectoryPath}/AiNote/imports`;
  const path = `${directory}/${fileName}`;
  try {
    const stat = await RNFS.stat(source);
    if (!Number(stat.size)) throw new Error("文件为空，请重新选择音频");
    await RNFS.mkdir(directory);
    await RNFS.moveFile(source, path);
    return {
      file: {
        fileName,
        size: Number(stat.size),
        duration: 0,
        fileType: 1,
        onDevice: false,
      },
      path,
      name: selected.name,
    };
  } finally {
    if (await RNFS.exists(source))
      await RNFS.unlink(source).catch(() => undefined);
  }
}
