function interpretationAddress(domain) {
  let value = String(domain || "").trim();
  try { value = decodeURIComponent(value); } catch (_) {}
  if (!value) return "";
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) value = `https://${value}`;
  const match = /^(https?|wss?):\/\/([^/?#]+)(?:[/?#].*)?$/i.exec(value);
  if (!match || /[\s@]/.test(match[2])) return "";
  const scheme = /^(http|ws)$/i.test(match[1]) ? "ws" : "wss";
  return `${scheme}://${match[2]}/ws/relay-asr`;
}
module.exports = { interpretationAddress };
