import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  afterAction, boxOk, canvassHash, canvassWarningText, downloadExport, EXPORT_FILE, EXPORT_HREF, exportFileName, fetchExport, fetchBuildingCanvass, fetchBuildingSource, fetchCanvassDots, fetchLicences, fetchSelection, fetchTerritories,
  fetchWalkList, INITIAL_CANVASS, parseCanvassHash, patchTerritory, postAssignOne, postAssignSelection, postLicence, postNote, postResult, postTerritory,
  refusalWords, selectionQuery,
} from "../../app/pages/canvass/client";
import { ApiError } from "../../app/lib/api";
import type { CanvassStatus } from "../../app/pages/canvass/types";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const mock = (impl: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
  const f = vi.fn(async (url: string, init?: RequestInit) => impl(url, init));
  vi.stubGlobal("fetch", f);
  return f;
};
afterEach(() => vi.unstubAllGlobals());
const T = "3f2b8a52-6d2c-4a55-9f0e-0a1b2c3d4e5f";

const sources: Array<[string, () => Promise<{ status: string }>, unknown, string]> = [
  ["selection", () => fetchSelection("?territory=x"), { buildings: [] }, "/api/canvass/selection?territory=x"],
  ["territories", fetchTerritories, { territories: [] }, "/api/territories"],
  ["licences", fetchLicences, { canvassers: [], words: "" }, "/api/canvass/licences"],
  ["building source", fetchBuildingSource, { sources: [], words: {} }, "/api/buildings-source"],
  ["building", () => fetchBuildingCanvass("b1"), { buildingId: "b1" }, "/api/canvass/buildings/b1"],
  ["walk list", () => fetchWalkList("2026-07-10"), { rows: [] }, "/api/canvass/storm-walk-list?day=2026-07-10"],
  ["dots", () => fetchCanvassDots({ west: -96.8, south: 43.5, east: -96.7, north: 43.6 }), { buildings: [] }, "/api/canvass?west=-96.8&south=43.5&east=-96.7&north=43.6"],
];

describe.each(sources)("%s", (_n, run, body, url) => {
  it("ok: reads the right route", async () => {
    const f = mock(() => reply(200, body));
    expect((await run()).status).toBe("ok");
    expect(f.mock.calls[0]![0]).toBe(url);
  });
  it("403 is denied", async () => {
    mock(() => reply(403, { error: "forbidden", message: "no" }));
    expect((await run()).status).toBe("denied");
  });
  it("a 5xx or a network error is unavailable, never empty", async () => {
    mock(() => reply(503, { error: "down" }));
    expect((await run()).status).toBe("unavailable");
    mock(() => { throw new TypeError("Failed to fetch"); });
    expect((await run()).status).toBe("unavailable");
  });
});

it("territories unwrap the list and keep each row's stormDay as the server gave it", async () => {
  mock(() => reply(200, { territories: [{ id: "t", name: "A", stormDay: "2026-06-10" }] }));
  expect(await fetchTerritories()).toEqual({ status: "ok", data: [{ id: "t", name: "A", stormDay: "2026-06-10" }] });
});

it("dots map building id to door result and leave out a building with only an assignment", async () => {
  mock(() => reply(200, { buildings: [{ id: "a", status: "interested" }, { id: "b", status: null }] }));
  expect(await fetchCanvassDots({ west: -96.8, south: 43.5, east: -96.7, north: 43.6 })).toEqual({ status: "ok", data: { a: "interested" } });
});

it("dots are not asked for with a box over 0.2 degrees", async () => {
  const f = mock(() => reply(200, { buildings: [] }));
  expect((await fetchCanvassDots({ west: -97, south: 43, east: -96, north: 44 })).status).toBe("unavailable");
  expect(f).not.toHaveBeenCalled();
});

it("starts as idle, loading and idle: nothing is empty before it is read", () => {
  expect(INITIAL_CANVASS.selection.status).toBe("idle");
  expect(INITIAL_CANVASS.territories.status).toBe("loading");
  expect(INITIAL_CANVASS.building.status).toBe("idle");
});

