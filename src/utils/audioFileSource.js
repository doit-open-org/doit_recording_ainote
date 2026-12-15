function audioFileSource(file) {
  // Imported recordings have this persisted filename, including files imported
  // before source metadata was introduced. onDevice describes availability only.
  return /^import_\d+_[0-9a-f]+\.(aac|mp3|m4a|wav)$/i.test(file?.fileName || "")
    ? "import"
    : file?.fileType === 0 ? "call" : "note";
}

module.exports = { audioFileSource };
