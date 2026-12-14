// Small formatting helpers shared by the channel and DM chat views.

export function formatTime(iso: string, locale: string) {
  return new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}

export function formatDate(iso: string, locale: string) {
  return new Date(iso).toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric", weekday: "short" });
}

export function isSameDay(a: string, b: string) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/** Store the time the CEO last read a channel (`key` = channel id) or DM (`dm_<agent>`). */
export function markRead(key: string, iso: string) {
  try {
    const stored = JSON.parse(localStorage.getItem("vc_lastRead") || "{}");
    stored[key] = iso;
    localStorage.setItem("vc_lastRead", JSON.stringify(stored));
  } catch {}
}