describe("the selection's address", () => {
  const view = { kind: "view" as const, west: -96.75, south: 43.5, east: -96.7, north: 43.55, zoom: 15 };
  it("a view is a box, a territory an id, a storm day a day with its km", () => {
    expect(selectionQuery(view)).toBe("?west=-96.75&south=43.5&east=-96.7&north=43.55");
    expect(selectionQuery({ kind: "territory", id: T })).toBe(`?territory=${T}`);
    expect(selectionQuery({ kind: "storm", day: "2026-07-10", km: 0.5 })).toBe("?stormDay=2026-07-10&km=0.5");
  });
  it("the status filter goes to the server, in the board's order whatever order it was added in", () => {
    const f = new Set<CanvassStatus>(["come_back", "interested"]);
    expect(selectionQuery({ kind: "territory", id: T }, f)).toBe(`?territory=${T}&status=interested%2Ccome_back`);
  });
  it("a view that is too wide or unknown, a bad id and a bad day are not asked for", () => {
    expect(selectionQuery(null)).toBeNull();
    expect(selectionQuery({ ...view, east: -96.4 })).toBeNull();
    expect(selectionQuery({ ...view, west: Number.NaN })).toBeNull();
    expect(selectionQuery({ kind: "territory", id: "nope" })).toBeNull();
    expect(selectionQuery({ kind: "storm", day: "2026-02-31", km: 1 })).toBeNull();
    expect(boxOk({ west: 0, south: 0, east: 0.2, north: 0.2 })).toBe(true);
    expect(boxOk({ west: 0, south: 0, east: 0.21, north: 0.2 })).toBe(false);
  });
  it("the hash round-trips and ignores what it cannot read", () => {
    expect(canvassHash({ mode: "territory", territoryId: T, stormDay: null, km: 1 })).toBe(`#territory=${T}`);
    expect(canvassHash({ mode: "storm", territoryId: null, stormDay: "2026-07-10", km: 3 })).toBe("#storm=2026-07-10&km=3");
    expect(canvassHash({ mode: "view", territoryId: T, stormDay: null, km: 1 })).toBe("");
    expect(parseCanvassHash("#storm=2026-07-10&km=3")).toEqual({ territoryId: null, stormDay: "2026-07-10", km: 3 });
    expect(parseCanvassHash(`#territory=${T}`).territoryId).toBe(T);
    expect(parseCanvassHash("#territory=x&storm=2026-13-40&km=9")).toEqual({ territoryId: null, stormDay: null, km: null });
  });
});

