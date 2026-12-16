import { describe, expect, it, vi } from "vitest";

import { CANVASS_ORDER, type BuildingCanvassBody, type CanvassLoad, type CanvassStatus } from "../../app/pages/canvass/types";
import type { DrawerBody } from "../../app/pages/maps/types";
import { dayWords, directionsUrl, dnkBag, drawerBag, leadTarget, mayRecord, noteProblem, whenWords, type DrawerActions, type DrawerIn } from "../../app/pages/shared/building-drawer";

const ID = "3f2b8a52-6d2c-4a55-9f0e-0a1b2c3d4e5f";
const WORDS: Record<CanvassStatus, string> = { not_visited: "Not visited", no_answer: "No answer", not_interested: "Not interested", interested: "Interested", inspection_booked: "Inspection booked", do_not_knock: "Do not knock", come_back: "Come back" };

const body = (o: Partial<BuildingCanvassBody> = {}, manage = false, onFile = true): BuildingCanvassBody => ({
  buildingId: ID, gone: false, status: null, statusWords: "Not visited", statusAt: null, dnkReason: null, dnkReasonWords: null, assignedTo: null, assignedName: null, history: [],
  directions: { apple: "https://maps.apple.com/?daddr=43.5,-96.7", google: "https://www.google.com/maps/dir/?api=1&destination=43.5,-96.7" },
  me: { licence: { onFile, number: onFile ? "PL-1" : null, expiresOn: null }, canManage: manage },
  canvassers: manage ? [{ id: "m1", name: "Pat Example", role: "estimator" }] : [],
  statuses: CANVASS_ORDER.map((id) => ({ id, words: WORDS[id], wordsKey: `k.${id}`, countsAsKnock: id !== "not_visited" && id !== "do_not_knock", needsLicence: !["not_visited", "do_not_knock"].includes(id), locksBuilding: id === "do_not_knock", offersLead: id === "interested" })),
  dnkReasons: [{ id: "sign_posted", words: "Sign posted", wordsKey: "a" }, { id: "asked_not_to_return", words: "Asked not to return", wordsKey: "b" }],
  words: { notALead: "Not a lead.", doNotKnock: "", licence: "", noContacts: "", selection: "" },
  ...o,
});
const drawer = (o: Partial<DrawerBody> = {}): DrawerBody => ({
  building: { id: ID, source: "usa", sourceId: "s", buildId: null, occupancy: "Residential", primaryUse: "Single Family Dwelling", secondaryUse: null, residential: true, sqFeet: 1840, validation: null, imageDate: "2025-05-03", productionDate: null, release: "r", goneAt: null, lat: 43.5, lng: -96.7, words: { use: "Single family", classCheck: "", size: "" }, credit: "Building locations: Microsoft" },
  properties: [], pinDistance: "unknown", watched: null, jobs: [],
  owner: { line: "Owner on record: Sample Owner", occupiedLine: "Owner occupied" },
  parcel: { count: 1, parcelId: "p", address: "100 Example St" },
  history: { state: "no_record", message: null, address: null, permits: [], flaggedOutsideExtent: 0, label: "inferred", words: "", roofAge: null, roofAgeLine: "Roof age (inferred): unknown, no permit", cityDataAsOfText: "City data as of Dec 8, 2026", credit: "City of Sioux Falls" },
  storm: { evidence: "reported", withinKm: 3, from: null, to: null, coverage: { start: null, end: null }, coverageLine: "Reports since 2020; radar since Oct 14, 2020.", count: 0, days: [], emptyText: "No storm report within 3 km.", credit: "NOAA" },
  actions: [],
  ...o,
});
const ok = <T,>(data: T): CanvassLoad<T> => ({ status: "ok", data });

function acts(): DrawerActions & { [k in keyof DrawerActions]: ReturnType<typeof vi.fn> } {
  return { record: vi.fn(), openDnk: vi.fn(), setNote: vi.fn(), saveNote: vi.fn(), noteError: vi.fn(), assign: vi.fn(), lead: vi.fn(), directions: vi.fn() } as never;
}
const input = (o: Partial<DrawerIn> = {}): DrawerIn => ({ buildingId: ID, role: "owner_admin", timeZone: "America/Chicago", canvass: ok(body({}, true)), drawer: ok(drawer()), row: null, note: "", noteErr: "", busy: false, act: acts(), ...o });
const bd = (i: DrawerIn) => drawerBag(i).kitBd as Record<string, any>;

