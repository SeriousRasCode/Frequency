const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export function validTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function localDate(epoch: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(epoch);
  const read = (type: string) =>
    parts.find((part) => part.type === type)!.value;
  return `${read("year")}-${read("month")}-${read("day")}`;
}

export function validDate(value: string): boolean {
  if (!datePattern.test(value)) return false;
  const epoch = Date.parse(`${value}T00:00:00Z`);
  return (
    Number.isFinite(epoch) &&
    new Date(epoch).toISOString().slice(0, 10) === value
  );
}

// First UTC millisecond whose local calendar date is at least the requested date.
export function dayStart(date: string, timezone: string): number {
  const middle = Date.parse(`${date}T00:00:00Z`);
  let low = middle - 48 * 3_600_000;
  let high = middle + 48 * 3_600_000;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (localDate(mid, timezone) < date) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function nextDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
}
