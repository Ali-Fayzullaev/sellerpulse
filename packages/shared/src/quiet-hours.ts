/** Quiet hours: notifications that come at night wait until the morning. */
export const QUIET_HOURS = { from: 22, to: 8 } as const;

/** true for names like "Europe/Moscow"; false for anything Intl does not know. */
export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return timezone.length > 0;
  } catch {
    return false;
  }
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function localParts(instant: number, timezone: string): LocalParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

/** How far the zone's clock is ahead of UTC at this instant, in ms (Moscow: +3h). */
function offsetMs(instant: number, timezone: string): number {
  const p = localParts(instant, timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** The instant when the clock in `timezone` shows this wall time. */
function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  timezone: string,
): number {
  const wall = Date.UTC(year, month - 1, day, hour);
  let instant = wall - offsetMs(wall, timezone);
  // Once more: the offset may differ on the other side of a daylight saving switch.
  instant = wall - offsetMs(instant, timezone);
  return instant;
}

/**
 * When a notification created at `now` may be sent: right away during the day,
 * or at 08:00 local time if `now` falls into 22:00-08:00 in the user's timezone.
 */
export function sendAfterQuietHours(now: Date, timezone: string): Date {
  const local = localParts(now.getTime(), timezone);
  if (local.hour >= QUIET_HOURS.to && local.hour < QUIET_HOURS.from) return now;
  // Before 08:00: this morning. After 22:00: tomorrow morning.
  const base =
    local.hour < QUIET_HOURS.to ? local : localParts(now.getTime() + 12 * 3600_000, timezone);
  return new Date(zonedTimeToUtc(base.year, base.month, base.day, QUIET_HOURS.to, timezone));
}

export function isQuietTime(now: Date, timezone: string): boolean {
  return sendAfterQuietHours(now, timezone).getTime() > now.getTime();
}

/** The calendar day in the user's timezone, "YYYY-MM-DD". */
export function localDate(now: Date, timezone: string): string {
  const p = localParts(now.getTime(), timezone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** The next 00:00 in the user's timezone: when daily limits start again. */
export function nextLocalMidnight(now: Date, timezone: string): Date {
  // Noon tomorrow is safely "tomorrow" whatever the offset or a DST switch.
  const today = localParts(now.getTime(), timezone);
  const tomorrow = localParts(
    zonedTimeToUtc(today.year, today.month, today.day, 12, timezone) + 24 * 3600_000,
    timezone,
  );
  return new Date(zonedTimeToUtc(tomorrow.year, tomorrow.month, tomorrow.day, 0, timezone));
}