describe("P-101: the building and the holes the shell left", () => {
  it("fills the six holes from live data: address, class, imagery, radar, assigner words, the not-a-lead line", () => {
    const v = drawerBag(input());
    expect(v.kitOn).toEqual({ P101: true });
    expect(drawerBag(input())).toMatchObject({ kitPh: { back: "" }, kitStaleLine: "This changed since you opened it.", kitTx: { setsThis: "The Owner sets this." } }); // Owner 11: no sample date or person
    expect(v.kitBdAddrLine).toBe("100 Example St (City parcel)");
    expect(v.kitBdClass).toBe("Single family");
    expect(v.kitBdImagery).toBe("May 3, 2025");
    expect(v.kitBdRadarLine).toBe("Reports since 2020; radar since Oct 14, 2020.");
    expect(v.kitBdAssignWho).toBe(". The Owner or an Admin assigns buildings.");
    expect(v.kitBdNoAddr).toMatch(/^Not a lead\. No address in the index/);
    expect(v.kitBdNoAddr).toMatch(/incomplete/);
  });
  it("an unread drawer answer reads unknown, never a sample or none", () => {
    for (const d of [{ status: "loading" }, { status: "unavailable" }, { status: "denied" }] as CanvassLoad<DrawerBody>[]) {
      const v = drawerBag(input({ drawer: d, row: null }));
      expect(v.kitBdAddrLine).toBe("unknown");
      expect(v.kitBdClass).toBe("unknown");
      expect(v.kitBdImagery).toBe("unknown");
      expect(v.kitBdRadarLine).toMatch(/unknown/);
      expect((v.kitBd as Record<string, unknown>).age).toBe("Roof age (inferred): unknown");
      expect((v.kitBd as Record<string, unknown>).ownerOn).toBe(false);
      expect((v.kitBd as { storms: Array<{ t: string }> }).storms[0]!.t).toMatch(/unknown/);
    }
    expect(bd(input({ drawer: { status: "unavailable" } })).props).toBe("Your properties here: unknown.");
  });
  it("no person's name is in a fixed sentence", () => {
    const text = JSON.stringify(drawerBag(input({ canvass: { status: "loading" }, drawer: { status: "loading" } })), (_k, x) => (typeof x === "function" ? undefined : x));
    expect(text).not.toMatch(/Carson|Eli|Gabe|Allen|Lindgren/);
  });
  it("the label and footprint come from the answer; an unknown size is unknown", () => {
    expect(bd(input()).label).toBe("Single Family Dwelling near 43.500, -96.700");
    expect(bd(input()).foot).toBe("1,840");
    expect(bd(input({ drawer: ok(drawer({ building: { ...drawer().building, sqFeet: null } })) })).foot).toBe("unknown");
    expect(bd(input()).id).toBe("3f2b8a52");
  });
  it("the storm lines are the drawer's words; an empty list says the server's empty text", () => {
    const d = drawer();
    d.storm!.days = [{ day: "2026-07-10", hail: 1, wind: 0, tornado: 0, largestHailIn: 1.25, hailSizeUnknown: 0, preliminary: false, words: "Jul 10, 2026: hail 1.25 in" }];
    expect(bd(input({ drawer: ok(d) })).storms).toEqual([{ t: "Jul 10, 2026: hail 1.25 in" }]);
    expect(bd(input()).storms).toEqual([{ t: "No storm report within 3 km." }]);
  });
});

