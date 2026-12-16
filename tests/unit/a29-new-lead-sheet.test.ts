import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { blankLead, checkDuplicates, dupQuery, errorsOf, jobHref, leadBody, leadSession, leadValues, parseDue, prefillOf, readDuplicates, type LeadForm } from "../../app/shell/lead-sheets/new-lead";
import { LEAD_SOURCES } from "@rooftec/domain";
import type { Place } from "../../app/shell/lead-sheets/place";
import { Sheets } from "../../app/ui/generated/_shell/Sheets";
import { wordKey } from "../../app/shell/lead-sheets/words";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A29 T5: the New lead sheet (P-15) and its duplicate card (P-16). Calls are an injected fetch; synthetic values only.

const TODAY = "2026-12-10";
const typed: Place = { kind: "typed", text: "123 Test St" };
const form = (p: Partial<LeadForm> = {}): LeadForm => ({ ...blankLead().F, source: "phone_call", next: "Call back", due: "today", ...p });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const PROJECTS = [{ id: "job-1", property_id: "prop-1", jobNumber: "P-1001", address_line: "123 Test St" }];

describe("New lead: the duplicate warning while typing", () => {
  it("asks GET /api/duplicates with the address the create would send, and a phone only once it is whole", () => {
    expect(dupQuery(form({ addr: "12" }), null)).toBeNull();
    expect(dupQuery(form({ addr: "123 Test" }), null)).toBe("addressLine=123+Test&city=Sioux+Falls");
    const q = new URLSearchParams(dupQuery(form({ phone: "(605) 555-01" }), typed)!);
    expect(q.get("addressLine")).toBe("123 Test St");
    expect(q.has("phone")).toBe(false);
    expect(new URLSearchParams(dupQuery(form({ phone: "(605) 555-0100", unit: "2B" }), typed)!).get("phone")).toBe("(605) 555-0100");
    expect(new URLSearchParams(dupQuery(form({ phone: "6055550100" }), null)!).get("phone")).toBe("6055550100");
  });

  it("draws the card for a same-address property with an open job, and says a phone match in the line above Create", async () => {
    const f = vi.fn(async () => json(200, { sameAddressPropertyId: "prop-1", warnings: [] }));
    const r = await checkDuplicates(f as unknown as typeof fetch, form({ addr: "123 Test St" }), null, PROJECTS);
    expect(f).toHaveBeenCalledTimes(1);
    expect(String((f.mock.calls[0] as unknown[])[0])).toMatch(/^\/api\/duplicates\?addressLine=123\+Test\+St/);
    expect(r?.dup).toMatchObject({ why: "Same address", job: { id: "job-1" }, text: "P-1001 · 123 Test St" });

    expect(readDuplicates({ sameAddressPropertyId: null, warnings: [{ kind: "same_phone", contactId: "c1", detail: "Pat has the same phone" }] }, PROJECTS)).toEqual({ dup: null, note: "Same phone: Pat has the same phone" });
    expect(readDuplicates({ sameAddressPropertyId: "prop-9", warnings: [] }, PROJECTS)).toEqual({ dup: null, note: "" });
    expect(await checkDuplicates((async () => json(500, { error: "x" })) as unknown as typeof fetch, form({ addr: "123 Test St" }), null, PROJECTS)).toBeNull();
  });

  it("the sheet draws the P-16 card with a link to that job, and Create anyway or a repeat job hides it", () => {
    const dup = readDuplicates({ sameAddressPropertyId: "prop-1", warnings: [] }, PROJECTS).dup;
    const acts = { set: () => {}, toggle: () => {}, pick: () => {}, change: () => {}, anyway: () => {}, repeat: () => {}, create: () => {} };
    const view = (F: LeadForm) => ({ F, place: typed, errs: {}, msg: "", busy: false, offline: false, results: [], dup, dupNote: "", found: false });
    const html = renderToStaticMarkup(Sheets(leadValues(view(form()), acts)) as never);
    expect(leadValues(view(form()), acts)).toMatchObject({ kitTx: { tarpPrice: "unknown" } }); // Owner 11: no "unknown · Carson"
    expect(html).toContain("Possible duplicate");
    expect(html).toContain('href="/projects/job-1"');
    expect(html).toContain("P-1001 · 123 Test St");
    expect(renderToStaticMarkup(Sheets(leadValues(view(form({ dupOk: true })), acts)) as never)).not.toContain("Possible duplicate");
    expect(renderToStaticMarkup(Sheets(leadValues(view(form({ repeat: true })), acts)) as never)).not.toContain("Possible duplicate");
  });
});

