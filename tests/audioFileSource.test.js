const test = require("node:test");
const assert = require("node:assert/strict");
const { audioFileSource } = require("../src/utils/audioFileSource");

test("recording card files retain call/note type even after being saved locally", () => {
  for (const fileType of [0, 1]) {
    assert.equal(audioFileSource({ fileName: "20261101120436", fileType, onDevice: false }), fileType === 0 ? "call" : "note");
  }
});

test("persisted phone imports use import source for all supported formats", () => {
  for (const extension of ["aac", "mp3", "m4a", "wav"]) {
    assert.equal(audioFileSource({ fileName: `import_1793689949000_ab123def.${extension}`, fileType: 1 }), "import");
  }
});