describe("P-101: the owner line, only as the A41 drawer gives it for the role", () => {
  it("shows what the answer gives, without its own prefix twice", () => {
    const k = bd(input());
    expect(k.ownerOn).toBe(true);
    expect(k.owner).toBe("Sample Owner");
    expect(k.occ).toBe("Owner occupied");
  });
  it("the General contractor's answer has no owner key: nothing is drawn, and a stray owner would still not be", () => {
    const d = drawer();
    delete d.owner;
    delete d.parcel;
    delete d.history;
    const k = bd(input({ role: "general_contractor", drawer: ok(d), canvass: ok(body()) }));
    expect(k.ownerOn).toBe(false);
    expect(drawerBag(input({ role: "general_contractor", drawer: ok(d) })).kitBdAddrLine).toBe("unknown");
    expect(bd(input({ role: "general_contractor", drawer: ok(drawer()) })).ownerOn).toBe(false);
  });
  it("an allowed role with no parcel at the building still gets the line, as unknown: the answer's owner key is present (never inferred from absence)", () => {
    const d = drawer({ parcel: { count: 0, parcelId: null, address: null }, owner: { line: "Owner on record: unknown", occupiedLine: null } });
    for (const role of ["owner_admin", "project_manager", "estimator"]) {
      const k = bd(input({ role, drawer: ok(d) }));
      expect(k.ownerOn, role).toBe(true);
      expect(k.owner, role).toBe("unknown");
    }
  });
  it("an owner line that is unknown stays unknown", () => {
    const d = drawer({ owner: { line: "Owner on record: unknown", occupiedLine: null } });
    const k = bd(input({ drawer: ok(d) }));
    expect(k.owner).toBe("unknown");
    expect(k.occ).toBe("occupancy unknown");
  });
  it("the mailing line and the contractor are not drawn unless the answer carries them", () => {
    const d = drawer({ owner: { line: "Owner on record: X", occupiedLine: null, mailingLine: "Mailing: 1 Elsewhere" }, history: { ...drawer().history!, state: "permits", permits: [{ record: "R-1", descriptionQuoted: "Re-roof", flags: [], datesRoof: true }] } });
    const k = bd(input({ drawer: ok(d) }));
    expect(JSON.stringify(k)).not.toMatch(/Elsewhere/);
    expect(k.permits[0].contractor).toBe("");
    const owner = drawer({ history: { ...drawer().history!, state: "permits", permits: [{ record: "R-1", descriptionQuoted: "Re-roof", flags: [], datesRoof: true, contractorName: "Acme Roofing" } as never] } });
    expect(bd(input({ drawer: ok(owner) })).permits[0].contractor).toBe("Contractor on the permit: Acme Roofing");
    expect(k.permits[0].canTag).toBe(false);
  });
  it("the City data line carries as-of and the credit", () => {
    expect(bd(input()).cityLine).toBe("City data as of Dec 8, 2026 · City of Sioux Falls. Roof age is inferred and never printed on a customer paper.");
    const none = bd(input({ drawer: { status: "unavailable" } })).cityLine;
    expect(none).toMatch(/City data as of: unknown\./);
  });
});

