import { describe, expect, it } from "vitest";

import { viewerFrom } from "../../app/lib/viewer";
import { localStore } from "../../app/shell/popups/state";
import { NOTICE_LABELS } from "../../app/shell/notice-labels";
import { CHOICES_NONE, CHOICES_UNAVAILABLE, choicesOn, noticeChoiceRows, NO_CHOICES } from "../../app/shell/notice-choices";
import { LIVE_LOCAL, liveValues, SEARCH_IN } from "../../app/shell/popups/live";
import { PopupManager } from "../../app/shell/popups/manager";
import { kindsOn, searchPath, SEARCH_KINDS } from "../../app/shell/search";
import { NO_PEOPLE, viewerRecord } from "../support/viewer-record";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { NOTICE_KINDS } from "../../server/notifications";

// A50b B2: the shell's notice rows are the person's own choices that are on (GET /api/notifications/choices), and its search
// offers only the places the server has a source for.
describe("the notices the shell draws", () => {
  it("is one row for each choice that is on, worded as Settings words it", () => {
    const rows = noticeChoiceRows({ status: "ready", on: ["material_delivery", "quote_decision"] });
    expect(rows).toEqual([{ t: NOTICE_LABELS.material_delivery }, { t: NOTICE_LABELS.quote_decision }]);
  });
  it("reads the answer's kinds that are on, and nothing else", () => {
    expect(choicesOn({ choices: [{ kind: "backup", on: false }, { kind: "disk_space", on: true }, { kind: 3, on: true }] })).toEqual(["disk_space"]);
    expect(choicesOn({})).toBeNull();
    expect(choicesOn(null)).toBeNull();
  });
  it("has no row while unread, an unavailable line when the read failed, and one empty line when none is on", () => {
    expect(noticeChoiceRows(NO_CHOICES)).toEqual([]);
    expect(noticeChoiceRows({ status: "failed" })).toEqual([{ t: CHOICES_UNAVAILABLE }]);
    expect(noticeChoiceRows({ status: "ready", on: [] })).toEqual([{ t: CHOICES_NONE }]);
  });
  it("never draws a kind it has no words for, nor a raw key, and never says none is on while a kind is", () => {
    expect(noticeChoiceRows({ status: "ready", on: ["not_a_kind"] })).toEqual([{ t: CHOICES_UNAVAILABLE }]);
    expect(noticeChoiceRows({ status: "ready", on: ["not_a_kind", "material_delivery"] })).toEqual([{ t: NOTICE_LABELS.material_delivery }]);
  });
  it("can word every kind the registry offers, and its two lines are in both word files", () => {
    for (const k of NOTICE_KINDS) expect(noticeChoiceRows({ status: "ready", on: [k.key] })).toEqual([{ t: k.label }]);
    for (const line of [CHOICES_UNAVAILABLE, CHOICES_NONE]) {
      const key = Object.entries(en as Record<string, string>).find(([, t]) => t === line)?.[0];
      expect(key, line).toMatch(/^app\./);
      expect((es as Record<string, string>)[key!], line).not.toBe(line);
    }
  });
  it("reaches the popup's rows for every seat from the choices, with no list of its own", () => {
    for (const role of ["owner_admin", "estimator"] as const) {
      const v = viewerFrom(viewerRecord({ userId: "u", name: "Pat Example", role, companyName: "Example Roofing" }));
      const values = (choices?: Parameters<typeof noticeChoiceRows>[0]) =>
        liveValues(new PopupManager(localStore()), { viewer: v, query: "", offline: false, keys: true, onKeys: () => undefined, act: NO_PEOPLE, local: LIVE_LOCAL, onLocal: () => undefined, choices });
      expect(values().shNfmRows).toEqual([]);
      expect(values({ status: "ready", on: ["material_delivery"] }).shNfmRows).toEqual([{ t: NOTICE_LABELS.material_delivery }]);
    }
  });
});

describe("the places the shell's search offers", () => {
  it("leave out Messages, which has no source, and keep the other five", () => {
    expect([...SEARCH_IN]).toEqual(["Jobs", "Customers", "Addresses", "Notes", "Documents"]);
    expect(SEARCH_KINDS.map((k) => k.key)).toEqual(["jobs", "customers", "addresses", "notes", "documents"]);
    expect(searchPath("roof", kindsOn({}))).toBe("/api/search?q=roof");
  });
  it("draw five filter chips and no Messages chip", () => {
    const v = viewerFrom(viewerRecord({ userId: "u", name: "Pat Example", role: "owner_admin", companyName: "Example Roofing" }));
    const bag = liveValues(new PopupManager(localStore()), { viewer: v, query: "", offline: false, keys: true, onKeys: () => undefined, act: NO_PEOPLE, local: LIVE_LOCAL, onLocal: () => undefined });
    expect((bag.shFilts as unknown[]).length).toBe(5);
    expect(JSON.stringify(bag.shFilts)).not.toContain("Messages");
  });
});