describe("New lead: create", () => {
  it("a double Create sends one request with one key (one job); Save and add another takes a new key", async () => {
    let n = 0;
    let release: (r: Response) => void = () => {};
    const f = vi.fn(() => new Promise<Response>((res) => (release = res)));
    const s = leadSession({ fetch: f as unknown as typeof fetch, newKey: () => `key-${++n}-0000`, today: () => TODAY });
    const a = s.submit(form(), typed, null);
    const b = s.submit(form(), typed, null);
    expect(await b).toMatchObject({ ok: false, code: "busy" });
    release(json(201, { created: true, project: { id: "job-2" } }));
    expect(await a).toEqual({ ok: true, id: "job-2", created: true, reason: null, step: null });
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, { body: string }])[1].body).idempotencyKey).toBe("key-1-0000");
    // a retry after the answer is the same request: the server answers it with the same job
    expect(s.key).toBe("key-1-0000");
    s.again();
    expect(s.key).toBe("key-2-0000");
  });

  it("the same address opens the open job: the answer's job is returned, not created", async () => {
    const f = vi.fn(async () => json(200, { created: false, reason: "open_project_exists", project: { id: "job-1" } }));
    const s = leadSession({ fetch: f as unknown as typeof fetch, newKey: () => "key-aaaa-1111", today: () => TODAY });
    expect(await s.submit(form(), typed, null)).toEqual({ ok: true, id: "job-1", created: false, reason: "open_project_exists", step: null });
    const [url, init] = f.mock.calls[0] as unknown as [string, { method: string; body: string }];
    expect(url).toBe("/api/projects");
    expect(init.method).toBe("POST");
  });

  it("leaves a blank next action and due date out of the body, carries the 409 warnings, and resends the same key with the fingerprint", async () => {
    const blank = form({ next: "", due: "" });
    const body = leadBody("key-aaaa-1111", blank, typed, TODAY, null);
    expect(body).not.toHaveProperty("nextAction");
    expect(body).not.toHaveProperty("nextActionDue");
    const warning = { key: "project.open_without_next_action", text: "Every open Project needs a next action.", values: {}, fingerprint: "b".repeat(64), acknowledged: null };
    const sent: any[] = [];
    const answers = [json(409, { error: "acknowledge_required", message: warning.text, warnings: [warning] }), json(201, { created: true, project: { id: "job-2" } })];
    const s = leadSession({ fetch: (async (_p: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return answers.shift()!; }) as unknown as typeof fetch, newKey: () => "key-aaaa-1111", today: () => TODAY });
    expect(await s.submit(blank, typed, null)).toMatchObject({ ok: false, code: "acknowledge_required", warnings: [{ key: "project.open_without_next_action" }] });
    expect(await s.submit(blank, typed, null, [warning.fingerprint])).toMatchObject({ ok: true, id: "job-2" });
    expect(sent[0]).not.toHaveProperty("acknowledge");
    expect(sent[1]).toMatchObject({ idempotencyKey: "key-aaaa-1111", acknowledge: [warning.fingerprint] });
  });

  it("a refusal keeps the person's words and says why; no connection says so", async () => {
    const s = leadSession({ fetch: (async () => json(400, { message: "Every open Project needs a next action." })) as unknown as typeof fetch, newKey: () => "key-aaaa-1111", today: () => TODAY });
    expect(await s.submit(form(), typed, null)).toEqual({ ok: false, code: "error", message: "Every open Project needs a next action." });
    const off = leadSession({ fetch: (async () => { throw new TypeError("x"); }) as unknown as typeof fetch, newKey: () => "key-aaaa-1111", today: () => TODAY });
    expect(await off.submit(form(), typed, null)).toMatchObject({ ok: false, code: "offline", message: "Nothing was saved. There is no connection." });
    expect(off.busy).toBe(false);
  });

  it("sends consent only for a channel the person ticked, never false, and only with a named person", () => {
    const body = (p: Partial<LeadForm>) => leadBody("key-aaaa-1111", form(p), typed, TODAY, null) as { contact?: Record<string, unknown> };
    expect(body({}).contact).toBeUndefined();
    expect(body({ name: "Pat Test", phone: "(605) 555-0100", email: "pat@example.test" }).contact).toEqual({ name: "Pat Test", phone: "(605) 555-0100", email: "pat@example.test" });
    expect(body({ name: "Pat Test", phone: "(605) 555-0100", mayCall: true }).contact).toEqual({ name: "Pat Test", phone: "(605) 555-0100", consentCall: true });
    expect(body({ name: "Pat Test", phone: "(605) 555-0100", email: "pat@example.test", mayText: true, mayEmail: true }).contact).toEqual({
      name: "Pat Test", phone: "(605) 555-0100", email: "pat@example.test", consentText: true, consentEmail: true,
    });
    // a ticked box with no number or address behind it is not an answer
    expect(body({ name: "Pat Test", mayCall: true, mayText: true, mayEmail: true }).contact).toEqual({ name: "Pat Test" });
    expect(JSON.stringify(body({ name: "Pat Test", phone: "(605) 555-0100" }))).not.toContain("false");
  });

  it("the body is the server's: work type, source, language, due as a date, the unit on the property, repeatOf only for a repeat", () => {
    const b = leadBody("key-aaaa-1111", form({ work: "Emergency tarp", source: "other", sourceOther: "A sign", salesLanguage: "Spanish", due: "12/15", unit: " 2B ", repeat: true }), typed, TODAY, "job-1") as Record<string, any>;
    expect(b).toMatchObject({ idempotencyKey: "key-aaaa-1111", workType: "emergency_tarp", leadSource: "other", leadSourceOther: "A sign", salesLanguage: "es", nextAction: "Call back", nextActionDue: "2026-12-15", repeatOf: "job-1" });
    expect(b.property).toEqual({ addressLine: "123 Test St", city: "Sioux Falls", state: "SD", unit: "2B" });
    expect(leadBody("key-aaaa-1111", form(), typed, TODAY, "job-1")).not.toHaveProperty("repeatOf");
    const pin = leadBody("key-aaaa-1111", form(), blankLead({ lat: 43.55, lng: -96.7, building: "b1" }).place!, TODAY, null) as Record<string, any>;
    expect(pin.property).toEqual({ lat: 43.55, lng: -96.7, locationSource: "manual_pin", buildingId: "b1" });
  });

  // Bug 4: the Due field takes the days the other sheets show (the quote sheet's "Nov 30, 2026", Payments' 2026-12-12), and still refuses what is not a day.
  it("reads Due as the other sheets write a day", () => {
    const read = (d: string) => parseDue(d, TODAY);
    expect(["Dec 18, 2026", "dec 18, 2026", "Thu Dec 18, 2026", "Jan 15, 2027", "Dec 18", "dec 18", "Dec. 18", "2026-12-18", "12/11", "12/11/2026", "today", "tomorrow"].map(read))
      .toEqual(["2026-12-18", "2026-12-18", "2026-12-18", "2027-01-15", "2026-12-18", "2026-12-18", "2026-12-18", "2026-12-18", "2026-12-11", "2026-12-11", "2026-12-10", "2026-12-11"]);
    expect(["Dec 32, 2026", "Feb 30, 2026", "Feb 30", "Foo 18", "Dec", "Dec 18, 26", "mon 18", "soon", ""].map(read)).toEqual([null, null, null, null, null, null, null, null, null]);
    expect(errorsOf(form({ due: "Dec 18, 2026" }), typed, TODAY, null).due).toBeUndefined();
    expect(errorsOf(form({ due: "Feb 30" }), typed, TODAY, null).due).toBe("Enter the due date as today, tomorrow or a date like 12/11.");
  });

  it("reads Due, and names what is wrong before anything is sent", () => {
    expect(["today", "Tomorrow", "2026-12-31", "12/11", "1/2/27", "soon", "2/30"].map((d) => parseDue(d, TODAY))).toEqual(["2026-12-10", "2026-12-11", "2026-12-31", "2026-12-11", "2027-01-02", null, null]);
    // Gates 3: a blank next action or due date is the server's warning, not an error here; a typed due that is not a date still is.
    expect(Object.keys(errorsOf(form({ source: "", next: "", due: "" }), null, TODAY, null)).sort()).toEqual(["addr", "source"]);
    expect(errorsOf(form({ due: "soon" }), typed, TODAY, null).due).toBe("Enter the due date as today, tomorrow or a date like 12/11.");
    expect(errorsOf(form({ phone: "(605) 555-0100" }), typed, TODAY, null).name).toMatch(/Name the person/);
    expect(errorsOf(form({ repeat: true }), typed, TODAY, null).repeat).toMatch(/repeat job/);
    expect(errorsOf(form(), typed, TODAY, null)).toEqual({});
  });
});

