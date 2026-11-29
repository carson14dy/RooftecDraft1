import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { INTERNAL_KEYS, internalFigureHits } from "../src/internal-figure";

function migrationKeys(): string[] {
  const dir = new URL("../../../db/migrations/", import.meta.url);
  const name = readdirSync(dir).find((f) => /^018_.*\.sql$/.test(f));
  if (name === undefined) throw new Error("migration 018 not found");
  const lines = readFileSync(new URL(name, dir), "utf8").split("\n");
  const at = lines.findIndex((l) => l.includes("\"(labor|"));
  if (at < 0) throw new Error("the internal key list is not in 018");
  const joined = lines.slice(at, at + 3).join("");
  const m = /"\(([^)]*)\)"/.exec(joined.replace(/'\s*'/g, ""));
  if (m === null || m[1] === undefined) throw new Error("cannot read the key list");
  return m[1].split("|");
}

describe("internal figure twin of migration 018", () => {
  it("INTERNAL_KEYS equals the alternation in 018, in order", () => {
    expect([...INTERNAL_KEYS]).toEqual(migrationKeys());
  });
  it("finds internal keys, the word simulated and constant IDs", () => {
    expect(internalFigureHits('{"mode" : 1}')).toEqual(["internal_key"]);
    expect(internalFigureHits('{"modeX":1}')).toEqual([]);
    expect(internalFigureHits("Simulated")).toEqual(["simulated"]);
    expect(internalFigureHits("see MNY-7")).toEqual(["constant_id"]);
    expect(internalFigureHits("MNYX-7")).toEqual([]);
    expect(internalFigureHits('{"customer":"Pat Example","reason":"Decking"}')).toEqual([]);
  });
  it("reports each hit once, in order", () => {
    expect(internalFigureHits('{"margin":1} simulated simulated PRC-5 CLK-9')).toEqual(["internal_key", "simulated", "constant_id"]);
  });
});
