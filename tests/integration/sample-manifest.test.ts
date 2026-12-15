import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readPhotoManifest } from "../../server/sample-job";

// Sample 2, photos: the sample house's renders/manifest.json decides which render goes into which phase. Synthetic manifests in a temp folder, no images
// committed (the files are named, not read: the mapping only checks the names).

describe("sample 2: the render manifest", () => {
  let dir: string;
  const write = (manifest: unknown) => writeFileSync(join(dir, "manifest.json"), typeof manifest === "string" ? manifest : JSON.stringify(manifest));
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "rooftec-manifest-"));
    mkdirSync(dir, { recursive: true });
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("is null without a manifest (the caller falls back to the images in the folder)", async () => {
    expect(await readPhotoManifest(join(dir, "nowhere"))).toBeNull();
  });

  it("maps each entry to its phase, in the manifest's order, with absolute paths inside renders/", async () => {
    write([
      { phase: "before_work", shot: "front", slot: "a", file: "front.png" },
      { phase: "finished_cleanup", shot: "front-new", slot: "b", file: "sub/front-new.JPG" },
      { phase: "underlayment_flashing", shot: "ridge", slot: "c", file: "ridge.jpeg" },
      { phase: "decking_repairs", shot: "deck", slot: "d", file: "deck.png" },
    ]);
    const got = await readPhotoManifest(dir);
    expect(got?.problems).toEqual([]);
    expect(got?.photos.map((p) => [p.phase, p.shot, p.slot, p.path])).toEqual([
      ["before_work", "front", "a", join(dir, "front.png")],
      ["finished_cleanup", "front-new", "b", join(dir, "sub", "front-new.JPG")],
      ["underlayment_flashing", "ridge", "c", join(dir, "ridge.jpeg")],
      ["decking_repairs", "deck", "d", join(dir, "deck.png")],
    ]);
  });

  it("also reads {entries: [...]}", async () => {
    write({ entries: [{ phase: "before_work", shot: "s", slot: "x", file: "a.png" }] });
    expect((await readPhotoManifest(dir))?.photos).toHaveLength(1);
  });

  it("holds an entry with an unknown phase, a non-image file or a path outside renders/, and keeps the rest", async () => {
    write([
      { phase: "inspection", shot: "s", slot: "x", file: "a.png" },
      { phase: "Before_Work", shot: "s", slot: "x", file: "a.png" },
      { phase: "before_work", shot: "s", slot: "x", file: "notes.txt" },
      { phase: "before_work", shot: "s", slot: "x", file: "../secret.png" },
      { phase: "before_work", shot: "s", slot: "x", file: "/etc/passwd.png" },
      { phase: "before_work", shot: "s", slot: "x", file: "sub/../../up.png" },
      { phase: "before_work", shot: "s", slot: "x" },
      null,
      { phase: "decking_repairs", shot: "ok", slot: "y", file: "ok.png" },
    ]);
    const got = await readPhotoManifest(dir);
    expect(got?.photos.map((p) => p.shot)).toEqual(["ok"]);
    expect(got?.problems).toEqual([
      "entry_0_unknown_phase",
      "entry_1_unknown_phase",
      "entry_2_file_is_not_an_image",
      "entry_3_file_outside_renders",
      "entry_4_file_outside_renders",
      "entry_5_file_outside_renders",
      "entry_6_file_is_not_an_image",
      "entry_7_unknown_phase",
    ]);
  });

  it("answers a manifest that is not JSON, or has no list, with a problem and no photos", async () => {
    write("not json");
    expect(await readPhotoManifest(dir)).toEqual({ photos: [], problems: ["manifest_not_json"] });
    write({ photos: [] });
    expect(await readPhotoManifest(dir)).toEqual({ photos: [], problems: ["manifest_has_no_entries"] });
  });
});
