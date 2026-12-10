import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Dashboard } from "../../app/pages/dashboard/Dashboard";

// A25a: the server's render and the client's first render must match, so nothing that reads the clock may show until the page has mounted.
// Effects do not run on the server and the first client render has the same state, so rendering at two different minutes proves both.
const html = (at: string) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(at));
  return renderToString(createElement(Dashboard, { office: {}, userId: "u", companyId: "c", timeZone: "America/Chicago" }));
};

describe("the Dashboard's first render does not depend on the clock (A25a)", () => {
  afterEach(() => vi.useRealTimers());

  it("is the same markup a minute apart, a day apart and a month apart", () => {
    const a = html("2026-12-09T18:05:59Z");
    expect(html("2026-12-09T18:06:00Z")).toBe(a);
    expect(html("2026-12-10T18:06:00Z")).toBe(a);
    expect(html("2027-01-10T18:06:00Z")).toBe(a);
  });

  it("shows no date, time, month or day name from the clock", () => {
    const text = html("2026-12-09T18:05:00Z").replace(/<[^>]*>/g, " ");
    expect(text).not.toMatch(/December|Wednesday|12:05|Dec 1|Now 12|Leaderboard, D|Company totals, D/);
    expect(text).toContain("Dashboard");
  });
});
