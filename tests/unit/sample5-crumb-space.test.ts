import { readFileSync } from "node:fs";

import { type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { frameValues, type FrameInput } from "../../app/shell/ProjectFrame";

// Sample 5 walk (2026-12-15): the breadcrumb read "P-10013280 Walk Ave" on every project tab. The crumb link is `display:inline-flex`
// (app/styles/kit.css, .kit-crumb a), so the job number's text and the address's span were two flex items and the space between them
// was dropped. They now sit in one span, one inline run inside the link, as the design's single "P-1001 3280 Walk Ave" text does.
const input = (address: string | null): FrameInput => ({
  jobId: "00000000-0000-4000-8000-000000000001", jobNumber: "P-1001", address, sub: [], step: { id: "agreement", label: "Agreement" },
  accountable: null, next: null, due: null, today: null, mayOpen: () => true, moreOpen: false, moreToggle: () => {}, moreItems: [], menuKey: () => {},
});

describe("the project frame's breadcrumb job link", () => {
  it("keeps the job number, one space and the typed address in one inline run", () => {
    const html = renderToStaticMarkup(frameValues(input("3280 Walk Ave")).kitFrCrumbJob as ReactElement);
    expect(html).toBe('<span>P-1001 <span class="sc-interp" data-sh-nw="">3280 Walk Ave</span></span>');
  });

  it("a job with no address is one text", () => {
    expect(frameValues(input(null)).kitFrCrumbJob).toBe("P-1001 no address yet");
  });

  it("the crumb link is a flex box, so its content must be one child (the reason for the span)", () => {
    expect(readFileSync(new URL("../../app/styles/kit.css", import.meta.url), "utf8")).toMatch(/\.kit-crumb a\{display:inline-flex/);
  });
});
