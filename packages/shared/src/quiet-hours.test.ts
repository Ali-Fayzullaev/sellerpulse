import { describe, expect, it } from 'vitest';
import {
  isQuietTime,
  isValidTimezone,
  localDate,
  nextLocalMidnight,
  sendAfterQuietHours,
} from './quiet-hours.js';

const at = (iso: string) => new Date(iso);

describe('sendAfterQuietHours', () => {
  it('sends right away during the day', () => {
    // 12:00 in Moscow (UTC+3).
    const now = at('2026-03-15T09:00:00Z');
    expect(sendAfterQuietHours(now, 'Europe/Moscow')).toEqual(now);
    expect(isQuietTime(now, 'Europe/Moscow')).toBe(false);
  });

  it('moves a late evening event to 08:00 the next day', () => {
    // 23:30 in Moscow on the 15th -> 08:00 Moscow on the 16th = 05:00 UTC.
    expect(sendAfterQuietHours(at('2026-03-15T20:30:00Z'), 'Europe/Moscow')).toEqual(
      at('2026-03-16T05:00:00Z'),
    );
  });

  it('moves a night event to 08:00 the same morning', () => {
    // 03:00 in Moscow.
    expect(sendAfterQuietHours(at('2026-03-15T00:00:00Z'), 'Europe/Moscow')).toEqual(
      at('2026-03-15T05:00:00Z'),
    );
  });

  it('treats 22:00 as quiet and 08:00 as day', () => {
    expect(isQuietTime(at('2026-03-15T19:00:00Z'), 'Europe/Moscow')).toBe(true); // 22:00
    expect(isQuietTime(at('2026-03-15T18:59:59Z'), 'Europe/Moscow')).toBe(false); // 21:59:59
    expect(isQuietTime(at('2026-03-15T05:00:00Z'), 'Europe/Moscow')).toBe(false); // 08:00
    expect(isQuietTime(at('2026-03-15T04:59:59Z'), 'Europe/Moscow')).toBe(true); // 07:59:59
  });

  it('uses the user timezone, not the server one', () => {
    // 13:00 UTC is 20:00 in Novosibirsk (UTC+7) and 23:00 in Vladivostok (UTC+10).
    const now = at('2026-03-15T13:00:00Z');
    expect(isQuietTime(now, 'Asia/Novosibirsk')).toBe(false); // 20:00
    expect(sendAfterQuietHours(now, 'Asia/Vladivostok')).toEqual(at('2026-03-15T22:00:00Z'));
  });

  it('handles the daylight saving switch', () => {
    // Berlin switches to summer time on 2026-03-29 at 02:00.
    // 23:00 on the 28th (UTC+1) -> 08:00 on the 29th (UTC+2) = 06:00 UTC.
    expect(sendAfterQuietHours(at('2026-03-28T22:00:00Z'), 'Europe/Berlin')).toEqual(
      at('2026-03-29T06:00:00Z'),
    );
  });

  it('crosses a month end', () => {
    // 22:30 in Moscow on Mar 31 -> 08:00 on Apr 1.
    expect(sendAfterQuietHours(at('2026-03-31T19:30:00Z'), 'Europe/Moscow')).toEqual(
      at('2026-04-01T05:00:00Z'),
    );
  });
});

describe('isValidTimezone', () => {
  it('accepts IANA names and refuses the rest', () => {
    expect(isValidTimezone('Europe/Moscow')).toBe(true);
    expect(isValidTimezone('Asia/Yekaterinburg')).toBe(true);
    expect(isValidTimezone('Mars/Olympus')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
  });
});

describe('localDate and nextLocalMidnight', () => {
  it('give the day and the next midnight in the user timezone', () => {
    // 22:30 UTC on Mar 15 is already Mar 16 01:30 in Moscow.
    const now = new Date('2026-03-15T22:30:00Z');
    expect(localDate(now, 'Europe/Moscow')).toBe('2026-03-16');
    expect(localDate(now, 'America/New_York')).toBe('2026-03-15');
    expect(nextLocalMidnight(now, 'Europe/Moscow')).toEqual(new Date('2026-03-16T21:00:00Z'));
  });

  it('handle the daylight saving switch', () => {
    // Berlin, Mar 28 23:00 (UTC+1): next midnight is Mar 29 00:00, still UTC+1.
    expect(nextLocalMidnight(new Date('2026-03-28T22:00:00Z'), 'Europe/Berlin')).toEqual(
      new Date('2026-03-28T23:00:00Z'),
    );
    // Mar 29 12:00 (UTC+2 already): next midnight Mar 30 00:00 = Mar 29 22:00 UTC.
    expect(nextLocalMidnight(new Date('2026-03-29T10:00:00Z'), 'Europe/Berlin')).toEqual(
      new Date('2026-03-29T22:00:00Z'),
    );
  });
});