describe("New lead: words and the parts the server has no field for", () => {
  it("every sentence the sheets write is a word-file row in both languages", () => {
    const { readdirSync } = require("node:fs") as typeof import("node:fs");
    const dir = new URL("../../app/shell/lead-sheets/", import.meta.url);
    const files = readdirSync(dir).filter((f) => /\.tsx?$/.test(f));
    const missing: string[] = [];
    for (const f of files) {
      for (const m of readFileSync(new URL(f, dir), "utf8").matchAll(/\bt[p]?\("((?:[^"\\]|\\.)*)"/g)) {
        const w = m[1]!;
        if (w === "English text" || w === "…") continue;
        const k = wordKey(w);
        if ((en as Record<string, string>)[k] !== w || !(es as Record<string, string>)[k]) missing.push(w);
      }
    }
    expect(missing).toEqual([]);
  });

  it("live.css leaves Area only, Inquiry received and the call's time undrawn", () => {
    const css = readFileSync(new URL("../../app/shell/popups/live.css", import.meta.url), "utf8");
    for (const rule of ['[data-sh-pop="P-15"] .kit-row > button[aria-pressed]', '[data-sh-pop="P-15"] label:has(> #kit-f-inquiry)', '[data-sh-pop="P-17"] label:has(> #kit-f-time)']) expect(css).toContain(rule);
  });

  it("Lead from reads as the design says, found by you only for Sales; Sent by, the storm day and the pin buttons are off", () => {
    const acts = { set: () => {}, toggle: () => {}, pick: () => {}, change: () => {}, anyway: () => {}, repeat: () => {}, create: () => {} };
    const v = (found: boolean, offline = false) => leadValues({ F: form(), place: typed, errs: {}, msg: "", busy: false, offline, results: [], dup: null, dupNote: "", found }, acts) as Record<string, any>;
    expect(v(true).kitL.leadFrom).toBe("Lead from: found by you. The Owner or an Admin can change this.");
    expect(v(false).kitL.leadFrom).toBe("Lead from: company lead.");
    expect(v(false).kitL).toMatchObject({ sentOn: false, stormDay: "", wide: false, narrow: false, areaOn: false, pickWho: false, tarp: false, why: "Ready to create." });
    expect(v(false, true)).toMatchObject({ kitBusy: true, kitOffline: false });
    expect(v(false, true).kitL.why).toBe("New lead needs a connection.");
  });
});

