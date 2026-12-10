// Roof Layer Studio file reader (draft 1). Pure: no I/O, no clock.
// Two documents are read: the studio project file (.rooftec.json) and the pipeline's per-house detail.json.
// Only the shape (field names, units) is matched; no code is copied (blender-suite has no licence file). Sources:
//   carson14dy/blender-suite@ac02c0b property-model-pipeline/scripts/studio/package_house.py
//     (detail_json, verified_block, sigma_block);
//   carson14dy/blender-skills, branch claude/missoula-project, handoffs/studio-lab/site/js/project-file.js
//     (buildProject, parseProject) and quote.js (toQuantities).
// Carson, 2026-12-10: "Make sure it's just a copy." The copy and the original drift independently.
// Format note: docs/reference/roof-layer-studio-format.md. Unknown is not zero: a missing, invalid or 0 studio value
// stays unknown (value null). Address, lat/lon, selections, product names and item prices are never carried over.

export const STUDIO_FORMAT = "rooftec-studio-project";
export const STUDIO_VERSIONS_READ = [1] as const;

export const STUDIO_DETAIL_FORMAT = "property-model-pipeline-detail";

export type StudioLineKind =
  | "roof_area" | "eave" | "rake" | "ridge" | "hip" | "valley"
  | "step_flashing" | "headwall" | "drip_edge"
  | "waste_pct" | "pitch";
export const CONFIRMABLE_KINDS: readonly StudioLineKind[] = ["roof_area", "eave", "rake", "ridge", "hip", "valley"];

export type StudioLine = {
  kind: StudioLineKind;
  /** Rooftec-unit value, or null for unknown. */
  value: number | null;
  unit: "sq_ft" | "in" | "pct" | "in12";
  label: "draft" | "illustrative";
  studioZero: boolean;
  note: string | null;
  /** The raw number from the file (feet, sq ft, pct or in12), or null. */
  studioValue: number | null;
  /** Studio sigma in the line's own unit, or null when the file gives none. */
  uncertainty: number | null;
};
export type StudioEstimateRow = { store: string; amountCents: number | null; status: string | null };
export type StudioEstimate = { savedOn: string | null; rows: StudioEstimateRow[] };
export type ParsedStudioExport = {
  format: typeof STUDIO_FORMAT | typeof STUDIO_DETAIL_FORMAT;
  version: 1;
  name: string;
  savedAt: string | null;
  houseSource: "preset" | "glb" | "unknown";
  tier: string;
  lines: StudioLine[];
  estimate: StudioEstimate;
  /** Detail files: sources then caveats. Project files: empty. */
  notes: string[];
};

const ZERO_NOTE = "The source writes 0 for a line it has not measured; Rooftec keeps it unknown until a person confirms it.";
const UNUSABLE_NOTE = "The studio value was unusable (negative or not a number); Rooftec keeps it unknown.";
const UNKNOWN_HOUSE_NOTE = "The file does not say which house it was measured on; Rooftec treats it as illustrative.";
const NO_PITCH_NOTE = "Per-face pitches are in the studio's measure block; draft 1 shows none.";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function describe(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "an array";
  return typeof v === "string" ? `"${v.slice(0, 40)}"` : typeof v;
}

const versionError = (v: unknown) =>
  `This file was saved by Roof Layer Studio format version ${typeof v === "string" ? `"${v}"` : String(v)}; Rooftec reads version ${STUDIO_VERSIONS_READ.join(", ")}. Ask for a Rooftec update before importing it.`;

const M2_TO_FT2 = 10.7639;
const round2 = (n: number) => Math.round(n * 100) / 100;