describe("P-101: the door record and who may change it", () => {
  it("Owner, Sales and the Project manager get seven tiles and a note box; the General contractor gets neither", () => {
    for (const role of ["owner_admin", "estimator", "project_manager"]) {
      const k = bd(input({ role }));
      expect(k.tilesOn).toBe(true);
      expect(k.tiles.map((t: { label: string }) => t.label)).toEqual(CANVASS_ORDER.map((s) => WORDS[s]));
      expect(k.write).toBe(true);
    }
    const gc = bd(input({ role: "general_contractor" }));
    expect(gc.tilesOn).toBe(false);
    expect(gc.tiles).toEqual([]);
    expect(gc.write).toBe(false);
    expect(gc.canAssign).toBe(false);
    expect(mayRecord("general_contractor")).toBe(false);
    expect(mayRecord(undefined)).toBe(false);
  });
  it("the tiles follow the licence and the current result", () => {
    const k = bd(input({ role: "estimator", canvass: ok(body({ status: "interested", statusWords: "Interested" }, false, false)) }));
    const by = Object.fromEntries(k.tiles.map((t: { label: string }) => [t.label, t]));
    // Legal 1 part 3 and gates 3: no tile is off for a rule (no licence, or Not visited over a result); sending one asks to acknowledge.
    expect(by["Not visited"].off).toBe(false);
    expect(by["Come back"].off).toBe(false);
    expect(by["Do not knock"].off).toBe(false);
    expect(by["Interested"]).toMatchObject({ pressed: "true", off: false });
    expect(by["Do not knock"]).toMatchObject({ id: "kit-dnk-b", popup: "dialog" });
    expect(by["Do not knock"].dot).toBe("kit-dot kit-s5");
    expect(k.why.map((w: { t: string }) => w.t)).toEqual(["A door result needs your peddler license on file."]);
    expect(bd({ ...input({ role: "estimator" }), nvWarn: "This door already has a result." }).why.map((w: { t: string }) => w.t)).toContain("This door already has a result. Tap Not visited again to Acknowledge.");
  });
  it("a tile records its own result once; Do not knock opens the reason sheet instead; a busy write turns every tile off", () => {
    const i = input({ role: "estimator" });
    const k = bd(i);
    k.tiles.find((t: { label: string }) => t.label === "Come back").go();
    expect(i.act.record).toHaveBeenCalledWith("come_back");
    k.tiles.find((t: { label: string }) => t.label === "Do not knock").go();
    expect(i.act.openDnk).toHaveBeenCalledTimes(1);
    expect(i.act.record).toHaveBeenCalledTimes(1);
    const busy = input({ role: "estimator", busy: true });
    bd(busy).tiles.find((t: { label: string }) => t.label === "Interested").go();
    expect(busy.act.record).not.toHaveBeenCalled();
  });
  it("Do not knock locks the building with its reason; the General contractor is not told of it", () => {
    const locked = body({ status: "do_not_knock", statusWords: "Do not knock", dnkReason: "sign_posted", dnkReasonWords: "Sign posted", history: [{ id: "e1", kind: "status", status: "do_not_knock", statusWords: "Do not knock", dnkReason: "sign_posted", dnkReasonWords: "Sign posted", note: null, assignedTo: null, assignedName: null, by: "Pat Example", at: "2026-12-10T18:00:00Z" }, { id: "e0", kind: "note", status: null, statusWords: null, dnkReason: null, dnkReasonWords: null, note: "Gate sticks", assignedTo: null, assignedName: null, by: "Pat Example", at: "2026-12-10T17:00:00Z" }] }, true);
    const k = bd(input({ canvass: ok(locked) }));
    expect(k.dnk).toBe(true);
    expect(k.dnkWhy).toBe("Reason: Sign posted.");
    expect(k.tilesOn).toBe(false);
    expect(k.write).toBe(false);
    expect(k.hist[0].t).toBe("Do not knock (Sign posted) · Pat Example · Dec 10, 12:00 PM");
    const old = bd(input({ canvass: ok(body({ status: "do_not_knock", statusWords: "Do not knock" })) }));
    expect(old.dnkWhy).toBe("Reason: reason not recorded.");
    const gc = bd(input({ role: "general_contractor", canvass: ok(locked) }));
    expect(gc.dnk).toBe(false);
    expect(gc.chip).toBe("");
    expect(gc.hist).toEqual([{ t: "Note: Gate sticks · Pat Example · Dec 10, 11:00 AM" }]);
  });
  it("the chip and history say what the record holds; an unread record is unknown, not 'not visited'", () => {
    const k = bd(input({ canvass: ok(body({ status: "interested", statusWords: "Interested", statusAt: "2026-12-10T18:00:00Z", assignedTo: "m1", assignedName: "Pat Example" }, true)) }));
    expect(k.chip).toBe("Interested · Dec 10, 12:00 PM · assigned to Pat Example");
    expect(bd(input({ canvass: ok(body()) })).hist).toEqual([{ t: "No door result yet." }]);
    expect(bd(input({ canvass: { status: "unavailable" } })).chip).toMatch(/unknown/);
    expect(bd(input({ canvass: { status: "unavailable" } })).tilesOn).toBe(false);
    expect(bd(input({ canvass: { status: "unavailable" } })).histOn).toBe(false);
    expect(bd(input({ canvass: { status: "denied" } })).chip).toMatch(/not available/);
    expect(bd(input({ canvass: { status: "loading" } })).chip).toMatch(/Reading/);
  });
  it("only the Owner or an Admin assigns, from the people the server lists; others read who is assigned", () => {
    const i = input({ canvass: ok(body({ assignedTo: "gone", assignedName: "Old Member" }, true)) });
    const k = bd(i);
    expect(k.canAssign).toBe(true);
    expect(k.noAssign).toBe(false);
    expect(k.assignOpts).toEqual([{ v: "", label: "Nobody" }, { v: "m1", label: "Pat Example" }, { v: "gone", label: "Old Member · access ended" }]);
    const v = drawerBag(i) as { kitBdAssign: (e: unknown) => void };
    v.kitBdAssign({ target: { value: "m1" } });
    v.kitBdAssign({ target: { value: "" } });
    expect((i.act.assign as ReturnType<typeof vi.fn>).mock.calls).toEqual([["m1"], [null]]);
    const pm = bd(input({ role: "project_manager", canvass: ok(body({ assignedTo: "m1", assignedName: "Pat Example" })) }));
    expect(pm).toMatchObject({ canAssign: false, noAssign: true, assignName: "Pat Example" });
    const pmI = input({ role: "project_manager" });
    (drawerBag(pmI) as { kitBdAssign: (e: unknown) => void }).kitBdAssign({ target: { value: "m1" } });
    expect(pmI.act.assign).not.toHaveBeenCalled();
    expect(bd(input({ canvass: ok(body()) })).assignName).toBe("nobody");
  });
  it("the note is checked before it is sent", () => {
    expect(noteProblem("  ")).toBe("Write the note first.");
    expect(noteProblem("call 605-555-0100")).toMatch(/phone or email/);
    expect(noteProblem("a@b.c")).toMatch(/phone or email/);
    expect(noteProblem("Fence gate sticks.")).toBe("");
    const i = input({ note: "  call me@x.co " });
    (drawerBag(i) as { kitBdNote: () => void }).kitBdNote();
    expect(i.act.noteError).toHaveBeenCalledWith(expect.stringMatching(/phone or email/));
    expect(i.act.saveNote).not.toHaveBeenCalled();
    const good = input({ note: "  Gate sticks. " });
    (drawerBag(good) as { kitBdNote: () => void }).kitBdNote();
    expect(good.act.saveNote).toHaveBeenCalledWith("Gate sticks.");
    expect(drawerBag(input({ note: "x", noteErr: "bad" })).kitErr).toMatchObject({ note: "bad" });
  });
});

