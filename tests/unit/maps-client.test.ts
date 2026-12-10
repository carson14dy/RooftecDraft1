import { afterEach, describe, expect, it, vi } from "vitest";

import {
  afterAction, fetchCredits, fetchDrawer, fetchLayers, fetchPipeline, fetchProperties, fetchStormDays, fetchStormReports, fetchStormSources,
  fetchWatched, joinStep, parseHash, periodRange, startWatching, stopWatching,
} from "../../app/pages/maps/client";
import type { PipelineRowLite } from "../../app/pages/maps/types";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const mock = (impl: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
  const f = vi.fn(async (url: string, init?: RequestInit) => impl(url, init));
  vi.stubGlobal("fetch", f);
  return f;
};
afterEach(() => vi.unstubAllGlobals());

const sources: Array<[string, () => Promise<{ status: string }>, unknown, string]> = [
  ["properties", fetchProperties, [], "/api/properties"],
  ["storm days", () => fetchStormDays("2026-01-01", "2026-12-01"), { from: "a", to: "b", days: [] }, "/api/storms/days?from=2026-01-01&to=2026-12-01"],
  ["storm reports", () => fetchStormReports("2026-07-10"), { reports: [] }, "/api/storms/reports?from=2026-07-10&to=2026-07-10"],
  ["storm sources", fetchStormSources, { sources: [] }, "/api/storms/sources"],
  ["credits", fetchCredits, { credits: [{ id: "x", title: "t", credit: "c" }] }, "/api/maps/credits"],
  ["layers", fetchLayers, { layers: [] }, "/api/maps/layers"],
  ["watched", () => fetchWatched("2026-07-10"), { day: "2026-07-10", addresses: [], unknownSize: [] }, "/api/maps/watched?day=2026-07-10"],
  ["drawer", () => fetchDrawer("b1"), { building: {} }, "/api/maps/buildings/b1/drawer"],
  ["pipeline", fetchPipeline, { rows: [], today: "2026-12-10" }, "/api/pipeline"],
];

describe.each(sources)("%s", (_name, run, body, url) => {
  it("ok: reads the body from the right route", async () => {
    const f = mock(() => reply(200, body));
    const r = await run();
    expect(r.status).toBe("ok");
    expect(f.mock.calls[0]![0]).toBe(url);
  });
  it("403 is denied", async () => {
    mock(() => reply(403, { error: "forbidden", message: "no" }));
    expect((await run()).status).toBe("denied");
  });
  it("a 5xx is unavailable", async () => {
    mock(() => reply(503, { error: "down" }));
    expect((await run()).status).toBe("unavailable");
  });
  it("a network error is unavailable", async () => {
    mock(() => { throw new TypeError("Failed to fetch"); });
    expect((await run()).status).toBe("unavailable");
  });
});

it("an empty list is ok with an empty list, not unavailable", async () => {
  mock(() => reply(200, []));
  expect(await fetchProperties()).toEqual({ status: "ok", data: [] });
});