function parseDetail(raw: Record<string, unknown>): { ok: true; export: ParsedStudioExport } | { ok: false; errors: string[] } {
  for (const key of ["version", "formatVersion"]) {
    if (raw[key] !== undefined && raw[key] !== 1) return { ok: false, errors: [versionError(raw[key])] };
  }
  const verified = raw.verified as Record<string, unknown>;
  const sigma = isObj(raw.sigma) ? raw.sigma : {};
  const lines: StudioLine[] = [];
  const zeroAware = (kind: StudioLineKind, unit: StudioLine["unit"], n: unknown, convert: (n: number) => number, sig: number | null) => {
    let value: number | null = null;
    let studioZero = false;
    let note: string | null = null;
    if (isNum(n) && n > 0) value = convert(n);
    else if (isNum(n) && n === 0) {
      studioZero = true;
      note = ZERO_NOTE;
    } else if (n !== null && n !== undefined) note = UNUSABLE_NOTE;
    lines.push({ kind, value, unit, label: "draft", studioZero, note, studioValue: isNum(n) ? n : null, uncertainty: sig });
  };
  const sigOf = (key: string, factor: (s: number) => number): number | null => {
    const s = sigma[key];
    return isNum(s) && s > 0 ? round2(factor(s)) : null;
  };
  const areaFt2 = verified.areaFt2;
  const areaM2 = verified.areaM2;
  if (isNum(areaFt2)) zeroAware("roof_area", "sq_ft", areaFt2, Math.round, sigOf("areaM2", (s) => s * M2_TO_FT2));
  else zeroAware("roof_area", "sq_ft", areaM2, (m) => Math.round(m * M2_TO_FT2), sigOf("areaM2", (s) => s * M2_TO_FT2));
  const edges: [StudioLineKind, string][] = [
    ["eave", "eaveM"], ["rake", "rakeM"], ["ridge", "ridgeM"], ["hip", "hipM"], ["valley", "valleyM"],
    ["step_flashing", "stepFlashingM"], ["headwall", "headwallM"], ["drip_edge", "dripEdgeM"],
  ];
  for (const [kind, key] of edges) {
    zeroAware(kind, "in", verified[key], (m) => Math.round(m / 0.0254), sigOf(key, (s) => s / 0.0254));
  }
  const wp = verified.wasteSuggestedPct;
  lines.push({
    kind: "waste_pct",
    value: isNum(wp) && wp >= 0 ? round2(wp) : null,
    unit: "pct",
    label: "draft",
    studioZero: false,
    note: isNum(wp) && wp >= 0 ? null : "The source gave no usable waste percentage.",
    studioValue: isNum(wp) ? wp : null,
    uncertainty: null,
  });
  const rises = (raw.facets as unknown[]).map((f) => (isObj(f) ? f.rise : undefined)).filter(isNum);
  let best: number | null = null;
  if (rises.length > 0) {
    const counts = new Map<number, number>();
    for (const r of rises) counts.set(r, (counts.get(r) ?? 0) + 1);
    best = rises[0]!;
    for (const [r, c] of counts) if (c > counts.get(best)! || (c === counts.get(best) && r > best)) best = r;
  }
  lines.push({
    kind: "pitch",
    value: best,
    unit: "in12",
    label: "draft",
    studioZero: false,
    note: best === null ? "The source gave no roof plane pitches." : `${rises.length} roof planes`,
    studioValue: best,
    uncertainty: null,
  });
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const notes = [...strings(raw.sources), ...strings(raw.caveats)]
    .map((x) => x.trim().slice(0, 300))
    .filter((x) => x.length > 0)
    .slice(0, 20);
  const generated = str(raw.generated);
  const name = (str(raw.label) ?? "").trim().slice(0, 200);
  return {
    ok: true,
    export: {
      format: STUDIO_DETAIL_FORMAT,
      version: 1,
      name: name || "Untitled roof",
      savedAt: generated !== null && !Number.isNaN(Date.parse(generated)) ? generated : null,
      houseSource: "glb",
      tier: "measured model",
      lines,
      estimate: { savedOn: null, rows: [] },
      notes,
    },
  };
}