describe("P-101: Lead, directions and no contact action", () => {
  it("Start a lead opens New lead on the same page, with the building, its point and the City site address, keeping the page's hash; only for the roles that create leads and with no property here", () => {
    const at = { lat: 43.5, lng: -96.7 };
    expect(leadTarget({ pathname: "/canvass", hash: `#building=${ID}` }, ID, at, "4812 S Example Ave")).toBe(
      `/canvass?new=lead&building=${ID}&lat=43.5&lng=-96.7&address=4812+S+Example+Ave#building=${ID}`,
    );
    expect(leadTarget({ pathname: "/maps", hash: "" }, ID, at, null)).toBe(`/maps?new=lead&building=${ID}&lat=43.5&lng=-96.7`);
    expect(leadTarget({ pathname: "/maps", hash: "" }, ID, null, "  ")).toBe(`/maps?new=lead&building=${ID}`);
    expect(leadTarget({ pathname: "/maps", hash: "" }, ID, at, null)).not.toMatch(/\/map\?|owner/i);
    expect(bd(input({ role: "estimator" })).canLead).toBe(true);
    expect(bd(input({ role: "general_contractor" })).canLead).toBe(false);
    const has = drawer({ properties: [{ id: "p1", addressLine: "9 Elm St", match: "linked", matchWords: "", openProjects: 0, pinDistanceM: null, pinDistanceWords: "" }] });
    const k = bd(input({ drawer: ok(has) }));
    expect(k.canLead).toBe(false);
    expect(k.hasProp).toBe(true);
    expect(k.propHref).toBe("/properties/p1");
    expect(k.props).toBe("Your properties here: 9 Elm St.");
    const i = input();
    (drawerBag(i) as { kitBdLead: () => void }).kitBdLead();
    expect(i.act.lead).toHaveBeenCalledTimes(1);
  });
  it("Directions hands the server's links to the page; with the record unread, the same links are made from the point", () => {
    const i = input();
    (drawerBag(i) as { kitBdDir: () => void }).kitBdDir();
    expect(i.act.directions).toHaveBeenCalledWith(body().directions);
    const j = input({ canvass: { status: "unavailable" } });
    (drawerBag(j) as { kitBdDir: () => void }).kitBdDir();
    expect((j.act.directions as ReturnType<typeof vi.fn>).mock.calls[0]![0].google).toBe("https://www.google.com/maps/dir/?api=1&destination=43.500000,-96.700000");
    expect(directionsUrl(body().directions, "Mozilla/5.0 (iPhone; CPU iPhone OS 17)")).toMatch(/maps\.apple\.com/);
    expect(directionsUrl(body().directions, "Mozilla/5.0 (Linux; Android 14)")).toMatch(/google\.com/);
  });
  it("no key opens a phone, text or mail link", () => {
    const text = JSON.stringify(drawerBag(input({ canvass: ok(body({}, true)) })), (_k, x) => (typeof x === "function" ? undefined : x));
    expect(text).not.toMatch(/tel:|sms:|mailto:/);
  });
});

