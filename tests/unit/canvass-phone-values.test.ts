import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { HeldItem, OutboxItem, StoredDoors } from "../../app/lib/canvass-store";
import { dnkAgeLine, firstOpenDoor, licenceLine, NOT_VISITED_WARNING, nextDoorId, phoneDoors, phoneValues, type PhoneActions, type PhoneInput } from "../../app/pages/canvass/phone/values";
import CanvassPhone from "../../app/ui/generated/Canvass-Phone";
import type { Bag } from "../../app/ui/runtime";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A42c T3: the canvass phone's values builder (app/pages/canvass/phone/values.ts), from invented doors. Pure: no store, no network, no clock but the one passed in.
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-12T20:30:00Z"); // 2:30 pm Central
const id = (n: number) => `0000000${n}-aaaa-bbbb-cccc-dddddddddddd`;

const stored = (over: Partial<StoredDoors> = {}): StoredDoors => ({
  asOf: "2026-12-12T20:14:00Z",
  me: { membershipId: "m1", name: "Test Person", role: "estimator", timeZone: "America/Chicago" },
  licence: { onFile: true, expiresOn: "2027-12-31" },
  doors: [
    { id: id(1), lat: 43.5, lng: -96.7, status: null, dnk: false, address: "100 Elm St" },
    { id: id(2), lat: 43.5001, lng: -96.7001, status: "do_not_knock", dnk: true, address: "102 Elm St" },
    { id: id(3), lat: 43.5002, lng: -96.7002, status: null, dnk: false, address: "104 Elm St" },
    { id: id(4), lat: 43.5003, lng: -96.7003, status: "interested", dnk: false, address: null },
  ],
  dnk: { ids: [id(2), "other"], points: [{ id: id(2), lat: 43.5001, lng: -96.7001 }, { id: "other", lat: 43.51, lng: -96.71 }] },
  ...over,
});
const out = (n: number, status: string, over: Partial<OutboxItem> = {}): OutboxItem => ({
  id: `k${n}`, seq: n, membershipId: "m1", buildingId: id(1), status, dnk: status === "do_not_knock",
  body: JSON.stringify({ kind: "status", status, ...(status === "do_not_knock" ? { dnkReason: "sign_posted" } : {}) }), queuedAt: "2026-12-12T20:20:00Z", attempts: 0, nextTryAt: null, ...over,
});
const heldItem = (over: Partial<HeldItem> = {}): HeldItem => ({ id: "h1", membershipId: "m1", buildingId: id(3), status: "interested", body: "{}", code: "peddler_licence_required", message: "", heldAt: "2026-12-12T20:25:00Z", ...over });

const spies = () => Object.fromEntries(["toggleBan", "tryAgain", "openProfile", "openHelp", "pick", "prev", "next", "record", "openDnk", "setNote", "saveNote", "directions", "leadNow", "askNo", "askYes"].map((n) => [n, vi.fn()])) as unknown as PhoneActions & Record<keyof PhoneActions, ReturnType<typeof vi.fn>>;
const input = (over: Partial<PhoneInput> = {}): PhoneInput => ({
  mounted: true, stored: stored(), read: "ok", online: true, storeOpen: true, outbox: [], held: [], sent: {}, liveAt: null, sending: false, needsSignIn: false, banOpen: false,
  selectedId: null, detail: null, note: "", noteErr: "", leadOffer: new Set(), askId: null, now: NOW, act: spies(), ...over,
});
const pgD = (v: Bag) => v.pgD as Bag;

describe("the keys the board reads", () => {
  it("sets all 38 page keys of the key table, the four re-pin keys and the page frame", () => {
    const v = phoneValues(input());
    for (const k of ["pgLic", "pgLicCls", "pgOn", "pgOff", "pgSyncTog", "pgSyncX", "pgBan", "pgDnkAge", "pgTryAgain", "pgProf", "pgHelpOpen", "pgWho", "pgMeAria", "pgInit", "pgAvStyle", "pgHelpRows", "pgMapAria", "pgMapSt", "pgMapAv", "pgMapStL", "pgMapFp", "pgRingPos", "pgMapCap", "pgCnt", "pgStreet", "pgRows", "pgD", "pgPrev", "pgNext", "pgBackIn", "pgBackSave", "pgNoteIn", "pgNoteSave", "pgDir", "pgLeadNow", "pgAskText", "pgAskNo", "pgAskYes", "pgHeading", "pgMapStreetLabel", "pgOrderHint", "pgTimesHint", "shPageOk", "shPageDenied", "shPermTitle", "shPermText", "shPermLink", "shPermHref"]) expect(v, k).toHaveProperty(k);
    expect(v.pgHeading).toBe("Your doors");
    expect(v.pgMapStreetLabel).toBe("100 Elm St".replace(/^\d+ /, ""));
    expect(v.pgOrderHint).toBe("4 doors in street order. A struck door is Do not knock.");
    expect(v.pgTimesHint).toBe("Times are Central.");
  });
  it("draws the whole board without throwing, with the page's frame and with nothing stored", () => {
    for (const i of [input(), input({ stored: null, read: "loading", mounted: false, now: null }), input({ read: "denied", stored: null }), input({ stored: stored({ doors: [] }) })]) {
      const html = renderToStaticMarkup(createElement("div", null, CanvassPhone({ ...phoneValues(i), shp: {}, shx: {} })));
      expect(html.length).toBeGreaterThan(100);
    }
  });
  it("draws no come-back row, no street geometry, and no lead link", () => {
    const v = phoneValues(input());
    expect(v.pgMapSt).toEqual([]);
    expect(v.pgMapAv).toEqual([]);
    expect(v.pgMapStL).toEqual([]);
    expect(pgD(v).back).toBe(false);
    expect(pgD(v).lead).toBe("");
    expect((v.pgRows as Bag[]).every((r) => r.lead === "")).toBe(true);
  });
});

