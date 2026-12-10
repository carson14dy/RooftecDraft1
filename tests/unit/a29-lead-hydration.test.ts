import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Lead } from "../../app/pages/project/lead/Lead";

// A29, as A25a did for the Dashboard and A30 for Measure: the server's render and the client's first render must match, so nothing that reads the clock may
// show until the page has mounted. Effects do not run on the server and the first client render has the same state, so rendering at different times proves both.
const html = (at: string) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(at));
  return renderToString(createElement(StaticRouter, { location: "/projects/j/lead" }, createElement(Lead, { office: {}, jobId: "j", userId: "u", role: "owner_admin", timeZone: "America/Chicago" })));
};

describe("the Lead page's first render does not depend on the clock (A29)", () => {
  afterEach(() => vi.useRealTimers());

  it("is the same markup a minute apart, a day apart and a month apart", () => {
    const a = html("2026-12-09T18:05:59Z");
    expect(html("2026-12-09T18:06:00Z")).toBe(a);
    expect(html("2026-12-10T18:06:00Z")).toBe(a);
    expect(html("2027-01-10T18:06:00Z")).toBe(a);
  });

  it("shows no as-of time, date, month or day name from the clock before mount", () => {
    const text = html("2026-12-09T18:05:00Z").replace(/<[^>]*>/g, " ");
    expect(text).not.toMatch(/December|Dec\b|Wednesday|Wed\b|12:05|12:06|as of|\d{1,2}:\d{2}\s?[ap]m/i);
  });
});
