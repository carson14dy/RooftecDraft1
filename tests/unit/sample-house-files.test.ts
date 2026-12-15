import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { bundledSampleHouse } from "../../server/sample-house-files";

// Sample 2: the house the sample job uses by default rides inside the server build (the production image has no fixtures/ folder).
const HOUSE = join(__dirname, "../../fixtures/sample-missoula/house");

describe("the bundled sample house", () => {
  const house = bundledSampleHouse();

  it("holds the studio file's text, as it is on disk", () => {
    expect(house.studioFile?.name).toBe("sample-house.rooftec.json");
    expect(house.studioFile?.text).toBe(readFileSync(join(HOUSE, "sample-house.rooftec.json"), "utf8"));
  });

  it("holds every render, byte for byte", () => {
    const onDisk = readdirSync(join(HOUSE, "renders")).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort();
    expect(onDisk).toHaveLength(8);
    expect(house.renders.map((r) => r.name)).toEqual(onDisk);
    for (const r of house.renders) expect(r.bytes.equals(readFileSync(join(HOUSE, "renders", r.name))), r.name).toBe(true);
  });

  it("has no manifest until the house has one", () => {
    const has = readdirSync(join(HOUSE, "renders")).includes("manifest.json");
    expect(house.manifest !== null).toBe(has);
  });
});
