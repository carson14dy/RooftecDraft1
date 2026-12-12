import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { revealStatus, StatusLine } from "../../app/ui/StatusLine";

// Debug 2026-12-12: Lead's "Book visit" said "This sheet is not built yet" in a line at the top of a scrolled page, above the viewport.
describe("the page status line", () => {
  it("draws nothing when empty and a role=status line, in the flow and not pinned, otherwise", () => {
    expect(renderToStaticMarkup(createElement(StatusLine, { text: "" }))).toBe("");
    const html = renderToStaticMarkup(createElement(StatusLine, { text: "This sheet is not built yet. Nothing was changed." }));
    expect(html).toContain('role="status"');
    expect(html).toContain("kit-status");
    expect(html).not.toContain("sticky");
    expect(html).not.toContain("style=");
  });
  it("scrolls a new sentence into view", () => {
    const scrollIntoView = vi.fn();
    revealStatus({ scrollIntoView });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(() => revealStatus(null)).not.toThrow();
  });
  it("is what Lead, Pricebook, Overview, Measure and Quote draw for their status", () => {
    for (const f of ["project/lead/Lead", "pricebook/Pricebook", "project/overview/Overview", "project/measure/Measure", "project/quote/Quote"]) {
      expect(readFileSync(new URL(`../../app/pages/${f}.tsx`, import.meta.url), "utf8"), f).toContain("<StatusLine text=");
    }
  });
});