describe("writes", () => {
  const sent = (f: ReturnType<typeof mock>, n = 0) => ({ url: f.mock.calls[n]![0], init: f.mock.calls[n]![1]!, body: JSON.parse(String(f.mock.calls[n]![1]!.body)) });
  it("a door result posts a status with a new key each time", async () => {
    const f = mock(() => reply(201, {}));
    await postResult("b1", "interested");
    await postResult("b1", "interested");
    const a = sent(f, 0);
    expect(a.url).toBe("/api/canvass/buildings/b1/events");
    expect(a.init.method).toBe("POST");
    expect(a.body).toMatchObject({ kind: "status", status: "interested" });
    expect(a.body).not.toHaveProperty("dnkReason");
    expect(a.body.idempotencyKey).not.toBe(sent(f, 1).body.idempotencyKey);
  });
  it("Do not knock carries its reason, and no other result does", async () => {
    const f = mock(() => reply(201, {}));
    await postResult("b1", "do_not_knock", "sign_posted");
    await postResult("b1", "no_answer", "sign_posted");
    expect(sent(f, 0).body).toMatchObject({ status: "do_not_knock", dnkReason: "sign_posted" });
    expect(sent(f, 1).body).not.toHaveProperty("dnkReason");
  });
  it("a note, one assignment, a bulk assignment, a territory, a revision change and a licence go to their routes", async () => {
    const f = mock(() => reply(201, {}));
    await postNote("b1", "Gate sticks");
    await postAssignOne("b1", null);
    await postAssignSelection(["a", "b"], "m1");
    await postTerritory({ name: "East", box: { west: -96.8, south: 43.5, east: -96.7, north: 43.6 }, assignedTo: null, stormDay: "2026-07-10" });
    await postTerritory({ name: "West", box: { west: -96.8, south: 43.5, east: -96.7, north: 43.6 }, assignedTo: "m1" });
    await patchTerritory("t1", 4, { retired: true });
    await postLicence("m1", "PL-1", "2026-12-31");
    await postLicence("m1", null, null);
    expect(f.mock.calls.map((c) => `${c[1]!.method} ${c[0]}`)).toEqual([
      "POST /api/canvass/buildings/b1/events", "POST /api/canvass/buildings/b1/events", "POST /api/canvass/assign", "POST /api/territories", "POST /api/territories",
      "PATCH /api/territories/t1", "POST /api/canvass/licences", "POST /api/canvass/licences",
    ]);
    expect(sent(f, 0).body).toMatchObject({ kind: "note", note: "Gate sticks" });
    expect(sent(f, 1).body).toMatchObject({ kind: "assign", assignedTo: null });
    expect(sent(f, 2).body).toMatchObject({ buildingIds: ["a", "b"], assignedTo: "m1" });
    expect(sent(f, 3).body).toMatchObject({ name: "East", west: -96.8, north: 43.6, stormDay: "2026-07-10" });
    expect(sent(f, 4).body).not.toHaveProperty("stormDay");
    expect(sent(f, 5).body).toEqual({ revision: 4, retired: true });
    expect(sent(f, 6).body).toEqual({ membershipId: "m1", licenceNumber: "PL-1", expiresOn: "2026-12-31" });
    expect(sent(f, 7).body).toEqual({ membershipId: "m1", licenceNumber: null });
  });
  it("501 buildings are sent whole and the server's refusal is what reaches the page", async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `id${i}`);
    const f = mock(() => reply(400, { error: "invalid", message: "buildingIds is a list of 1 to 500 building ids." }));
    const err = await postAssignSelection(ids, null).catch((e: unknown) => e);
    expect(sent(f).body.buildingIds).toHaveLength(501);
    expect(err).toBeInstanceOf(ApiError);
    expect(refusalWords(err)).toBe("buildingIds is a list of 1 to 500 building ids.");
  });
  it("a write reloads whether it worked or not, and its error still reaches the caller", async () => {
    mock(() => reply(409, { error: "stale_revision", message: "x" }));
    const reload = vi.fn();
    const err = await afterAction(() => patchTerritory("t1", 1, { retired: true }), reload).catch((e: unknown) => e);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(refusalWords(err)).toMatch(/changed since you read it/);
    mock(() => reply(201, {}));
    await afterAction(() => postNote("b1", "x"), reload);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

describe("the words of a refusal", () => {
  const e = (code: string, message = "server words") => new ApiError(409, code, message);
  it("has the board's sentence for the rules it knows and the server's own for the rest", () => {
    expect(refusalWords(e("peddler_licence_required"))).toMatch(/peddler license on file/);
    expect(refusalWords(e("do_not_knock_permanent"))).toMatch(/No later result/);
    expect(refusalWords(e("dnk_reason_required"))).toMatch(/Sign posted or Asked not to return/);
    expect(refusalWords(e("name_taken"))).toMatch(/already exists/);
    expect(refusalWords(e("something_else", "Own words."))).toBe("Own words.");
  });
  it("says nothing was saved when there was no answer", () => {
    expect(refusalWords(new TypeError("Failed to fetch"))).toMatch(/Nothing was saved/);
  });
});

it("the export is the company's whole file, one link", () => {
  expect(EXPORT_HREF).toBe("/api/canvass/export.csv");
});

describe("the export is fetched first and saved only when the server sent it", () => {
  const csv = (disposition?: string) => new Response("a,b\r\n", { status: 200, headers: { "content-type": "text/csv", ...(disposition ? { "content-disposition": disposition } : {}) } });
  it("takes the server's file name, else its own", async () => {
    mock(() => csv('attachment; filename="server-name.csv"'));
    const f = await fetchExport();
    expect(f.filename).toBe("server-name.csv");
    expect(await f.blob.text()).toBe("a,b\r\n");
    mock(() => csv());
    expect((await fetchExport()).filename).toBe(EXPORT_FILE);
    expect(exportFileName('attachment; filename="../x/y.csv"')).toBe(".._x_y.csv");
    expect(exportFileName(null)).toBeNull();
  });
  it("a refusal, a server failure and no answer throw with their words, and nothing is saved", async () => {
    const save = vi.fn(() => "blob:x");
    vi.stubGlobal("URL", { createObjectURL: save, revokeObjectURL: vi.fn() });
    mock(() => reply(403, { error: "forbidden", message: "Only an Owner/Admin exports the canvass file." }));
    const refused = await downloadExport().catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ApiError);
    expect(refusalWords(refused)).toBe("Only an Owner/Admin exports the canvass file.");
    mock(() => new Response("<html>bad gateway</html>", { status: 502 }));
    const failed = await downloadExport().catch((e: unknown) => e);
    expect((failed as ApiError).status).toBe(502);
    expect(refusalWords(failed)).toBe("Request failed (502).");
    mock(() => { throw new TypeError("Failed to fetch"); });
    const offline = await downloadExport().catch((e: unknown) => e);
    expect(refusalWords(offline)).toMatch(/was not downloaded/);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("the peddler licence warning (legal 1 part 3)", () => {
  it("is worded from a fixed sentence that both word files hold, and an unknown key shows the server's own sentence", () => {
    const text = canvassWarningText({ key: "legal.canvass.peddler_licence", text: "A door-knock outcome needs your City peddler licence on file first (W6)." });
    const en = JSON.parse(readFileSync("public/words/en.json", "utf8")) as Record<string, string>;
    const es = JSON.parse(readFileSync("public/words/es.json", "utf8")) as Record<string, string>;
    const key = Object.keys(en).find((k) => en[k] === text);
    expect(key).toBeTruthy();
    expect(es[key!]).toBeTruthy();
    expect(es[key!]).not.toBe(text);
    expect(canvassWarningText({ key: "legal.other", text: "As sent." })).toBe("As sent.");
  });
});
