import type { Periods } from "./types";

const DAY_MS = 86_400_000;

export function getPeriods(now: Date, timezone: string): Periods {
  if (Number.isNaN(now.getTime())) throw new RangeError("Invalid `now` date");
  const localDay = localDayReader(timezone);

  const today = localDay(now.getTime());
  const end = startOfDay(today, localDay);
  const middle = startOfDay(today - 7 * DAY_MS, localDay);
  const start = startOfDay(today - 14 * DAY_MS, localDay);

  return {
    current: { start: middle, end },
    previous: { start, end: middle },
  };
}

function localDayReader(timezone: string) {
  if (!timezone) throw new RangeError("Café timezone is not set");

  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
    });
  } catch {
    throw new RangeError(`Invalid café timezone: "${timezone}"`);
  }

  return (instant: number) => {
    const parts = format.formatToParts(instant);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((part) => part.type === type)?.value);
    return Date.UTC(get("year"), get("month") - 1, get("day"));
  };
}

function startOfDay(day: number, localDay: (instant: number) => number) {
  let low = day - 2 * DAY_MS;
  let high = day + 2 * DAY_MS;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (localDay(mid) < day) low = mid + 1;
    else high = mid;
  }
  return new Date(low).toISOString();
}
