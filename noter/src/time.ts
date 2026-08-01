export function utcTimestamp(date = new Date()): string {
  return date.toISOString().replace(/Z$/, "+00:00");
}

export function utcDateId(date = new Date()): string {
  return date.toISOString().slice(2, 10).replaceAll("-", "");
}
