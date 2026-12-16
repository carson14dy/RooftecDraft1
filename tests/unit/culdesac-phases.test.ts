// Sample 6: the eleven cul-de-sac homes other than lot 7 through a full roof replacement (BEFORE, DURING, AFTER), rendered by
// scripts/sample-house/culdesac_phases.py. Synthetic homes, not real properties. Each home's measurements stay byte-identical to
// the cul-de-sac fixtures, and every photo slot the app's steps ask for in each phase has a file.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FINDING_KINDS, INSPECTION_LINES } from "../../packages/domain/src/inspection";
import { PHOTO_STAGES, UPLOAD_STAGES } from "../../packages/domain/src/photos";

const DIR = "fixtures/sample-missoula/culdesac-phases";
const HOMES = "fixtures/sample-missoula/culdesac";
const LOTS = [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12];
const PHASES = ["before", "during", "after"] as const;
const SIDES = ["front", "back", "left", "right"];
const COLOURS = ["charcoal", "weathered wood", "brown", "light gray", "terracotta"];

// sha256 of each home's house.rooftec.json and roof-planes.json as main had them before sample 6 (2026-12-16). The replacement
// photos add phase objects and roof material slots after the street is measured; the shapes and the measurements stay the same.
const MEASURED_SHA256: Record<number, [string, string]> = {
  1: ["148abda428b18831cb1901dc41464bd4df644358236cfc78c9ec6c63077ba033", "a8fcb5f85e815a44dbb7f0ee9e96cbd55a84c458187be75d819c48018a3d2657"],
  2: ["d885980e504eaea42e8fea829ba36e2a7ef2d929baf295bb088d3e38d105daa3", "60267e1e2dc105e7ceb9ac4b0a97a768d2724fb69d5474bdb373eff976e739e0"],
  3: ["3869b09d16a6330562d72cefe056ee04961846cbfc4aa0a7da040d2a56265863", "6dcd78e570123cf648d975178ccd0e9771a9a6fb084732d9c7a29040ef4b3635"],
  4: ["ced0b941f573b030b6daedb4e25bd69d8d592f92baf1957656505001d55cf98d", "734728fe83efb4d75e8773574cd4b8acea29f7038ee723d6d67983e61bf2f827"],
  5: ["8e52fa937ea32a8be8791f1c49b93f1e5058c27ab841d21849b6659417d585e5", "68e0a96d7e9e0e62d8602ff6a90d1b6c00919fb7bbdcdb06b9a2e672b7449093"],
  6: ["51a91ff5ee573e0d28e5dbb8b718a05d087bd6d5153a2a9c4ab485752bb4d4a1", "720c1358bfaa8b2433ede40f98944241c624f491e53c18ce501698156f3959db"],
  8: ["1428b0490618349347351ed3a71f285143c10f8cb248f14199db20a082adb2b4", "0681ccab9afbb8bdb14e6190e62069fa7688de84689cec5a0944f2a3a00bc43a"],
  9: ["b5303c9a84148306c8400e8a4783e3a72d2ba988815c535731308b1844b54648", "41dc9ccb34297ee63b0b15a297d0a5720967c43827f7920504d7b2d390414df3"],
  10: ["9d3dc1b867fbbb3d6d3980bc857c733d21aedbdfc038b9a5ec0affc8fba4c4a4", "658d64327ce0f733c4a26d4532678871679cf91f11b2bbba773693629c43afee"],
  11: ["4cffdb47ea40d7fb8210e05038860d681d6b0b577af0d25d2addd5a638323aee", "b844086bfa300a53b35aca03a5ef8c3a50620d9c470794ddd3d5ed7f3be68356"],
  12: ["1b831db52264e813a4dfe03d8214709b8875fcafa1b4709a21bbe029830d7fc8", "3b8bb844a8b5d2f3e7ff5094ed0cbbf41f80206bb393bc3c296ffb0d1173e5c9"],
};

type Photo = {
  phase: (typeof PHASES)[number];
  shot: string;
  stage: string;
  group: string | null;
  inspectionLine: string | null;
  finding: string | null;
  description: string;
  file: string;
  width: number;
  height: number;
  captureDay: number;
  camera: { poseFrom: string; rig: string; device: string; intrinsics: { width: number; height: number; fx: number; fy: number; cx: number; cy: number }; pose: { center: number[]; R: number[][]; t: number[] } };
};
type LotManifest = { synthetic: boolean; lot: number; planes: string[]; beforeColour: string; afterColour: string; fixturesShow: string; measured: Record<string, unknown>; photos: Photo[] };

const lotDir = (n: number) => `lot-${String(n).padStart(2, "0")}`;
const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
const index = read(`${DIR}/manifest.json`) as { synthetic: boolean; lots: Array<{ lot: number; manifest: string; photos: number }> };
const lots = LOTS.map((n) => read(`${DIR}/${lotDir(n)}/manifest.json`) as LotManifest);

