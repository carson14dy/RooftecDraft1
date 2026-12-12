// Debug lane "Team Hub and canvass phone", 2026-12-12: three walk findings, each with its regression test.
//  1. The canvass phone said "Back online." after an online save (the notice belongs to a flush after the phone was offline).
//  2. The Team Hub customer panel drew a job chip with no text and an empty link when the viewer sees no job.
//  3. A long customer name with no spaces ran past the panel heading and the merge picker at 390px.
import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { syncNotice } from "../../app/pages/canvass/phone/values";
import { panelValues, type CustomerDetail } from "../../app/pages/team/customers/panel";
import { customersValues } from "../../app/pages/team/customers/values";
import { viewerFrom } from "../../app/lib/viewer";
import { Page as DrawerPage, PageAfter as DrawerAfter } from "../../app/ui/generated/_pages/CustomerDrawer";

const css = () => readFileSync("app/styles/team-customers-fit.css", "utf8");

describe("1. the canvass phone's sync notice", () => {
  it("an online save that is sent says nothing of coming back online", () => {
    expect(syncNotice({ sent: 1, held: 0 }, false)).toBeNull();
  });
  it("an online result the server holds is still told, without the back-online words", () => {
    expect(syncNotice({ sent: 0, held: 2 }, false)).toEqual({ backOnline: false });
  });
  it("a flush after the phone was offline says it", () => {
    expect(syncNotice({ sent: 1, held: 0 }, true)).toEqual({ backOnline: true });
    expect(syncNotice({ sent: 0, held: 0 }, true)).toBeNull();
  });
});

const viewer = viewerFrom({
  userId: "u1", id: "m1", name: "Test GC", role: "general_contractor", language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: false,
});
const LONG = "Abcdefghijklmnopqrstuvwxyzabcdefghijklmn";
const noJob: CustomerDetail = {
  id: "c-9", name: LONG, revision: 1, contactPoints: [], mergedContactIds: [],
  doNotContact: { optedOut: false, call: { suppressed: false, consented: null, stopped: null }, text: { suppressed: false, consented: null, stopped: null }, email: { suppressed: false, consented: null, stopped: null } },
  jobs: [], deliveries: [],
};

describe("2. no job visible: no job chip", () => {
  it("the panel gives the chip neither text nor an address", () => {
    const cp = panelValues({ viewer, state: "ready", detail: noJob, customers: [] }).cp;
    expect(cp.job).toBe("");
    expect(cp.jobHref).toBeUndefined();
  });
  it("the drawn chip has no href, and the hand-written sheet hides a chip with no href", () => {
    const v = customersValues({ viewer, board: "drawer", list: { state: "ready", customers: [] }, selectedId: "c-9", panel: { state: "ready", detail: noJob } });
    const html = renderToStaticMarkup(createElement("div", null, DrawerPage(v), DrawerAfter(v)));
    const chips = [...html.matchAll(/<a class="th-job[^"]*"([^>]*)>/g)];
    expect(chips.length).toBeGreaterThan(0);
    for (const c of chips) expect(c[1]).not.toMatch(/href/);
    expect(css()).toMatch(/\.th-job:not\(\[href\]\)\s*\{[^}]*display:\s*none/);
  });
});

describe("3. a long name wraps inside the panel", () => {
  it("the heading, the sub line and the merge picker rows may shrink and break anywhere", () => {
    const sheet = css();
    expect(sheet).toMatch(/\.th-tth\s*\{[^}]*white-space:\s*normal[^}]*overflow-wrap:\s*anywhere/);
    expect(sheet).toMatch(/\.th-pk\s*>\s*span\s*\{[^}]*min-width:\s*0[^}]*overflow-wrap:\s*anywhere/);
  });
  it("the Customers route loads that sheet after the ported ones", () => {
    const route = readFileSync("app/routes/team-customers.tsx", "utf8");
    expect(route).toMatch(/team-customers-fit\.css\?url/);
    expect(route.indexOf("fitSheet]")).toBeGreaterThan(route.indexOf("drawerSheet"));
  });
});