describe("the first render holds no person", () => {
  it("before mount: no name, no clock text, nothing counted as zero", () => {
    const v = phoneValues(input({ mounted: false, stored: null, read: "loading", now: null }));
    expect(v.pgWho).toBe("unknown");
    expect(v.pgInit).toBe("?");
    expect(v.pgOn).toBe(false);
    expect(v.pgOff).toBe(false);
    expect(v.pgCnt).toEqual({ doors: "unknown", int: "unknown", insp: "unknown" });
    expect(v.pgDnkAge).toBe("Do-not-knock list last updated: unknown.");
    expect(v.pgLic).toBe("Peddler license: unknown");
    expect(v.pgLicCls).toBe("pg-lic");
    expect(pgD(v).label).toBe("Reading your doors…");
  });
});

describe("the signal pills and banner", () => {
  it("Up to date only when online, read, nothing queued or held and the store open", () => {
    expect(phoneValues(input()).pgOn).toBe(true);
    expect(phoneValues(input({ outbox: [out(1, "interested")] })).pgOn).toBe(false);
    expect(phoneValues(input({ held: [heldItem()] })).pgOn).toBe(false);
    expect(phoneValues(input({ read: "unavailable" })).pgOn).toBe(false);
    expect(phoneValues(input({ storeOpen: false })).pgOn).toBe(false);
    const q = phoneValues(input({ outbox: [out(1, "interested")] }));
    expect(q.pgOff).toBe(false); // online with queued items: neither pill
  });
  it("offline draws the Offline pill; the banner needs it expanded and a store that opened", () => {
    expect(phoneValues(input({ online: false })).pgOff).toBe(true);
    expect(phoneValues(input({ online: false })).pgBan).toBe(false);
    expect(phoneValues(input({ online: false, banOpen: true })).pgBan).toBe(true);
    expect(phoneValues(input({ online: false, banOpen: true, storeOpen: false })).pgBan).toBe(false);
    expect(phoneValues(input({ online: false, banOpen: true })).pgSyncX).toBe("true");
  });
  it("the Do-not-knock list age reads the stored time in the company's zone, with the day when it is not today", () => {
    expect(dnkAgeLine("2026-12-12T20:14:00Z", "America/Chicago", NOW)).toBe("Do-not-knock list last updated 2:14 pm.");
    expect(dnkAgeLine("2026-12-10T20:14:00Z", "America/Chicago", NOW)).toMatch(/^Do-not-knock list last updated Dec 10, 2:14 pm\.$/);
    expect(dnkAgeLine(undefined, "America/Chicago", NOW)).toBe("Do-not-knock list last updated: unknown.");
    expect(dnkAgeLine("2026-12-12T20:14:00Z", "America/Chicago", null)).toBe("Do-not-knock list last updated: unknown.");
  });
});

describe("the licence line", () => {
  it("reads on file, none, ended and unknown", () => {
    expect(licenceLine({ onFile: true, expiresOn: "2027-12-31" }, "America/Chicago", NOW)).toMatchObject({ text: "License on file through Dec 31", cls: "pg-lic", onFile: true });
    expect(licenceLine({ onFile: false, expiresOn: null }, "America/Chicago", NOW)).toMatchObject({ text: "No peddler license on file", cls: "pg-lic is-none", onFile: false });
    expect(licenceLine({ onFile: true, expiresOn: "2026-12-01" }, "America/Chicago", NOW)).toMatchObject({ text: "Peddler license ended Dec 1", onFile: false });
    expect(licenceLine(null, undefined, NOW)).toMatchObject({ text: "Peddler license: unknown", cls: "pg-lic", onFile: null });
  });
  it("a knock result with no licence on file is still offered and the line says the server checks it", () => {
    const v = phoneValues(input({ stored: stored({ licence: { onFile: false, expiresOn: null } }) }));
    const tiles = pgD(v).tiles as Bag[];
    expect(tiles.filter((t) => t.label !== "Not visited").every((t) => t.off === false)).toBe(true);
    expect((pgD(v).why as Array<{ t: string }>).some((w) => /server checks your license when it arrives/.test(w.t))).toBe(true);
  });
});

