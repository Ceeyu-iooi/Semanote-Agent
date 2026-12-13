/** Keep the backend's Beijing calendar, latest bounded window and unknown values. */
export function dailyUsageRows(series, metric, range, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const end = Math.floor(Date.parse(today + "T00:00:00Z") / 86400000);
  const data = new Map(series.map((row) => [row.date, row]));
  const dates = series
    .map((row) => Math.floor(Date.parse(row.date + "T00:00:00Z") / 86400000))
    .filter(Number.isFinite);
  const first = range
    ? end - range + 1
    : Math.max(end - 365, Math.min(end, ...dates));
  return Array.from({ length: Math.min(366, end - first + 1) }, (_, index) => {
    const date = new Date((first + index) * 86400000)
      .toISOString()
      .slice(0, 10);
    const row = data.get(date);
    const total = !row
      ? null
      : metric === "rate"
        ? row.promptTokens > 0 && row.cachedTokens != null
          ? (row.cachedTokens / row.promptTokens) * 100
          : null
        : metric === "calls"
          ? (row.remoteCalls ?? null)
          : row.knownTokens != null ? row.knownTokens
          : row.promptTokens != null && row.completionTokens != null
            ? row.promptTokens + row.completionTokens
            : null;
    return { date, total };
  });
}