describe("P-100: Do not knock with its two reasons", () => {
  const din = (o: Partial<Parameters<typeof dnkBag>[0]> = {}) => ({
    buildingId: ID, role: "estimator", already: false, reasons: body().dnkReasons, chosen: null, err: "", busy: false, label: "Single Family Dwelling near 43.500, -96.700",
    pick: vi.fn(), save: vi.fn(), fail: vi.fn(), ...o,
  });
  it("opens the sheet's own keys with the server's two reasons", () => {
    const v = dnkBag(din());
    expect(v).toMatchObject({ kitSheetS: true, kitSheetId: "P-100", kitSheetTitle: "Mark do not knock?", kitSheetW: "width:400px", kitCloseAria: "Close do not knock", kitOn: { P100: true }, kitOffline: false });
    const dk = v.kitDk as { whys: Array<{ label: string; pressed: string }>; id: string; off: boolean };
    expect(dk.whys.map((w) => w.label)).toEqual(["Sign posted", "Asked not to return"]);
    expect(dk.id).toBe("3f2b8a52");
    expect(dk.off).toBe(false);
  });
  it("Mark do not knock without a reason says so and sends nothing; with one it saves that reason once", () => {
    const i = din();
    (dnkBag(i) as { kitDkGo: () => void }).kitDkGo();
    expect(i.fail).toHaveBeenCalledWith("Pick why: Sign posted or Asked not to return.");
    expect(i.save).not.toHaveBeenCalled();
    const j = din({ chosen: "asked_not_to_return" });
    (dnkBag(j) as { kitDkGo: () => void }).kitDkGo();
    expect(j.save).toHaveBeenCalledWith("asked_not_to_return");
    const pick = (dnkBag(j).kitDk as { whys: Array<{ pick: () => void; pressed: string }> }).whys;
    expect(pick.map((w) => w.pressed)).toEqual(["false", "true"]);
    pick[0]!.pick();
    expect(j.pick).toHaveBeenCalledWith("sign_posted");
  });
  it("with noReason set (Gates 3), the first press warns and arms, and the second saves with no reason", () => {
    const noReason = { warned: false, text: "No reason was chosen.", arm: vi.fn(), save: vi.fn() };
    const i = din({ noReason });
    (dnkBag(i) as { kitDkGo: () => void }).kitDkGo();
    expect(i.fail).toHaveBeenCalledWith("No reason was chosen.");
    expect(noReason.arm).toHaveBeenCalledOnce();
    expect(noReason.save).not.toHaveBeenCalled();
    (dnkBag(din({ noReason: { ...noReason, warned: true } })) as { kitDkGo: () => void }).kitDkGo();
    expect(noReason.save).toHaveBeenCalledOnce();
    expect(i.save).not.toHaveBeenCalled();
  });
  it("is off for a role that only reads, for a building already Do not knock, and while a write is out", () => {
    for (const o of [{ role: "general_contractor" }, { already: true }, { busy: true }]) {
      const i = din({ ...o, chosen: "sign_posted" });
      const v = dnkBag(i) as { kitDkGo: () => void; kitDk: { off: boolean } };
      expect(v.kitDk.off).toBe(true);
      v.kitDkGo();
      expect(i.save).not.toHaveBeenCalled();
    }
    expect((dnkBag(din({ already: true })).kitDk as { already: boolean }).already).toBe(true);
    expect(dnkBag(din({ err: "Pick why" })).kitErr).toEqual({ dnkWhy: "Pick why" });
  });
});

describe("words for dates", () => {
  it("a calendar day has no zone shift; an instant reads in the company's zone; an unreadable one says so", () => {
    expect(dayWords("2025-05-03")).toBe("May 3, 2025");
    expect(dayWords("2025-05-03T00:00:00Z")).toBe("May 3, 2025");
    expect(dayWords(null)).toBe("unknown");
    expect(dayWords("spring 2025")).toBe("spring 2025");
    expect(whenWords("2026-12-10T18:00:00Z", "America/Chicago")).toBe("Dec 10, 12:00 PM");
    expect(whenWords("2026-12-10T18:00:00Z", "Not/AZone")).toBe("Dec 10, 12:00 PM");
    expect(whenWords("garbage", "America/Chicago")).toBe("unknown time");
    expect(whenWords(null, "America/Chicago")).toBe("unknown time");
  });
});
