const number = new Intl.NumberFormat();

export function formatNumber(value: number | undefined | null) {
  return value == null ? "–" : number.format(value);
}

export function formatUnix(seconds: number | undefined | null) {
  if (!seconds) return "–";
  return new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function formatAgo(iso: string | null | undefined) {
  if (!iso) return "";
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function stripTags(text: string) {
  return text.replace(/<[^>]+>/g, "").replace(/\\n/g, " ");
}
