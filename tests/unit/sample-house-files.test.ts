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

  it("holds every render, loose and in the before, during and after folders, byte for byte", () => {
    const onDisk = (readdirSync(join(HOUSE, "renders"), { recursive: true }) as string[])
      .filter((f) => /\.(jpe?g|png)$/i.test(f))
      .map((f) => `renders/${f}`)
      .sort();
    expect(onDisk).toHaveLength(57);
    expect(house.renders.map((r) => r.name)).toEqual(onDisk);
    for (const r of house.renders) expect(r.bytes.equals(readFileSync(join(HOUSE, r.name))), r.name).toBe(true);
    for (const dir of ["before", "during", "after"]) expect(house.renders.some((r) => r.name.startsWith(`renders/${dir}/`)), dir).toBe(true);
  });

  it("holds the manifest, and every photo it names is a bundled render", () => {
    const manifest = JSON.parse(readFileSync(join(HOUSE, "renders", "manifest.json"), "utf8")) as { photos: Array<{ file: string }> };
    expect(house.manifestText).toBe(readFileSync(join(HOUSE, "renders", "manifest.json"), "utf8"));
    expect(manifest.photos).toHaveLength(57);
    const names = new Set(house.renders.map((r) => r.name));
    for (const p of manifest.photos) expect(names.has(p.file), p.file).toBe(true);
  });

  it("has a manifest when the house has one", () => {
    const has = readdirSync(join(HOUSE, "renders")).includes("manifest.json");
    expect(house.manifest !== null).toBe(has);
  });
});