describe("watch, unwatch and refetch", () => {
  it("watch posts the property, then reloads", async () => {
    const f = mock(() => reply(201, { id: "w1" }));
    const reload = vi.fn();
    await afterAction(() => startWatching("p1"), reload);
    expect(f.mock.calls[0]![0]).toBe("/api/maps/watched");
    expect(f.mock.calls[0]![1]!.method).toBe("POST");
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).toEqual({ propertyId: "p1" });
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("unwatch posts the stop, then reloads", async () => {
    const f = mock(() => reply(200, { id: "w1", watching: false }));
    const reload = vi.fn();
    await afterAction(() => stopWatching("w1", "sold"), reload);
    expect(f.mock.calls[0]![0]).toBe("/api/maps/watched/w1/stop");
    expect(JSON.parse(String(f.mock.calls[0]![1]!.body))).toEqual({ reason: "sold" });
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("a failed write still reloads and the error reaches the caller", async () => {
    mock(() => reply(409, { error: "conflict", message: "no" }));
    const reload = vi.fn();
    await expect(afterAction(() => startWatching("p1"), reload)).rejects.toMatchObject({ status: 409 });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

const row = (id: string, step: string, address: string | null, unit: string | null = null, city: string | null = "Sioux Falls"): PipelineRowLite =>
  ({ id, jobNumber: id, address, unit, city, step, accountableUserId: null });
const prop = (id: string, address: string | null, unit: string | null = null, city: string | null = "Sioux Falls") => ({ id, address_line: address, unit, city });

describe("joinStep", () => {
  const rows = [row("j1", "leads", "1 Main St"), row("j2", "estimate", "2 Oak Ave"), row("j3", "agreement", "2 oak ave")];
  const props = [prop("p1", "1 Main St"), prop("p2", "2 Oak Ave"), prop("p3", "9 Elm St")];

  it("by job id when the drawer gives jobs", () => {
    expect(joinStep(props[1]!, [{ id: "j2" }], rows, props)).toBe("estimate");
  });
  it("by id beats the address", () => {
    expect(joinStep(props[0]!, [{ id: "j2" }], rows, props)).toBe("estimate");
  });
  it("jobs not in the pipeline, or in two steps, are unknown", () => {
    expect(joinStep(props[0]!, [{ id: "zz" }], rows, props)).toBeNull();
    expect(joinStep(props[1]!, [{ id: "j2" }, { id: "j3" }], rows, props)).toBeNull();
  });
  it("one-to-one address match, case and spacing aside", () => {
    expect(joinStep(props[0]!, [], rows, props)).toBe("leads");
    expect(joinStep(prop("p1", " 1  MAIN st "), null, rows, props)).toBe("leads");
  });
  it("two jobs at the address is unknown", () => {
    expect(joinStep(props[1]!, [], rows, props)).toBeNull();
  });
  it("two properties at the address is unknown", () => {
    const twin = [...props, prop("p4", "1 Main St")];
    expect(joinStep(props[0]!, [], rows, twin)).toBeNull();
  });
  it("a different unit does not match", () => {
    expect(joinStep(prop("p1", "1 Main St", "B"), [], rows, [prop("p1", "1 Main St", "B")])).toBeNull();
  });
  it("no job, or no address, is unknown", () => {
    expect(joinStep(props[2]!, [], rows, props)).toBeNull();
    expect(joinStep(prop("p5", null), [], [row("j9", "leads", null)], [prop("p5", null)])).toBeNull();
  });
});

describe("parseHash", () => {
  const id = "0b9e2f62-3d1a-4c51-9a7e-5c2f4b7d8e11";
  it("reads a storm day and a property", () => {
    expect(parseHash("#storms=2026-07-10")).toEqual({ stormDay: "2026-07-10", propertyId: null, buildingId: null });
    expect(parseHash(`#property=${id}`)).toEqual({ stormDay: null, propertyId: id, buildingId: null });
    expect(parseHash(`#property=${id}&storms=2026-07-10`)).toEqual({ stormDay: "2026-07-10", propertyId: id, buildingId: null });
  });
  it("ignores a bad date, a bad id and nothing", () => {
    expect(parseHash("#storms=2026-13-45").stormDay).toBeNull();
    expect(parseHash("#storms=2026-02-30").stormDay).toBeNull();
    expect(parseHash("#storms=yesterday").stormDay).toBeNull();
    expect(parseHash("#property=P-1029").propertyId).toBeNull();
    expect(parseHash("")).toEqual({ stormDay: null, propertyId: null, buildingId: null });
    expect(parseHash(`#building=${id}`).buildingId).toBe(id);
    expect(parseHash("#building=b1").buildingId).toBeNull();
  });
});

describe("periodRange", () => {
  const now = new Date("2026-12-10T15:00:00Z");
  it("ends today", () => {
    expect(periodRange("30 days", now)).toEqual({ from: "2026-11-10", to: "2026-12-10" });
    expect(periodRange("12 months", now)).toEqual({ from: "2025-12-10", to: "2026-12-10" });
    expect(periodRange("5 years", now)).toEqual({ from: "2021-12-10", to: "2026-12-10" });
  });
});
