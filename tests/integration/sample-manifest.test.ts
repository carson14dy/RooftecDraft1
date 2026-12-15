import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readPhotoManifest } from "../../server/sample-job";

// Sample 2, photos: the sample house's renders/manifest.json decides which render goes into which phase. Synthetic manifests in a temp folder, no images
// committed (the files are named, not read: the mapping only checks the names).

describe("sample 2: the render manifest", () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "rooftec-manifest-"));
    mkdirSync(dir, { recursive: true });
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const rendersDir = () => join(dir, "renders");
  const write = (manifest: unknown) => {
    mkdirSync(rendersDir(), { recursive: true });
    writeFileSync(join(rendersDir(), "manifest.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest));
  };

  it("is null without a manifest (the caller falls back to the images in the folder)", async () => {
    expect(await readPhotoManifest(join(dir, "nowhere"))).toBeNull();
  });

  it("maps each entry to its stage, in the manifest's order, with absolute paths inside the house folder", async () => {
    write({
      photos: [
        { phase: "before", stage: "before_work", shot: "front", group: "side:front", description: "d1", file: "renders/before/front.png", captureDay: 0 },
        { phase: "after", stage: "finished_cleanup", shot: "front-new", group: "side:front", description: "d2", file: "renders/after/sub/front-new.JPG", captureDay: 2 },
        { phase: "during", stage: "underlayment_flashing", shot: "ridge", file: "renders/ridge.jpeg" },
        { phase: "during", stage: "decking_repairs", shot: "deck", file: "renders/deck.png" },
        { phase: "before", stage: "inspection", shot: "vent", inspectionLine: "ventilation", finding: "pre_existing_damage", file: "renders/before/vent.png", captureDay: 1 },
      ],
    });
    const got = await readPhotoManifest(dir);
    expect(got?.problems).toEqual([]);
    expect(got?.photos.map((p) => [p.stage, p.shot, p.group, p.description, p.captureDay, p.inspectionLine, p.finding, p.path])).toEqual([
      ["before_work", "front", "side:front", "d1", 0, null, null, join(dir, "renders/before/front.png")],
      ["finished_cleanup", "front-new", "side:front", "d2", 2, null, null, join(dir, "renders/after/sub/front-new.JPG")],
      ["underlayment_flashing", "ridge", "", "", null, null, null, join(dir, "renders/ridge.jpeg")],
      ["decking_repairs", "deck", "", "", null, null, null, join(dir, "renders/deck.png")],
      ["inspection", "vent", "", "", 1, "ventilation", "pre_existing_damage", join(dir, "renders/before/vent.png")],
    ]);
  });

  it("also reads a bare list and {entries: [...]}", async () => {
    write({ entries: [{ stage: "before_work", shot: "s", file: "renders/a.png" }] });
    expect((await readPhotoManifest(dir))?.photos).toHaveLength(1);
    write([{ stage: "before_work", shot: "s", file: "renders/a.png" }]);
    expect((await readPhotoManifest(dir))?.photos).toHaveLength(1);
  });

  it("holds an entry with an unknown stage, a non-image file, a path outside the house, or a bad day, line or finding, and keeps the rest", async () => {
    write({
      photos: [
        { stage: "before", file: "renders/a.png" },
        { stage: "Before_Work", file: "renders/a.png" },
        { stage: "before_work", file: "renders/notes.txt" },
        { stage: "before_work", file: "../secret.png" },
        { stage: "before_work", file: "/etc/passwd.png" },
        { stage: "before_work", file: "renders/../../up.png" },
        { stage: "before_work" },
        null,
        { stage: "before_work", file: "renders/a.png", captureDay: -1 },
        { stage: "before_work", file: "renders/a.png", captureDay: 1.5 },
        { stage: "inspection", file: "renders/a.png", inspectionLine: "roof_colour" },
        { stage: "inspection", file: "renders/a.png", finding: "bad" },
        { stage: "decking_repairs", shot: "ok", file: "renders/ok.png" },
      ],
    });
    const got = await readPhotoManifest(dir);
    expect(got?.photos.map((p) => p.shot)).toEqual(["ok"]);
    expect(got?.problems).toEqual([
      "entry_0_unknown_stage",
      "entry_1_unknown_stage",
      "entry_2_file_is_not_an_image",
      "entry_3_file_outside_house",
      "entry_4_file_outside_house",
      "entry_5_file_outside_house",
      "entry_6_file_is_not_an_image",
      "entry_7_unknown_stage",
      "entry_8_bad_capture_day",
      "entry_9_bad_capture_day",
      "entry_10_unknown_inspection_line",
      "entry_11_unknown_finding",
    ]);
  });

  it("answers a manifest that is not JSON, or has no list, with a problem and no photos", async () => {
    write("not json");
    expect(await readPhotoManifest(dir)).toEqual({ photos: [], problems: ["manifest_not_json"] });
    write({ photos: "none" });
    expect(await readPhotoManifest(dir)).toEqual({ photos: [], problems: ["manifest_has_no_entries"] });
  });

  it("reads the real sample house's manifest: 57 photos, every stage the app's own, no problems", async () => {
    const house = join(__dirname, "../../fixtures/sample-missoula/house");
    const got = await readPhotoManifest(house);
    expect(got?.problems).toEqual([]);
    expect(got?.photos).toHaveLength(57);
    const per: Record<string, number> = {};
    for (const p of got!.photos) per[p.stage] = (per[p.stage] ?? 0) + 1;
    expect(per).toEqual({ before_work: 9, inspection: 15, decking_repairs: 5, underlayment_flashing: 5, finished_cleanup: 23 });
  });
});