function jpegSize(path: string): [number, number] {
  const b = readFileSync(path);
  let i = 2;
  while (i < b.length) {
    const marker = b[i + 1]!;
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  throw new Error(`${path}: no JPEG frame header`);
}

/** The home's planes and features, from its own fixture files (a plain gable has no hip or valley). */
function features(n: number) {
  const planes = (read(`${HOMES}/${lotDir(n)}/roof-planes.json`) as { planes: Array<{ id: string }> }).planes.map((p) => p.id);
  const totals = (read(`${HOMES}/${lotDir(n)}/house.rooftec.json`) as { measured: { valleyFt: number; hipFt: number } }).measured;
  return { planes, valley: totals.valleyFt > 0, hip: totals.hipFt > 0 };
}

/** Lot 7's shot list (fixtures/sample-missoula/house/renders/manifest.json), cut to the home's features. */
function expectedShots(n: number): Record<(typeof PHASES)[number], string[]> {
  const { planes, valley, hip } = features(n);
  const sides = [...SIDES.map((s) => `side-${s}`), ...SIDES.map((s) => `drone-angle-${s}`)];
  const sections = planes.map((p) => `plane-${p}`);
  const dried = planes.find((p) => p !== "main-front" && p !== "main-back");
  return {
    before: [...sides, ...sections, "drone-straight-down", "hail-bruises", "missing-shingles", "creased-tabs", "lifted-ridge-cap", "box-vent-rust",
      "pipe-boot-worn", ...(valley ? ["valley-worn"] : []), "gutter-dent", "access-driveway"],
    during: ["drone-straight-down", "walk-around-front", "dumpster-yard-protection", "plane-main-back", "deck-replaced-sheets", "ice-water-eave",
      ...(valley ? ["valley-ice-water"] : []), "drip-edge", ...(dried ? [`plane-${dried}`] : []), "plane-main-front"],
    after: [...sides, ...sections, "drone-straight-down", "ridge-vent", "pipe-boot", "gutter-drip-edge", ...(valley ? ["valley"] : []),
      ...(hip ? ["hip-and-ridge-caps"] : [])],
  };
}

/** The photo-contract 7a slots each phase must fill. */
function requiredGroups(n: number): Record<(typeof PHASES)[number], string[]> {
  const { planes, valley } = features(n);
  const sides = SIDES.map((s) => `side:${s}`);
  const sections = planes.map((p) => `roof-section:${p}`);
  const v = valley ? ["accessory:valley-left"] : [];
  return {
    before: [...sides, "drone:angle", "drone:straight-down", ...sections, "accessory:ridge", "accessory:box-vent-1", "accessory:plumbing-vent-1", "accessory:gutter-front", ...v],
    during: ["side:front", "drone:straight-down", "roof-section:main-back", "roof-section:main-front", "accessory:eaves", "accessory:drip-edge", ...v],
    after: [...sides, "drone:angle", "drone:straight-down", ...sections, "accessory:ridge", "accessory:plumbing-vent-1", "accessory:gutter-front", ...v],
  };
}

const PHASE_STAGES = { before: ["before_work", "inspection"], during: ["decking_repairs", "underlayment_flashing"], after: ["finished_cleanup"] };
const PHASE_LINES = { before: ["ventilation", "flashing", "gutters", "access"], during: ["access", "decking", "flashing"], after: [] as string[] };

describe("sample 6: the cul-de-sac homes through a full roof replacement", () => {
  it("covers the eleven homes other than the sample house", () => {
    expect(index.synthetic).toBe(true);
    expect(index.lots.map((l) => l.lot)).toEqual(LOTS);
    for (const [i, l] of index.lots.entries()) {
      expect(l.manifest).toBe(`${lotDir(l.lot)}/manifest.json`);
      expect(l.photos).toBe(lots[i]!.photos.length);
    }
  });

  it("keeps each home's shape and measurements byte-identical to the cul-de-sac fixtures", () => {
    const street = read(`${HOMES}/manifest.json`) as { lots: Array<{ lot: number; measured: unknown }> };
    for (const m of lots) {
      const d = `${HOMES}/${lotDir(m.lot)}`;
      expect([sha(`${d}/house.rooftec.json`), sha(`${d}/roof-planes.json`)], `lot ${m.lot}`).toEqual(MEASURED_SHA256[m.lot]);
      expect(m.measured, `lot ${m.lot}`).toEqual(read(`${d}/house.rooftec.json`).measured);
      expect(m.measured, `lot ${m.lot}`).toEqual(street.lots.find((l) => l.lot === m.lot)!.measured);
      expect(m.planes, `lot ${m.lot}`).toEqual(read(`${d}/roof-planes.json`).planes.map((p: { id: string }) => p.id));
    }
  });

  it("gives each home an old and a new roof colour from the street's palette", () => {
    for (const m of lots) {
      expect(m.synthetic).toBe(true);
      expect(COLOURS).toContain(m.beforeColour);
      expect(COLOURS).toContain(m.afterColour);
      expect(m.beforeColour, `lot ${m.lot}`).not.toBe(m.afterColour);
      expect(["before", "after"]).toContain(m.fixturesShow);
    }
  });

  it("fills every photo slot each phase asks for, with a file", () => {
    for (const m of lots) {
      const shots = expectedShots(m.lot);
      const groups = requiredGroups(m.lot);
      for (const phase of PHASES) {
        const mine = m.photos.filter((p) => p.phase === phase);
        expect(mine.map((p) => p.shot), `lot ${m.lot} ${phase}`).toEqual(shots[phase]);
        for (const p of mine) {
          expect(PHASE_STAGES[phase], `lot ${m.lot} ${p.file}`).toContain(p.stage);
          expect(statSync(`${DIR}/${lotDir(m.lot)}/${p.file}`).size, p.file).toBeGreaterThan(0);
        }
        for (const stage of PHASE_STAGES[phase]) expect(mine.some((p) => p.stage === stage), `lot ${m.lot} ${phase} ${stage}`).toBe(true);
        for (const group of groups[phase]) expect(mine.some((p) => p.group === group), `lot ${m.lot} ${phase} ${group}`).toBe(true);
        for (const line of PHASE_LINES[phase]) expect(mine.some((p) => p.inspectionLine === line), `lot ${m.lot} ${phase} ${line}`).toBe(true);
      }
      expect(m.photos.filter((p) => p.phase === "before" && p.finding === "pre_existing_damage").length, `lot ${m.lot}`).toBeGreaterThanOrEqual(5);
      // Every required closeout stage has photos (photo-contract 7).
      for (const stage of Object.keys(PHOTO_STAGES)) expect(m.photos.some((p) => p.stage === stage), `lot ${m.lot} ${stage}`).toBe(true);
    }
  });

  it("files every photo under the app's own keys, with its true pose and size", () => {
    for (const m of lots) {
      const files = new Set<string>();
      for (const p of m.photos) {
        const where = `${lotDir(m.lot)}/${p.file}`;
        expect(Object.keys(UPLOAD_STAGES), where).toContain(p.stage);
        if (p.inspectionLine !== null) expect(Object.keys(INSPECTION_LINES), where).toContain(p.inspectionLine);
        if (p.finding !== null) expect(Object.keys(FINDING_KINDS), where).toContain(p.finding);
        if (p.group !== null) expect(p.group, where).toMatch(/^(side:(front|back|left|right)|roof-section:[a-z-]+|accessory:[a-z0-9-]+|drone:(angle|straight-down))$/);
        expect(p.file).toBe(`${p.phase}/${p.shot}.jpg`);
        expect(p.captureDay).toBe({ before: 0, during: 1, after: 2 }[p.phase]);
        expect(p.description.length, where).toBeGreaterThan(10);
        expect(files.has(p.file), where).toBe(false);
        files.add(p.file);
        expect(jpegSize(`${DIR}/${where}`), where).toEqual([p.width, p.height]);
        const k = p.camera.intrinsics;
        expect([k.width, k.height], where).toEqual([p.width, p.height]);
        expect(Math.abs(k.cx - p.width / 2), where).toBeLessThan(1);
        expect(Math.abs(k.cy - p.height / 2), where).toBeLessThan(1);
        expect(Math.abs(k.fx / k.fy - 1), where).toBeLessThan(0.01);
        expect(["rig", "look-at on the roof model"]).toContain(p.camera.poseFrom);
        const { R, t, center } = p.camera.pose;
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 3; j++) {
            const d = R[i]![0]! * R[j]![0]! + R[i]![1]! * R[j]![1]! + R[i]![2]! * R[j]![2]!;
            expect(d, where).toBeCloseTo(i === j ? 1 : 0, 6);
          }
          expect(t[i], where).toBeCloseTo(-(R[i]![0]! * center[0]! + R[i]![1]! * center[1]! + R[i]![2]! * center[2]!), 6);
        }
      }
      // Every image on disk is in the manifest.
      const onDisk = PHASES.flatMap((ph) => readdirSync(`${DIR}/${lotDir(m.lot)}/${ph}`).map((f) => `${ph}/${f}`));
      expect(onDisk.sort(), `lot ${m.lot}`).toEqual([...files].sort());
    }
  });

  it("stays inside its size budget and names no address", () => {
    let total = 0;
    const walk = (d: string): void => {
      for (const f of readdirSync(d)) {
        const p = `${d}/${f}`;
        if (statSync(p).isDirectory()) walk(p);
        else {
          total += statSync(p).size;
          if (f.endsWith(".jpg")) expect(statSync(p).size, p).toBeLessThan(200_000);
          if (/\.(json|md)$/.test(f)) expect(readFileSync(p, "utf8"), p).not.toMatch(/\b\d{2,5}\s+\w+\s+(Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Way|Place|Pl)\b/i);
        }
      }
    };
    walk(DIR);
    expect(total).toBeLessThan(15_000_000);
  });
});
