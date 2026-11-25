import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { chooseSource, creditsFor, REGISTRY, sourceById, sourcesFor, validateSources, type CodeRef, type Registry, type Source } from "../../server/toolkit/registry";

// TK0 (2026-11-25): the toolkit's runtime sources. The registry is only worth having if it says exactly what the code
// calls, so every source in use is checked against the constant the code itself uses.

const resolve = async (ref: CodeRef): Promise<unknown> => {
  if (ref.module.endsWith(".json")) {
    const json = JSON.parse(readFileSync(ref.module, "utf8"));
    return ref.json_path!.split(".").reduce((v: any, k) => v?.[k], json);
  }
  const mod = await import(`../../${ref.module}`);
  const value = mod[ref.export!];
  return typeof value === "function" ? value(...(ref.args ?? [])) : value;
};

const inUse = REGISTRY.sources.filter((s) => s.status === "in_use");

describe("the sources file", () => {
  it("is sound", () => {
    expect(validateSources(REGISTRY)).toEqual([]);
  });

  it("lists every source the app calls today", () => {
    expect(inUse.map((s) => s.id).sort()).toEqual(
      ["census-geocoder", "city-address-locator", "mrms-mesh", "naip-2023", "openfreemap", "spc-daily-reports", "spc-database", "usa-structures"],
    );
  });
});

describe("each source in use matches the code that calls it", () => {
  it.each(inUse.map((s) => [s.id, s] as const))("%s: the endpoint is the one the code calls", async (_id, s: Source) => {
    const value = await resolve(s.code!);
    expect(typeof value).toBe("string");
    // A function builds a file address under the endpoint (SPC_DAILY, SPC_DATABASE); a constant is the endpoint.
    if (s.code!.args) expect(String(value).startsWith(s.endpoint!)).toBe(true);
    else expect(value).toBe(s.endpoint);
  });

  it.each(REGISTRY.sources.filter((s) => s.fields_code).map((s) => [s.id, s] as const))("%s: the fields are the ones the code requests", async (_id, s: Source) => {
    expect([...((await resolve(s.fields_code!)) as string[])]).toEqual(s.fields);
  });

  it.each(REGISTRY.sources.filter((s) => s.credit_code).map((s) => [s.id, s] as const))("%s: the credit is the one the code shows", async (_id, s: Source) => {
    expect(await resolve(s.credit_code!)).toBe(s.credit);
  });

  it("links each source to its write-up in the DYT Brain, as the built registry lists it", () => {
    const path = "toolkit/registry.json";
    expect(existsSync(path)).toBe(true);
    const built = JSON.parse(readFileSync(path, "utf8")) as { tools: Array<{ name: string }> };
    const names = new Set(built.tools.map((t) => t.name));
    for (const s of REGISTRY.sources) expect(names.has(s.brain_note), `${s.id} → ${s.brain_note}`).toBe(true);
  });
});

describe("the checks catch a bad source", () => {
  const base = sourceById("census-geocoder")!;
  const one = (patch: Partial<Source>): Registry => ({ ...REGISTRY, sources: [{ ...base, ...patch }] });

  it("refuses every-field requests, timers, plain http and an unknown kind", () => {
    expect(validateSources(one({ fields: "*" })).join()).toMatch(/named fields only/);
    expect(validateSources(one({ refresh: "every 15 min" })).join()).toMatch(/never on a timer/);
    expect(validateSources(one({ endpoint: "http://example.test" })).join()).toMatch(/https/);
    expect(validateSources(one({ kind: "lottery" })).join()).toMatch(/not one of the listed kinds/);
  });

  it("refuses a source in use with no code, no credit or no brain note", () => {
    expect(validateSources(one({ code: null })).join()).toMatch(/names the code/);
    expect(validateSources(one({ credit: " " })).join()).toMatch(/credit line/);
    expect(validateSources(one({ brain_note: "" })).join()).toMatch(/DYT Brain note/);
  });

  it("refuses two sources of a kind in the same place in line, and a repeated id", () => {
    const twice: Registry = { ...REGISTRY, sources: [base, { ...base }] };
    const problems = validateSources(twice).join();
    expect(problems).toMatch(/used twice/);
    expect(problems).toMatch(/order 2/);
  });

  it("allows a City refresh that says it is never on a timer", () => {
    expect(validateSources(one({ refresh: "Owner/Admin presses Refresh; never on a timer" }))).toEqual([]);
  });
});

describe("choosing a source", () => {
  it("tries the City locator first, then the Census Geocoder (T6, F1)", () => {
    expect(sourcesFor("geocoder").map((s) => s.id)).toEqual(["city-address-locator", "census-geocoder"]);
    expect(chooseSource("geocoder")?.id).toBe("city-address-locator");
    expect(chooseSource("geocoder", { "city-address-locator": false })?.id).toBe("census-geocoder");
  });

  it("leaves the screen to its own manual path when every source is down", () => {
    expect(chooseSource("geocoder", { "city-address-locator": false, "census-geocoder": false })).toBeNull();
    expect(chooseSource("no-such-kind")).toBeNull();
  });

  it("never chooses a planned source, and lists planned ones only when asked", () => {
    expect(chooseSource("storm_warnings")).toBeNull();
    expect(sourcesFor("storm_warnings", { planned: true }).map((s) => s.id)).toEqual(["nws-alerts"]);
  });

  it("gives each credit line once, so SPC's two feeds share one line", () => {
    expect(creditsFor(["spc-daily-reports", "spc-database", "mrms-mesh"])).toEqual(["Storm reports: NOAA/NWS SPC", "Radar hail: derived from NOAA MRMS"]);
  });
});
