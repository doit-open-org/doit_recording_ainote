// ADTS AAC can have an unknown duration. Some Android player versions clamp
// onProgress.currentTime to that negative sentinel; read the actual clock instead.
function pollPlaybackPosition(getPlayer, onPosition, intervalMs = 250) {
  let disposed = false;
  let pending = false;
  async function update() {
    if (disposed || pending) return;
    const player = getPlayer();
    if (!player?.getCurrentPosition) return;
    pending = true;
    try {
      const value = await player.getCurrentPosition();
      if (
        !disposed &&
        getPlayer() === player &&
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0
      )
        onPosition(value);
    } catch (_) {
      // The player may still be loading, or have just been detached.
    } finally {
      pending = false;
    }
  }
  const timer = setInterval(update, intervalMs);
  void update();
  return () => {
    disposed = true;
    clearInterval(timer);
  };
}

module.exports = { pollPlaybackPosition };