export function parseStudioExport(
  input: string | unknown,
): { ok: true; export: ParsedStudioExport } | { ok: false; errors: string[] } {
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch {
      return { ok: false, errors: ["This file is not valid JSON. Expected a Roof Layer Studio project file (.rooftec.json)."] };
    }
  }
  if (!isObj(raw)) {
    return { ok: false, errors: [`Expected a JSON object (a Roof Layer Studio project file); found ${describe(raw)}.`] };
  }
  if (raw.format !== STUDIO_FORMAT) {
    if (typeof raw.modelFrame === "string" && isObj(raw.verified) && Array.isArray(raw.facets)) return parseDetail(raw);
    return {
      ok: false,
      errors: ["This file is not a Roof Layer Studio file (a project .rooftec.json or a measured-model detail.json)."],
    };
  }
  const v = raw.version;
  if (typeof v !== "number" || !Number.isInteger(v)) {
    return { ok: false, errors: [`The file's version must be a whole number (Rooftec reads version ${STUDIO_VERSIONS_READ.join(", ")}); found ${v === undefined ? "none" : describe(v)}.`] };
  }
  if (!(STUDIO_VERSIONS_READ as readonly number[]).includes(v)) {
    return {
      ok: false,
      errors: [`This file was saved by Roof Layer Studio format version ${v}; Rooftec reads version ${STUDIO_VERSIONS_READ.join(", ")}. Ask for a Rooftec update before importing it.`],
    };
  }
  if (!isObj(raw.measured)) {
    return { ok: false, errors: [`The file has no "measured" block (an object of measured totals); found ${raw.measured === undefined ? "none" : describe(raw.measured)}.`] };
  }
  const measured = raw.measured;
  const house = isObj(raw.house) ? raw.house : {};
  const measure = isObj(raw.measure) ? raw.measure : {};

  const houseSource: ParsedStudioExport["houseSource"] =
    house.source === "preset" ? "preset" : house.source === "glb" ? "glb" : "unknown";
  const label: StudioLine["label"] = houseSource === "glb" ? "draft" : "illustrative";
  const houseNote = houseSource === "unknown" ? UNKNOWN_HOUSE_NOTE : null;
  const join = (...n: (string | null)[]) => n.filter((x): x is string => !!x).join(" ") || null;

  const lines: StudioLine[] = [];
  const measuredLine = (kind: StudioLineKind, key: string, unit: StudioLine["unit"], convert: (n: number) => number) => {
    const n = measured[key];
    let value: number | null = null;
    let studioZero = false;
    let note: string | null = null;
    if (isNum(n) && n > 0) value = convert(n);
    else if (isNum(n) && n === 0) {
      studioZero = true;
      note = ZERO_NOTE;
    } else if (isNum(n) || (n !== null && n !== undefined)) note = UNUSABLE_NOTE;
    lines.push({ kind, value, unit, label, studioZero, note: join(note, houseNote), studioValue: isNum(n) ? n : null, uncertainty: null });
  };
  measuredLine("roof_area", "areaSqft", "sq_ft", (n) => Math.round(n));
  for (const k of ["eave", "rake", "ridge", "hip", "valley"] as const) measuredLine(k, `${k}Ft`, "in", (n) => Math.round(n * 12));

  // Waste: reference only.
  const waste = isObj(raw.waste) ? raw.waste : {};
  const wp = waste.pct;
  lines.push({
    kind: "waste_pct",
    value: isNum(wp) && wp >= 0 ? Math.round(wp * 100) / 100 : null,
    unit: "pct",
    label,
    studioZero: false,
    note: isNum(wp) && wp >= 0 ? null : "The studio gave no usable waste percentage.",
    studioValue: isNum(wp) ? wp : null,
    uncertainty: null,
  });

  // Pitch: reference only.
  const gauges = isObj(measure.gauges) ? Object.values(measure.gauges).filter(isNum) : [];
  let pitch: StudioLine;
  if (houseSource === "preset" && isNum(house.pitch) && house.pitch >= 0) {
    pitch = { kind: "pitch", value: house.pitch, unit: "in12", label: "illustrative", studioZero: false, note: "Pitch of the studio's sample house.", studioValue: house.pitch, uncertainty: null };
  } else if (gauges.length > 0) {
    const counts = new Map<number, number>();
    for (const g of gauges) counts.set(g, (counts.get(g) ?? 0) + 1);
    let best = gauges[0]!;
    for (const [g, c] of counts) if (c > counts.get(best)! || (c === counts.get(best) && g > best)) best = g;
    pitch = { kind: "pitch", value: best, unit: "in12", label, studioZero: false, note: `Field gauge readings: ${gauges.length} faces`, studioValue: best, uncertainty: null };
  } else {
    pitch = { kind: "pitch", value: null, unit: "in12", label: "illustrative", studioZero: false, note: NO_PITCH_NOTE, studioValue: null, uncertainty: null };
  }
  lines.push(pitch);

  // Estimate: internal reference only.
  const snap = isObj(raw.priceSnapshot) ? raw.priceSnapshot : null;
  const rows: StudioEstimateRow[] = [];
  if (snap && isObj(snap.totals)) {
    for (const [store, t] of Object.entries(snap.totals)) {
      const e = isObj(t) ? t : {};
      rows.push({
        store,
        amountCents: isNum(e.amount) && e.amount >= 0 ? Math.round(e.amount * 100) : null,
        status: str(e.status),
      });
    }
  }
  const savedAtRaw = str(raw.savedAt);
  const name = (str(raw.name) ?? "").trim().slice(0, 200);
  return {
    ok: true,
    export: {
      format: STUDIO_FORMAT,
      version: 1,
      name: name || "Untitled roof",
      savedAt: savedAtRaw !== null && !Number.isNaN(Date.parse(savedAtRaw)) ? savedAtRaw : null,
      houseSource,
      tier: typeof measure.tier === "string" && measure.tier.trim() ? measure.tier.trim() : "desk",
      lines,
      estimate: { savedOn: snap ? str(snap.savedOn) : null, rows },
      notes: [],
    },
  };
}

export function studioSourceLabel(p: { version: number; tier: string; savedAt: string | null }): string {
  const date = p.savedAt && /^\d{4}-\d{2}-\d{2}/.test(p.savedAt) ? p.savedAt.slice(0, 10) : "date unknown";
  return `Roof Layer Studio v${p.version}, ${p.tier}, ${date}`;
}

export function isConfirmable(line: StudioLine): boolean {
  return CONFIRMABLE_KINDS.includes(line.kind) && line.label === "draft" && line.value !== null;
}