describe("Not visited over a recorded door (Gates 3)", () => {
  it("is offered, calls record, and shows the warning only after the first tap", () => {
    const i = input({ selectedId: id(4) });
    const nv = (pgD(phoneValues(i)).tiles as Bag[]).find((t) => t.label === "Not visited")!;
    expect(nv.off).toBe(false);
    (nv.go as () => void)();
    expect(i.act.record).toHaveBeenCalledWith(id(4), "not_visited");
    const lines = (v: Bag) => (pgD(v).why as Array<{ t: string }>).map((w) => w.t);
    expect(lines(phoneValues(i))).not.toContain(NOT_VISITED_WARNING);
    expect(lines(phoneValues(input({ selectedId: id(4), nvAsk: id(4) })))).toContain(NOT_VISITED_WARNING);
    expect(lines(phoneValues(input({ selectedId: id(4), nvAsk: id(1) })))).not.toContain(NOT_VISITED_WARNING);
  });
});

describe("the walk", () => {
  it("a Do-not-knock door stays in the list, struck, and Next door skips it", () => {
    const doors = phoneDoors(stored(), [], [], {}, false, null);
    const v = phoneValues(input());
    const rows = v.pgRows as Bag[];
    expect(rows).toHaveLength(4);
    expect(rows[1]!.cls).toContain("is-dnk");
    expect(nextDoorId(doors, id(1))).toBe(id(3));
    expect(nextDoorId(doors, id(4))).toBeNull();
    expect(firstOpenDoor(doors)).toBe(id(1));
  });
  it("a Do not knock queued on this phone strikes the door at once, with its reason, and the tiles go", () => {
    const v = phoneValues(input({ outbox: [out(1, "do_not_knock")], selectedId: id(1) }));
    expect((v.pgRows as Bag[])[0]!.cls).toContain("is-dnk");
    expect(pgD(v)).toMatchObject({ dnk: true, dnkWhy: "Reason: Sign posted.", tilesOn: false });
    expect((v.pgRows as Bag[])[0]!.sub).toBe(`${id(1).slice(0, 8)} · Do not knock · On this phone`);
  });
  it("the first and last arrows follow the list; at the end the next arrow is off", () => {
    expect(pgD(phoneValues(input({ selectedId: id(1) }))).first).toBe(true);
    expect(pgD(phoneValues(input({ selectedId: id(4) }))).last).toBe(true);
    expect(pgD(phoneValues(input({ selectedId: id(3) }))).last).toBe(false);
  });
  it("a door with no address reads near its point, and the map label says Address unknown", () => {
    const v = phoneValues(input({ selectedId: id(4) }));
    expect(pgD(v).label).toBe("Residential building near 43.500, -96.700");
    expect(v.pgMapStreetLabel).toBe("Address unknown");
  });
  it("a result tile calls record; the Do not knock tile asks its reason; a refused or absent store turns the tiles off", () => {
    const i = input({ selectedId: id(1) });
    const tiles = pgD(phoneValues(i)).tiles as Bag[];
    expect(tiles).toHaveLength(7);
    (tiles[3]!.go as () => void)();
    expect(i.act.record).toHaveBeenCalledWith(id(1), "interested");
    (tiles[5]!.go as () => void)();
    expect(i.act.openDnk).toHaveBeenCalledWith(id(1));
    expect((pgD(phoneValues(input({ storeOpen: false }))).tiles as Bag[]).every((t) => t.off === true)).toBe(true);
  });
});

describe("held, others waiting and sign in", () => {
  it("a held result shows its reason words, says it was not counted, and does not count", () => {
    const v = phoneValues(input({ held: [heldItem()], selectedId: id(3) }));
    expect(pgD(v)).toMatchObject({ held: true, heldLine: "Held: no peddler license on file when it arrived. Interested was not counted." });
    expect(v.pgCnt).toMatchObject({ int: "unknown" }); // the stored Interested door has no known time; the held one is not laid over
    const row = (v.pgRows as Bag[])[2]!;
    expect(row.sub).toContain("Held");
  });
  it("only the signed-in member's items are drawn; another member's wait and the page says so", () => {
    const v = phoneValues(input({ outbox: [out(1, "interested", { membershipId: "m9" })], held: [heldItem({ membershipId: "m9" })], selectedId: id(1) }));
    expect((v.pgRows as Bag[])[0]!.sub).not.toContain("On this phone");
    expect(pgD(v).held).toBe(false);
    expect((pgD(v).why as Array<{ t: string }>).some((w) => w.t === "Results saved by another person on this phone wait for them to sign in.")).toBe(true);
  });
  it("a sign-in is asked for, with the results kept", () => {
    expect((pgD(phoneValues(input({ needsSignIn: true, selectedId: id(1) }))).why as Array<{ t: string }>).some((w) => /Sign in again/.test(w.t))).toBe(true);
    const v = phoneValues(input({ stored: null, read: "signin" }));
    expect(v).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: "Sign in to see your doors", shPermHref: "/sign-in?next=%2Fcanvass%2Fphone" });
  });
  it("403 is not offered: a short canvassers-only state", () => {
    const v = phoneValues(input({ stored: null, read: "denied" }));
    expect(v).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: "This page is for canvassers" });
  });
});

