import assert from "node:assert/strict";
import { test } from "node:test";
import { getPeriods } from "./periods";

const hours = (period: { start: string; end: string }) =>
  (Date.parse(period.end) - Date.parse(period.start)) / 3_600_000;

test("café timezone differs from server timezone: windows follow café-local dates", () => {
  const serverTimezone = process.env.TZ;
  try {
    process.env.TZ = "America/Los_Angeles";
    const periods = getPeriods(
      new Date("2026-12-28T20:00:00.000Z"),
      "Asia/Colombo",
    );
    assert.equal(periods.current.end, "2026-12-28T18:30:00.000Z");
  } finally {
    if (serverTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = serverTimezone;
  }
});

test("daylight saving (forward): windows still span seven local dates", () => {
  const { current } = getPeriods(
    new Date("2026-03-12T12:00:00.000Z"),
    "America/New_York",
  );
  assert.deepEqual(current, {
    start: "2026-03-05T05:00:00.000Z",
    end: "2026-03-12T04:00:00.000Z",
  });
  assert.equal(hours(current), 167);
});

test("daylight saving (back): windows still span seven local dates", () => {
  const { current } = getPeriods(
    new Date("2026-11-05T12:00:00.000Z"),
    "America/New_York",
  );
  assert.deepEqual(current, {
    start: "2026-10-29T04:00:00.000Z",
    end: "2026-11-05T05:00:00.000Z",
  });
  assert.equal(hours(current), 169);
});

test("builds two consecutive 7-day windows ending at the start of today", () => {
  assert.deepEqual(
    getPeriods(new Date("2026-12-29T06:00:00.000Z"), "Asia/Colombo"),
    {
      current: {
        start: "2026-12-21T18:30:00.000Z",
        end: "2026-12-28T18:30:00.000Z",
      },
      previous: {
        start: "2026-12-14T18:30:00.000Z",
        end: "2026-12-21T18:30:00.000Z",
      },
    },
  );
});

test("moves to the next day exactly at café midnight", () => {
  const before = getPeriods(
    new Date("2026-12-28T18:29:59.999Z"),
    "Asia/Colombo",
  );
  const at = getPeriods(new Date("2026-12-28T18:30:00.000Z"), "Asia/Colombo");
  assert.equal(before.current.end, "2026-12-27T18:30:00.000Z");
  assert.equal(at.current.end, "2026-12-28T18:30:00.000Z");
});

test("reports a bad timezone or date", () => {
  const now = new Date("2026-12-29T06:00:00.000Z");
  assert.throws(() => getPeriods(now, "Mars/Base"), /Invalid café timezone/);
  assert.throws(() => getPeriods(now, ""), /not set/);
  assert.throws(
    () => getPeriods(new Date("nope"), "Asia/Colombo"),
    /Invalid `now`/,
  );
});