describe("New lead: the geocoder's notice", () => {
  const NOTICE = "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.";
  const acts = { set: () => {}, toggle: () => {}, pick: () => {}, change: () => {}, anyway: () => {}, repeat: () => {}, create: () => {} };
  const v = (notice: string | undefined, place: typeof typed | null = null) =>
    leadValues({ F: form(), place, errs: {}, msg: "", busy: false, offline: false, results: place ? [] : [{ kind: "typed", text: "123 Test St" }], notice, dup: null, dupNote: "", found: false }, acts) as Record<string, any>;
  it("carries the server's notice word for word while matches show, and omits it otherwise", () => {
    expect(v(NOTICE).kitL.notice).toBe(NOTICE);
    expect(v("").kitL.notice).toBe("");
    expect(v(undefined).kitL.notice).toBe("");
    expect(v(NOTICE, typed).kitL.notice).toBe("");
  });
});

describe("New lead: a pin, the address keeps its name, and where Create goes", () => {
  it("drops only the pin placeholder, never an address that starts with Pin", () => {
    const named = blankLead({ lat: 43.55, lng: -96.7, address: "Pinewood Dr" }).place!;
    expect(leadBody("key-aaaa-1111", form(), named, TODAY, null)).toMatchObject({ property: { addressLine: "Pinewood Dr", lat: 43.55 } });
    const bare = blankLead({ lat: 43.55, lng: -96.7 }).place!;
    expect((leadBody("key-aaaa-1111", form(), bare, TODAY, null) as any).property.addressLine).toBeUndefined();
    expect((leadBody("key-aaaa-1111", form(), { kind: "pin", text: "Pin set on the map", point: { lat: 1, lng: 2 }, building: null }, TODAY, null) as any).property.addressLine).toBeUndefined();
  });
  it("opens a lead-step job on its Lead page and any other on its Overview", async () => {
    expect(jobHref("job-1", "leads")).toBe("/projects/job-1/lead");
    expect(jobHref("job-1", "opportunity-leads")).toBe("/projects/job-1/lead");
    expect(jobHref("job-1", "production")).toBe("/projects/job-1");
    expect(jobHref("job-1", null)).toBe("/projects/job-1");
    const f = vi.fn(async () => json(201, { created: true, reason: "created", project: { id: "job-1", step: "leads" } }));
    expect(await leadSession({ fetch: f as unknown as typeof fetch, newKey: () => "key-aaaa-1111", today: () => TODAY }).submit(form(), typed, null)).toMatchObject({ ok: true, id: "job-1", step: "leads" });
  });
  it("reads the ?new=lead prefill: a bad coordinate or building is ignored", () => {
    const q = (s: string) => prefillOf(new URLSearchParams(s));
    const B = "11111111-2222-3333-4444-555555555555";
    expect(q(`lat=43.5&lng=-96.7&building=${B}&address=1+Test+St`)).toEqual({ lat: 43.5, lng: -96.7, building: B, address: "1 Test St" });
    expect(q("lat=91&lng=0")).toEqual({});
    expect(q("lat=0&lng=181")).toEqual({});
    expect(q("lat=abc&lng=1")).toEqual({});
    expect(q("lat=43.5")).toEqual({});
    expect(q("building=not-a-uuid")).toEqual({});
  });

  it("offers the company's active sources (owner-finish-lead-sources) and the built-in list until they are read", () => {
    const acts = { set: () => {}, toggle: () => {}, pick: () => {}, change: () => {}, anyway: () => {}, repeat: () => {}, create: () => {} };
    const view = (sources?: { key: string; label: string }[] | null) => ({ F: form(), place: typed, errs: {}, msg: "", busy: false, offline: false, results: [], dup: null, dupNote: "", found: false, sources });
    const pick = (v: ReturnType<typeof view>) => (leadValues(v, acts).kitL as { sources: { v: string; label: string }[] }).sources;
    expect(pick(view()).map((o) => o.v)).toEqual(["", ...Object.keys(LEAD_SOURCES)]);
    expect(pick(view(null)).length).toBe(14);
    expect(pick(view([{ key: "ad", label: "Advertising" }, { key: "custom_0123456789ab", label: "Home show" }]))).toEqual([
      { v: "", label: "Choose a source" }, { v: "ad", label: "Advertising" }, { v: "custom_0123456789ab", label: "Home show" },
    ]);
  });
});
