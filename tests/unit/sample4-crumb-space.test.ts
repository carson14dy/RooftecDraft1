import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { describe, expect, it } from "vitest";

import { frameValues } from "../../app/shell/ProjectFrame";
import { ProjectFrame } from "../../app/ui/generated/_shell/ProjectFrame";

// Sample 4 walk (2026-12-15): every job tab's breadcrumb read "P-10011234 Sample Ct". The job link is display:inline-flex
// (kit.css), so the text run "P-1001 " and the address span were two flex items and the trailing space was dropped.
// The job number and the address now sit in one span, the link's only flex item, so the space is drawn.
const frame = (address: string | null) =>
  renderToStaticMarkup(createElement("div", null, ProjectFrame(frameValues({
    jobId: "j1", jobNumber: "P-1001", address, sub: ["P-1001"], step: { id: "leads", label: "Leads" }, accountable: "Walk Owner", next: "Inspect roof", due: "2026-12-15", today: "2026-12-15",
    mayOpen: () => true, moreOpen: false, moreToggle: () => {}, moreItems: [], menuKey: () => {},
  }))));

const crumbJobLink = (html: string): string => {
  const nav = /<nav class="kit-crumb"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
  const links = [...nav.matchAll(/<a class="sv-f" href="\/projects\/j1">([\s\S]*?)<\/a>/g)];
  expect(links.length).toBe(1);
  return links[0]![1]!;
};

describe("the project frame's breadcrumb keeps the space between the job number and the address", () => {
  it("draws the job number and the typed address inside one span, the link's only child", () => {
    const inner = crumbJobLink(frame("1234 Sample Ct"));
    expect(inner).toBe('<span>P-1001 <span class="sc-interp" data-sh-nw="">1234 Sample Ct</span></span>');
  });

  it("keeps the no-address wording as one text run", () => {
    expect(crumbJobLink(frame(null))).toContain("P-1001 no address yet");
  });
});
