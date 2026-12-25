import test from "node:test";
import assert from "node:assert/strict";
import {
  ROLLOVER_HOUR_EAT,
  ROLLOVER_TIME_SQL,
  getDefaultDepartureHour,
  getEthiopiaDateParts,
  getEthiopiaServiceDateString,
  getEthiopiaTravelDate,
} from "./service-day.ts";

const utc = (iso: string) => new Date(iso);
const isoDate = (date: Date) => date.toISOString().slice(0, 10);

test("configures rollover at 6:00 AM EAT / 03:00 UTC (12:00 Ethiopian morning)", () => {
  assert.equal(ROLLOVER_HOUR_EAT, 6);
  assert.equal(ROLLOVER_TIME_SQL, "06:00:00");
});

test("keeps previous service day before 06:00 EAT (03:00 UTC)", () => {
  // 02:59:59 UTC = 05:59:59 EAT (11:59:59 Ethiopian time, just before sunrise rollover)
  const beforeRollover = utc("2026-12-26T02:59:59Z");
  assert.deepEqual(getEthiopiaDateParts(beforeRollover), {
    year: 2026,
    month: 12,
    day: 26,
    hour: 5,
  });
  assert.equal(getEthiopiaServiceDateString(beforeRollover), "2026-12-25");
  assert.equal(isoDate(getEthiopiaTravelDate("today", beforeRollover)), "2026-12-25");
  assert.equal(isoDate(getEthiopiaTravelDate("tomorrow", beforeRollover)), "2026-12-26");
});

test("rolls over at exactly 06:00 EAT / 03:00 UTC (12:00 Ethiopian morning / ንጋት)", () => {
  // 03:00:00 UTC = 06:00:00 EAT = 12:00 Ethiopian Local Time (ንጋት)
  const atRollover = utc("2026-12-26T03:00:00Z");
  assert.deepEqual(getEthiopiaDateParts(atRollover), {
    year: 2026,
    month: 12,
    day: 26,
    hour: 6,
  });
  assert.equal(getEthiopiaServiceDateString(atRollover), "2026-12-26");
  assert.equal(isoDate(getEthiopiaTravelDate("today", atRollover)), "2026-12-26");
  assert.equal(isoDate(getEthiopiaTravelDate("tomorrow", atRollover)), "2026-12-27");
});

test("does not roll over at midnight EAT or 18:00 EAT", () => {
  // 18:00 EAT (15:00 UTC) stays on Dec 25
  const evening = utc("2026-12-25T15:00:00Z");
  assert.equal(getEthiopiaServiceDateString(evening), "2026-12-25");
  assert.equal(isoDate(getEthiopiaTravelDate("today", evening)), "2026-12-25");
  assert.equal(isoDate(getEthiopiaTravelDate("tomorrow", evening)), "2026-12-26");

  // 00:00 EAT (21:00 UTC Dec 25) stays on Dec 25
  const midnightEat = utc("2026-12-25T21:00:00Z");
  assert.deepEqual(getEthiopiaDateParts(midnightEat), {
    year: 2026,
    month: 12,
    day: 26,
    hour: 0,
  });
  assert.equal(getEthiopiaServiceDateString(midnightEat), "2026-12-25");
  assert.equal(isoDate(getEthiopiaTravelDate("today", midnightEat)), "2026-12-25");
  assert.equal(isoDate(getEthiopiaTravelDate("tomorrow", midnightEat)), "2026-12-26");
});

test("handles year boundary before 06:00 EAT on Jan 1", () => {
  // 2027-01-01 05:30 EAT = 2027-01-01 02:30 UTC
  const jan1Early = utc("2027-01-01T02:30:00Z");
  assert.equal(getEthiopiaServiceDateString(jan1Early), "2026-12-31");
  assert.equal(isoDate(getEthiopiaTravelDate("today", jan1Early)), "2026-12-31");
  assert.equal(isoDate(getEthiopiaTravelDate("tomorrow", jan1Early)), "2027-01-01");
});

test("computes default departure hours across service-day phases", () => {
  // Daytime 14:30 EAT on Dec 25 (11:30 UTC)
  const daytime = utc("2026-12-25T11:30:00Z");
  assert.equal(getDefaultDepartureHour("today", daytime), 15);
  assert.equal(getDefaultDepartureHour("tomorrow", daytime), 6);

  // Late night 23:15 EAT on Dec 25 (20:15 UTC)
  const lateNight = utc("2026-12-25T20:15:00Z");
  assert.equal(getDefaultDepartureHour("today", lateNight), null);
  assert.equal(getDefaultDepartureHour("tomorrow", lateNight), 6);

  // Pre-rollover 02:00 EAT on Dec 26 (23:00 UTC Dec 25): today is Dec 25 (past), tomorrow is Dec 26
  const preRollover = utc("2026-12-25T23:00:00Z");
  assert.equal(getDefaultDepartureHour("today", preRollover), null);
  assert.equal(getDefaultDepartureHour("tomorrow", preRollover), 3);

  // Right at 06:00 EAT on Dec 26 (03:00 UTC): today is Dec 26, tomorrow is Dec 27
  const atRollover = utc("2026-12-26T03:00:00Z");
  assert.equal(getDefaultDepartureHour("today", atRollover), 7);
  assert.equal(getDefaultDepartureHour("tomorrow", atRollover), 6);
});