describe("counts and the note", () => {
  it("counts Interested and Inspection booked recorded today, queued results included; unknown when the phone has no time", () => {
    const live = { [id(4)]: "2026-12-12T15:00:00Z" };
    const v = phoneValues(input({ liveAt: live, outbox: [out(1, "inspection_booked")] }));
    expect(v.pgCnt).toEqual({ doors: "4", int: "1", insp: "1" });
    expect(phoneValues(input({ liveAt: { [id(4)]: "2026-12-10T15:00:00Z" } })).pgCnt).toMatchObject({ int: "0" });
    expect(phoneValues(input({ liveAt: null })).pgCnt).toMatchObject({ int: "unknown" });
  });
  it("a note needs a signal: the save does nothing offline, and a typed draft is passed on", () => {
    const i = input({ online: false, selectedId: id(1) });
    const v = phoneValues(i);
    (v.pgNoteSave as () => void)();
    expect(i.act.saveNote).not.toHaveBeenCalled();
    (v.pgNoteIn as (e: unknown) => void)({ target: { value: "Dog in the yard" } });
    expect(i.act.setNote).toHaveBeenCalledWith("Dog in the yard");
    const j = input({ selectedId: id(1) });
    (phoneValues(j).pgNoteSave as () => void)();
    expect(j.act.saveNote).toHaveBeenCalledWith(id(1));
  });
  it("the help rows say what is true: notes wait on the screen and are lost when the page closes", () => {
    const rows = phoneValues(input()).pgHelpRows as Array<{ what: string; how: string }>;
    expect(rows).toHaveLength(7);
    expect(rows.find((r) => r.what === "A note you type")!.how).toBe("Waits on this screen until you have a signal. It is lost if you close the page.");
    expect(rows.find((r) => r.what === "Inspection booked")!.how).not.toMatch(/New lead sheet/);
  });
  it("Inspection booked offers a lead only online, once, and the question names the building", () => {
    const i = input({ outbox: [out(1, "inspection_booked")], leadOffer: new Set([id(1)]), selectedId: id(1), askId: id(1) });
    expect(pgD(phoneValues(i)).leadNow).toBe(true);
    expect(pgD(phoneValues({ ...i, online: false })).leadNow).toBe(false);
    expect(phoneValues(i).pgAskText).toBe(`${id(1).slice(0, 8)} is recorded as Inspection booked. Start a lead opens the map at this building.`);
  });
});

describe("what the page never holds", () => {
  it("the builder reads only the store's allow-listed keys: no owner, mailing, contractor, phone or email", () => {
    const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const src = ["values.ts", "CanvassPhonePage.tsx", "client.ts"].map((f) => code(`app/pages/canvass/phone/${f}`)).join("\n");
    expect(src).not.toMatch(/\.(owner\w*|mailing\w*|contractor\w*|email|phone)\b/i);
    expect(read("app/pages/canvass/phone/CanvassPhonePage.tsx")).not.toMatch(/localStorage|sessionStorage/);
  });
  it("a note draft is never written to the store", () => {
    expect(read("app/lib/canvass-store.ts")).not.toMatch(/\bnote\b/i);
  });
});

describe("words: every fixed sentence the page builds has an English and a Spanish row", () => {
  it("finds a row for each S(...) literal", () => {
    const vals = new Set(Object.values(en));
    const esVals = new Set(Object.values(es));
    const src = read("app/pages/canvass/phone/values.ts") + read("app/pages/canvass/phone/CanvassPhonePage.tsx");
    const lits = [...src.matchAll(/\bS\("((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!.replace(/\\"/g, '"'));
    expect(lits.length).toBeGreaterThan(40);
    for (const t of lits) expect(vals.has(t), t).toBe(true);
    const keys = Object.keys(en).filter((k) => k.startsWith("app.phone-"));
    expect(keys.length).toBeGreaterThan(40);
    for (const k of keys) expect(esVals.has((es as Record<string, string>)[k]!), k).toBe(true);
  });
});
