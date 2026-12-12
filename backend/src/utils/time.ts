export function getUtcHourWindow(now: Date) {
  const start = new Date(now);
  start.setUTCMinutes(0, 0, 0);
  return {
    keySuffix: start.toISOString(),
    nextAvailableAt: new Date(start.getTime() + 60 * 60 * 1000),
  };
}