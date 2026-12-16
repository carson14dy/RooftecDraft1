// The Measure page's sheets (A30 T4a): what the board's popups (PG-SEC, PG-COR, PG-RET, PG-STR, PG-EDGE and the row menu PG-RM) read, and what Save does,
// from the job's own data. Pure: no I/O of its own (a save is a function of an injected `fetch`, ./writes-measure.ts), no clock, no design logic imported (the
// meaning of each key follows the sample board's app/sample/measure-design.ts, once app/ui/legacy/Project-Measure.logic.ts, pgSheetVals, read and not imported).
//
// A sheet never accepts a field the server drops (decision 5, docs/briefs/a30-measure-screen.md). What the board draws and the server has no place for:
//   * Note (a section's free note, "Source note" on the Add section sheet): no column and no server field. Its input is drawn and reads blank; typing in it changes nothing.
//   * Hips (edges): the board's one "Ridge and hip" row writes the ridge only. Hips are held.
//   * Correcting an edge or count on file: the sheet has no reason field, so the page asks for the one shared reason in a dialog before it sends.
//   * Edges and counts of a second structure: the sheet has no structure choice. It writes the first structure's. Held.
//   * Leaving a whole structure out of scope: held (engine contract). The bag draws no control for it.
import { ordinaryMethodFor } from "@rooftec/domain";
import type { Bag } from "../../../ui/runtime";
import { kitLive } from "../../../shell/kit-text";
import { ANSWER_WORD, FINDING_WORD, fromHundredths, HIDDEN_WORD, hundredths, type InspectionBody, type MeasurementV, pitchOf, riseText, type SectionV, type StructureV } from "./bag";
import { t, tp } from "./words";
import type { AreaIn, BatchItem, Done, Fetch, Label, PitchIn, SectionEdit, Ticket } from "./writes-measure";
import { recordAnswer, recordFinding, reportHidden } from "./writes-inspection";
import type { WarningView } from "../../../lib/acknowledge";
import { addSection, addStructure, correctArea, correctPitch, editSection, isStale, retractArea, retractPitch, saveEdges } from "./writes-measure";

export type Pop = "PG-RM" | "PG-SEC" | "PG-COR" | "PG-RET" | "PG-STR" | "PG-EDGE" | "PG-NOTE" | "PG-FIND" | "PG-HC";
export type Fields = Record<string, string>;
export interface Stale {
  changedBy: string | null;
  changedAt: string | null;
}
/** What the person has open: one sheet, what is typed in it, what is wrong with it, and whether a save is running or met a 409. */
export interface Sheet {
  pop: Pop | null;
  rm: string;
  F: Fields;
  E: Fields;
  msg: string;
  busy: boolean;
  stale: Stale | null;
  staleOk: boolean;
  anchor: string;
}
export const NO_SHEET: Sheet = { pop: null, rm: "", F: {}, E: {}, msg: "", busy: false, stale: null, staleOk: false, anchor: "" };

export const HOW_GAUGE = "Gauge on the roof";
export const HOW_TYPED = "Typed from a report";
const AREA_ROOF = "Sloped area on the roof";
const AREA_FOOT = "Footprint";
const EDGE_GAUGE = "Taped and counted on the roof";
const SYSTEMS: Record<string, string> = { "asphalt shingle": "asphalt_shingle", "low slope": "low_slope", metal: "metal", other: "other" };
const SYSTEM_TEXT: Record<string, string> = { asphalt_shingle: "asphalt shingle", low_slope: "low slope", metal: "metal", other: "other" };
const EDGE_ROWS: ReadonlyArray<readonly [string, string, "eave" | "rake" | "ridge" | "valley"]> = [["eaves", "Eaves", "eave"], ["rakes", "Rakes", "rake"], ["ridge", "Ridge and hip", "ridge"], ["valleys", "Valleys", "valley"]];
const COUNT_ROWS: ReadonlyArray<readonly [string, "roof_vent" | "pipe_boot"]> = [["vents", "roof_vent"], ["boots", "pipe_boot"]];
const noop = () => {};
const trim = (s: string | undefined) => (s ?? "").trim();
/** Square feet as text with exactly two decimals ("1840" and "1840.00" are the same area), for comparing by whole hundredths. */
const two = (v: string | number): string => {
  const [w = "0", f = ""] = String(v).trim().split(".");
  return `${w}.${(f + "00").slice(0, 2)}`;
};
const sameArea = (a: string | number, b: string | number): boolean => hundredths(two(a)) === hundredths(two(b));

// ---------- reading the job ----------

const sectionsOf = (b: InspectionBody): SectionV[] => b.measure.structures.flatMap((s) => s.sections);
export const findSection = (b: InspectionBody, id: string): SectionV | null => sectionsOf(b).find((s) => s.id === id) ?? null;
const headOf = (c: { current: { known: boolean } & Partial<{ value: MeasurementV }>; headId: string | null }): (MeasurementV & { footprintEdge?: string }) | null => (c.current.known && c.current.value ? c.current.value : null);
/** The chain that gives a section its area: the sloped area when there is one, else the footprint. */
function areaChain(s: SectionV): { kind: "roof_area" | "plan_area"; head: (MeasurementV & { footprintEdge?: string }) | null; headId: string | null } {
  const roof = headOf(s.roofArea as never);
  if (roof) return { kind: "roof_area", head: roof, headId: s.roofArea.headId };
  const plan = headOf(s.planArea as never);
  if (plan) return { kind: "plan_area", head: plan, headId: s.planArea.headId };
  return { kind: "roof_area", head: null, headId: null };
}
const pitchIn = (s: SectionV): PitchIn | null => {
  const p = s.pitchText;
  if (p.exact !== null && p.exact !== undefined && String(p.exact) !== "") return { kind: "exact", rise: riseText(p.exact) };
  if (p.low !== null && p.low !== undefined && p.high !== null && p.high !== undefined) return { kind: "range", low: riseText(p.low), high: riseText(p.high) };
  return null;
};
const samePitch = (a: PitchIn | null, b: PitchIn | null): boolean => !!a && !!b && a.kind === b.kind && (a.kind === "exact" ? a.rise === (b as typeof a).rise : a.low === (b as typeof a).low && a.high === (b as typeof a).high);
const pitchWord = (p: PitchIn | null) => (!p ? t("unknown") : p.kind === "exact" ? `${p.rise}/12` : `${p.low} to ${p.high}/12`);
const labelOf = (how: string | undefined): Label => (how === HOW_TYPED ? "entered" : "measured");
const wholeIn = (s: string | undefined): number | null | undefined => (trim(s) === "" ? null : /^\d{1,2}$/.test(trim(s)) ? Number(trim(s)) : undefined);

// ---------- opening a sheet ----------

const BLANK: Fields = { name: "", struct: "", pmode: "one", rise: "", rise2: "", how: HOW_GAUGE, area: AREA_ROOF, sqft: "", traced: "walls", eave: "", stories: "", layers: "", system: "", note: "", why: "", mode: "new", key: "", field: "sq", val: "", kind: "", vents: "", boots: "", waste: "" };

/**
 * Whether the add-section sheet offers "This total includes waste": a roof area typed from a report, where the section has no area on file yet
 * (a correction carries what the first one said, above). A deviation from the design, which has no such box: Carson, 2026-12-10, A30 question 3.
 */
export function wasteBoxOn(F: Fields, s0: SectionV | null): boolean {
  return F.how === HOW_TYPED && F.area === AREA_ROOF && !(s0 && areaChain(s0).head);
}

/** The same question for the open sheet: the Measure page draws the box where this is true. */
export const wasteBoxShown = (F: Fields, b: InspectionBody): boolean => wasteBoxOn(F, F.mode === "edit" ? findSection(b, F.key ?? "") : null);

/** PG-SEC: a new section on a structure, or the fields of one on file. */
export function secFields(b: InspectionBody, sectionId: string | null, structureId: string | null): Fields {
  const s = sectionId ? findSection(b, sectionId) : null;
  if (!s) return { ...BLANK, struct: structureId ?? b.measure.structures[0]?.id ?? "" };
  const p = pitchIn(s);
  const ar = areaChain(s);
  return {
    ...BLANK, mode: "edit", key: s.id, name: s.name, struct: s.structureId, pmode: p?.kind === "range" ? "range" : "one", rise: p ? (p.kind === "exact" ? p.rise : p.low) : "", rise2: p?.kind === "range" ? p.high : "",
    how: (s.pitchLabel ?? (ar.head?.label ?? "measured")) === "entered" ? HOW_TYPED : HOW_GAUGE, area: ar.kind === "plan_area" ? AREA_FOOT : AREA_ROOF, sqft: ar.head?.value ?? "",
    traced: ar.head?.footprintEdge === "drip_line" ? "drip line" : "walls", eave: s.eaveOverhangIn === null || s.eaveOverhangIn === undefined ? "" : String(s.eaveOverhangIn),
    stories: s.stories === null ? "" : String(s.stories), layers: s.layers === null ? "" : String(s.layers), system: s.system ? (SYSTEM_TEXT[s.system] ?? "") : "",
  };
}
export const corFields = (s: SectionV): Fields => ({ ...BLANK, key: s.id, field: areaChain(s).head ? "sq" : "pitch" });
export const strFields = (): Fields => ({ ...BLANK });
/** PG-EDGE: the first structure's edges and counts on file, as feet and inches and counts. */
export function edgeFields(b: InspectionBody): Fields {
  const st = b.measure.structures[0];
  const out: Fields = { ...BLANK, how: EDGE_GAUGE };
  if (!st) return out;
  for (const [k, , kind] of EDGE_ROWS) {
    const c = st.edges[kind]?.current;
    const inches = c && c.known && c.value.value !== null ? Number(c.value.value) : NaN;
    if (Number.isFinite(inches)) {
      out[`${k}Ft`] = String(Math.floor(inches / 12));
      out[`${k}In`] = inches % 12 ? String(inches % 12) : "";
    }
  }
  for (const [k, kind] of COUNT_ROWS) {
    const c = st.counts[kind]?.current;
    if (c && c.known && c.value.value !== null) out[k] = String(Number(c.value.value));
  }
  const m = [...Object.values(st.edges), ...Object.values(st.counts)].map((c) => c.current).find((c) => c.known);
  if (m && m.known && m.value.label === "entered") out.how = HOW_TYPED;
  return out;
}

// ---------- what a save does ----------

/** What a Save found: the fields that are wrong (nothing is sent), or the write to make and what to say when it went through. */
export type Plan =
  | { E: Fields; msg?: string }
  | { E?: undefined; run: (f: Fetch, projectId: string, k: Ticket, reason?: string) => Promise<Done>; done: string; /** The save replaces values on file and the sheet has no reason field: the page asks for one first. */ needsReason?: boolean };

type Rise = { blank: true } | { err: string } | { n: number; text: string };
function rise(v: string | undefined): Rise {
  const s = trim(v);
  if (!s) return { blank: true };
  if (!/^\d+(\.\d+)?$/.test(s)) return { err: t("Enter the rise as a number, like 6 or 6.5.") };
  if ((s.split(".")[1] ?? "").length > 2) return { err: t("Enter at most two decimals; a pitch is never rounded.") };
  const text = riseText(s);
  const n = hundredths(text) ?? 0;
  if (n > 2400) return { err: t("Enter a rise of 24 or less.") };
  return { n, text };
}
const isN = (r: Rise): r is { n: number; text: string } => "n" in r;

/** The pitch the fields say, with the errors it has. */
function pitchOfFields(F: Fields, E: Fields): PitchIn | null {
  const a = rise(F.rise);
  const b = F.pmode === "range" ? rise(F.rise2) : null;
  if ("err" in a) E.rise = a.err;
  if (b && "err" in b) E.rise2 = b.err;
  if (b && !("err" in a) && !("err" in b) && !!("blank" in a) !== !!("blank" in b)) E.rise2 = t("Enter both ends of the range, or leave both blank.");
  if (b && isN(a) && isN(b) && b.n <= a.n) E.rise2 = t("The second rise must be higher than the first.");
  if (E.rise || E.rise2 || "blank" in a) return null;
  return b && isN(b) ? { kind: "range", low: (a as { text: string }).text, high: b.text } : { kind: "exact", rise: (a as { text: string }).text };
}

/** PG-SEC: the section sheet's Save. */
export function planSection(F: Fields, b: InspectionBody): Plan {
  const E: Fields = {};
  const s0 = F.mode === "edit" ? findSection(b, F.key ?? "") : null;
  if (F.mode === "edit" && !s0) return { E, msg: t("This section is not on the job any more. Reload the page.") };
  const name = trim(F.name);
  if (!name) E.name = t("Name the section, like Front or Garage.");
  else if (sectionsOf(b).some((s) => s.name.toLowerCase() === name.toLowerCase() && s.id !== s0?.id)) E.name = t("That name is already used on this job.");
  if (!F.struct) E.struct = t("Choose the structure.");
  const pitch = pitchOfFields(F, E);
  const sqft = trim(F.sqft);
  const kind = F.area === AREA_FOOT ? "plan_area" : "roof_area";
  if (sqft && !(kind === "roof_area" ? /^\d{1,10}$/.test(sqft) : /^\d{1,10}(\.\d{1,2})?$/.test(sqft))) E.sqft = kind === "roof_area" ? t("Enter whole square feet for the sloped area, like 1840.") : t("Enter the area in square feet, like 1840.");
  const eave = trim(F.eave);
  if (eave && !/^\d{1,4}(\.\d)?$/.test(eave)) E.eave = t("Enter the overhang in inches, like 12.");
  const stories = wholeIn(F.stories);
  if (stories === undefined || (stories !== null && (stories < 1 || stories > 10))) E.stories = t("Enter stories as a whole number from 1 to 10.");
  const layers = wholeIn(F.layers);
  if (layers === undefined || (layers !== null && layers > 5)) E.layers = t("Enter layers as a whole number from 0 to 5.");
  const sysText = trim(F.system).toLowerCase();
  if (sysText && !SYSTEMS[sysText]) E.system = t("Write asphalt shingle, low slope, metal or other.");
  const system = sysText ? (SYSTEMS[sysText] ?? null) : null;
  const ar = s0 ? areaChain(s0) : null;
  const want = s0 ? pitchIn(s0) : null;
  const label = labelOf(F.how);
  // The toggle opens on the pitch's label (secFields); flipping it is a change of how the PITCH was taken, or of a first area's.
  const flipped = !!s0 && label !== (s0.pitchLabel ?? ar?.head?.label ?? "measured");
  if (s0 && ar?.head && !sqft && !E.sqft) E.sqft = t("A measured area is never cleared here. Use Retract a value in the row menu.");
  if (s0 && want && !pitch && !E.rise && !E.rise2) E.rise = t("A measured pitch is never cleared here. Use Retract a value in the row menu.");
  const chain = s0 ? (kind === "roof_area" ? s0.roofArea : s0.planArea) : null;
  const onFile = chain ? headOf(chain as never) : null;
  const cSq = !!onFile && !!sqft && !E.sqft && !sameArea(sqft, onFile.value ?? "0");
  const cP = !!want && !!pitch && !samePitch(pitch, want);
  // Only the toggle changed on a pitch on file: the same pitch with the other label (the server keeps it as a new reading, with its reason).
  const cL = flipped && !!want && !!pitch && samePitch(pitch, want);
  // An area's reason is asked for but never required: without one the server warns and Acknowledge records that none was given. A pitch's reason stays asked.
  if ((cP || cL) && !trim(F.why)) E.why = t("Say why the measured value changes.");
  // The generated sheet draws no line under Roof system, so when that is the only error its sentence goes to the sheet's own message line (pg-msg), which takes focus.
  // With more than one error the page's "Fix the N marked fields" sentence stays, so the count is not lost.
  if (Object.keys(E).length) return { E, ...(E.system && Object.keys(E).length === 1 ? { msg: E.system } : {}) };
  // A correction of an area keeps how that area was taken: its method, its source and whether its total includes waste (the toggle is the pitch's).
  const headId = onFile && chain?.headId ? chain.headId : null;
  const area: AreaIn | null = sqft && (!s0 || !onFile || cSq)
    ? {
        kind, value: sqft,
        method: kind === "plan_area" ? "footprint" : onFile && headId ? (ordinaryMethodFor(kind, onFile.method as AreaIn["method"]) as AreaIn["method"]) : label === "entered" ? "typed_report_total" : "sloped_area_on_roof",
        source: onFile && headId ? onFile.source : label === "entered" ? "Typed from a report" : "Measured on the roof",
        ...(kind === "plan_area" ? { footprintEdge: F.traced === "drip line" ? "drip_line" as const : "walls" as const } : {}),
        ...(onFile && headId && onFile.includesWaste ? { includesWaste: true } : {}),
        // Carson, 2026-12-10 (A30 question 3: "yes"): a first area typed from a report may say its total already includes waste (the design has no such box).
        ...(!(onFile && headId) && wasteBoxOn(F, s0) && F.waste === "yes" ? { includesWaste: true } : {}),
        ...(onFile && headId ? { supersedes: headId, reason: trim(F.why) } : {}),
      }
    : null;
  if (!s0) {
    return { run: (f, projectId, k) => addSection(f, projectId, F.struct!, { name, pitch, label, stories: stories ?? null, layers: layers ?? null, system, eave: eave || null, area }, k), done: tp("The section {1} was saved.", name) };
  }
  // A flip nothing carries (no pitch to relabel, no first area to label) would send nothing and still say saved.
  if (flipped && !pitch && !(area && !onFile)) return { E: {}, msg: t("The area keeps how it was taken. To change that, correct the area, or set the toggle back.") };
  const sameN = (a: string, c: string | number | null | undefined) => (c === null || c === undefined ? a === "" : a !== "" && Number(a) === Number(c));
  const edit: SectionEdit = {
    section: { id: s0.id, revision: s0.revision ?? 0 },
    ...(name !== s0.name ? { name } : {}),
    ...(pitch && (!samePitch(pitch, want) || cL) ? { pitch: { value: pitch, label, ...(want ? { reason: trim(F.why) } : {}) } } : {}),
    // A field cleared on the sheet is cleared on the section (null), not dropped.
    ...((stories ?? null) !== (s0.stories ?? null) ? { stories: stories ?? null } : {}), ...((layers ?? null) !== (s0.layers ?? null) ? { layers: layers ?? null } : {}), ...(system !== (s0.system ?? null) ? { system } : {}),
    ...(!sameN(eave, s0.eaveOverhangIn) ? { eave: eave || null } : {}),
    ...(area ? { area } : {}),
  };
  // Nothing differs from what is on file: nothing is sent, so nothing is said to be saved.
  if (Object.keys(edit).length === 1) return { E: {}, msg: t("Nothing was changed, so nothing was saved.") };
  return {
    done: cSq || cP || cL ? tp("Correction recorded on {1}. The old value stays in the history.", name) : tp("The section {1} was saved.", name),
    run: (f, projectId, k) => editSection(f, projectId, edit, k),
  };
}

/** PG-COR: the correction sheet's Save. */
export function planCorrect(F: Fields, b: InspectionBody): Plan {
  const E: Fields = {};
  const s = findSection(b, F.key ?? "");
  if (!s) return { E, msg: t("This section is not on the job any more. Reload the page.") };
  const why = trim(F.why);
  const field = F.field === "pitch" ? "pitch" : "sq";
  let pitch: PitchIn | null = null;
  let sqft = "";
  const ar = areaChain(s);
  if (field === "sq") {
    const v = trim(F.val);
    const conv = /^\d{1,8}(\.\d{1,2})?$/.test(v) && Number(v) > 0 ? v : null;
    if (!conv) E.val = t("Enter squares with at most two decimals, like 18.40.");
    else if (ar.kind === "plan_area") E.val = t("This area comes from a footprint. Correct the footprint in the section's Edit sheet.");
    else {
      const [w, fr = ""] = conv.split(".");
      sqft = String(BigInt(w!) * 100n + BigInt((fr + "00").slice(0, 2)));
      if (ar.head && sameArea(ar.head.value ?? "0", sqft)) E.val = t("That is the current value.");
    }
  } else {
    pitch = pitchOfFields(F, E);
    if (!E.rise && !E.rise2 && !pitch) E.rise = t("Enter the new rise.");
    if (pitch && samePitch(pitch, pitchIn(s))) E.rise = t("That is the current value.");
    if (F.pmode === "range" && !E.rise2 && trim(F.rise2) === "") E.rise2 = t("Enter the second rise.");
  }
  if (!why && field !== "sq") E.why = t("Say why it changes.");
  if (Object.keys(E).length) return { E };
  if (field === "sq") {
    const head = ar.head!;
    return { run: (f, projectId, k) => correctArea(f, projectId, s.id, { kind: "roof_area", value: sqft, method: head.method === "typed_report_total" ? "typed_report_total" : "sloped_area_on_roof", source: head.source, ...(head.includesWaste ? { includesWaste: true } : {}), supersedes: ar.headId!, reason: why }, k), done: tp("Correction recorded on {1}. The old value stays in the history.", s.name) };
  }
  return { run: (f) => correctPitch(f, s.id, { revision: s.revision ?? 0, pitch: pitch!, label: s.pitchLabel ?? "entered", reason: why }), done: tp("Correction recorded on {1}. The old value stays in the history.", s.name) };
}

/** PG-RET: the retraction sheet's Save. */
export function planRetract(F: Fields, b: InspectionBody): Plan {
  const s = findSection(b, F.key ?? "");
  if (!s) return { E: {}, msg: t("This section is not on the job any more. Reload the page.") };
  const why = trim(F.why);
  if (!why && F.field === "pitch") return { E: { why: t("Say why it is retracted.") } };
  if (F.field === "pitch") return { run: (f) => retractPitch(f, s.id, { revision: s.revision ?? 0, reason: why }), done: tp("Pitch retracted on {1}. It reads unknown now; the old value stays in the history.", s.name) };
  const ar = areaChain(s);
  if (!ar.head || !ar.headId) return { E: {}, msg: t("This section has no area to retract.") };
  return {
    run: (f, projectId, k) => retractArea(f, projectId, s.id, { kind: ar.kind, method: ordinaryMethodFor(ar.kind as "roof_area" | "plan_area", ar.head!.method as AreaIn["method"]) as AreaIn["method"], source: ar.head!.source, includesWaste: ar.head!.includesWaste, supersedes: ar.headId!, reason: why }, k),
    done: tp("Area retracted on {1}. It reads unknown now; the old value stays in the history.", s.name),
  };
}

/** PG-STR: the structure sheet's Save. */
export function planStructure(F: Fields, b: InspectionBody): Plan {
  const E: Fields = {};
  const name = trim(F.name);
  if (!name) E.name = t("Name the structure, like Shed.");
  else if (b.measure.structures.some((s) => s.name.toLowerCase() === name.toLowerCase())) E.name = t("That structure is already on this job.");
  if (!F.kind) E.kind = t("Choose what it is.");
  const propertyId = b.measure.project?.propertyId;
  if (!propertyId && !Object.keys(E).length) return { E, msg: t("The job's property was not read. Reload the page.") };
  if (Object.keys(E).length) return { E };
  return { run: (f, _p, k) => addStructure(f, propertyId!, { name, kind: F.kind! }, k), done: tp("{1} added to this job. Add its sections next.", name) };
}

/** PG-EDGE: the edges and counts sheet's Save. Only values that are new or changed are sent; a value on file that changed needs a reason (held, see the top). */
export function planEdges(F: Fields, b: InspectionBody): Plan {
  const E: Fields = {};
  const st: StructureV | undefined = b.measure.structures[0];
  if (!st) return { E, msg: t("Add a structure first.") };
  const typed = F.how === HOW_TYPED;
  const items: BatchItem[] = [];
  let corrects = false;
  const whole = (v: string | undefined) => (trim(v) === "" ? null : /^\d+$/.test(trim(v)) ? trim(v) : NaN);
  for (const [k, , kind] of EDGE_ROWS) {
    const a = whole(F[`${k}Ft`]);
    const i = whole(F[`${k}In`]);
    if (typeof a === "number" && Number.isNaN(a)) E[`${k}Ft`] = t("Enter whole feet, like 42.");
    else if (typeof i === "number" && Number.isNaN(i)) E[`${k}In`] = t("Enter inches from 0 to 11.");
    else if (i !== null && Number(i) > 11) E[`${k}In`] = t("Enter inches from 0 to 11.");
    else if (a === null && i !== null) E[`${k}Ft`] = t("Enter the feet too, or leave both blank.");
    if (a === null || E[`${k}Ft`] || E[`${k}In`]) continue;
    const total = Number(a) * 12 + Number(i ?? 0);
    const cur = st.edges[kind]?.current;
    const head = cur && cur.known ? cur.value : null;
    if (head && Number(head.value) === total) continue;
    if (head) corrects = true;
    items.push({ kind, method: typed ? "typed_report_total" : "tape", edge: { feet: a as string, ...(i === null ? {} : { inches: i as string }) }, ...(head && st.edges[kind]?.headId ? { supersedes: st.edges[kind]!.headId! } : {}), ...(typed && head?.includesWaste ? { includesWaste: true } : {}) });
  }
  for (const [k, kind] of COUNT_ROWS) {
    const c = whole(F[k]);
    if (typeof c === "number" && Number.isNaN(c)) E[k] = t("Enter a whole count, like 0 or 6.");
    if (c === null || E[k]) continue;
    const cur = st.counts[kind]?.current;
    const head = cur && cur.known ? cur.value : null;
    if (head && Number(head.value) === Number(c)) continue;
    if (head) corrects = true;
    items.push({ kind, method: typed ? "typed_report_total" : "count", count: c as string, ...(head && st.counts[kind]?.headId ? { supersedes: st.counts[kind]!.headId! } : {}) });
  }
  if (Object.keys(E).length) return { E };
  if (!items.length) return { E: {}, msg: t("Type at least one edge or count, or 0 where there is none.") };
  return { run: (f, projectId, k, reason) => saveEdges(f, projectId, { structureId: st.id, source: typed ? "Typed from a report" : "Taped and counted on the roof", items, ...(corrects ? { reason } : {}) }, k), done: t("Edges and counts saved."), ...(corrects ? { needsReason: true } : {}) };
}

// ---------- the inspection's sheets (T4b): PG-NOTE, PG-FIND, PG-HC ----------

const WHOLE_ROOF = "whole";
const HIDDEN_WHATS: ReadonlyArray<readonly [string, string]> = [["soft_decking", t("Soft decking")], ["extra_layer", t("Extra layer")], ["other", t("Other")]];
const FIND_KINDS: ReadonlyArray<readonly [string, string]> = [["pre_existing_damage", t("Pre-existing damage")], ["access_limitation", t("Access limitation")]];
const answerOf = (b: InspectionBody, line: string) => {
  const l = b.checklist.find((x) => x.line === line);
  return { l, cur: l && l.answer.known ? l.answer.value : null };
};
const hiddenOf = (b: InspectionBody) => (b.hiddenCondition.current.known ? b.hiddenCondition.current.value : null);
const idsOf = (F: Fields): string[] => (F.photoIds ? F.photoIds.split(",").filter(Boolean) : []);

/** PG-NOTE opens on the note on file for the line (`was` keeps it, to refuse a save that changes nothing). */
export function noteFields(b: InspectionBody, line: string): Fields {
  const { l, cur } = answerOf(b, line);
  return { lineKey: line, line: l?.label ?? "", note: cur?.note ?? "", was: cur?.note ?? "" };
}
export const findFields = (): Fields => ({ kind: "", note: "" });
/** PG-HC opens blank, on the job's first section (the design's default), with no photo chosen yet. */
export function hcFields(b: InspectionBody): Fields {
  const first = sectionsOf(b)[0];
  return { what: "", other: "", n: "", where: first ? first.id : WHOLE_ROOF, photoIds: "", photos: "0" };
}

/** PG-NOTE: the note is part of the line's answer row, so the save sends the line's current answer with the new note, superseding the current row. */
export function planNote(F: Fields, b: InspectionBody): Plan {
  const { l, cur } = answerOf(b, F.lineKey ?? "");
  if (!l) return { E: {}, msg: t("That line is not on this job's checklist. Reload the page.") };
  // A note rides on an answer; a line never answered has none to carry it, and an answer is never made up (unknown is not "not inspected").
  if (!cur) return { E: {}, msg: t("Answer this line first, then add a note.") };
  const note = trim(F.note);
  if (note === trim(cur.note ?? "")) return { E: { note: t("The note is the same as before.") } };
  return { run: (f, projectId) => recordAnswer(f, projectId, { line: l.line, answer: cur.answer, note: note || null, supersedesId: cur.id }), done: tp("{1} note saved. The earlier note stays in the history.", l.label) };
}

/** PG-FIND: a finding is a kind and a note; photos are added to it from its card once it is saved. */
export function planFinding(F: Fields): Plan {
  const E: Fields = {};
  if (!FIND_KINDS.some(([k]) => k === F.kind)) E.kind = t("Choose the kind of finding.");
  if (!trim(F.note)) E.note = t("Say what was found.");
  if (Object.keys(E).length) return { E };
  return { run: (f, projectId, k) => recordFinding(f, projectId, { kind: F.kind!, note: trim(F.note) }, k), done: tp("{1} recorded. Add its photos from the finding.", FINDING_WORD[F.kind!] ?? F.kind!) };
}

/** PG-HC: what, how many sheets, where, and at least one photo already on the job. "Other" is said in words and goes in the note. */
export function planHidden(F: Fields, b: InspectionBody): Plan {
  const E: Fields = {};
  const n = trim(F.n);
  if (!HIDDEN_WHATS.some(([k]) => k === F.what)) E.what = t("Choose what you found.");
  else if (F.what === "other" && !trim(F.other)) E.other = t("Say what it is.");
  if (!/^\d{1,6}$/.test(n) || Number(n) < 1 || Number(n) > 100000) E.n = t("Enter how many sheets, as a whole number like 2.");
  const photoIds = idsOf(F);
  // No photo is a warning from the server (Acknowledge records it without one), not a stop here.
  const where = F.where && F.where !== WHOLE_ROOF ? F.where : null;
  if (where && !findSection(b, where)) E.where = t("Choose where it is.");
  if (Object.keys(E).length) return { E, msg: Object.keys(E).length > 1 ? tp("Fix the {1} marked fields. Nothing was saved.", Object.keys(E).length) : "" };
  const cur = hiddenOf(b);
  const sheets = Number(n);
  return {
    run: (f, projectId, k) => reportHidden(f, projectId, { what: F.what!, sectionId: where, sheets, note: F.what === "other" ? trim(F.other) : null, photoIds, supersedesId: cur?.id ?? null }, k.ack),
    done: tp("{1} recorded. Carson decides what happens next.", sheets === 1 ? t("1 sheet") : tp("{1} sheets", sheets)),
  };
}

export const planOf = (pop: Pop, F: Fields, b: InspectionBody): Plan | null =>
  pop === "PG-SEC" ? planSection(F, b) : pop === "PG-COR" ? planCorrect(F, b) : pop === "PG-RET" ? planRetract(F, b) : pop === "PG-STR" ? planStructure(F, b) : pop === "PG-EDGE" ? planEdges(F, b)
    : pop === "PG-NOTE" ? planNote(F, b) : pop === "PG-FIND" ? planFinding(F) : pop === "PG-HC" ? planHidden(F, b) : null;

// ---------- the sheets' values ----------

export interface SheetIn {
  s: Sheet;
  body: InspectionBody;
  jobNumber: string;
  offline: boolean;
  zone: string;
  setField: (k: string, v: string) => void;
  close: () => void;
  save: () => void;
  /** PG-HC: open the photo picker over the job's photos. */
  photos?: () => void;
  reload: () => void;
  keep: () => void;
  menu: { edit: (id: string) => void; correct: (id: string) => void; retract: (id: string) => void; out: (id: string) => void; back: (id: string) => void; key: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void };
}

const FIELDS = ["name", "rise", "rise2", "sqft", "eave", "stories", "layers", "system", "note", "why", "val", "kind", "field", "struct", "eavesFt", "eavesIn", "rakesFt", "rakesIn", "ridgeFt", "ridgeIn", "valleysFt", "valleysIn", "vents", "boots", "what", "other", "n", "where", "line"] as const;

/** "This changed since you opened it. <person> edited it at <time>." from what the server gave; without a name, the first sentence only. */
export function staleText(st: Stale | null, zone: string): string {
  if (!st) return "";
  let time = "";
  try {
    if (st.changedAt) time = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(st.changedAt)).toLowerCase();
  } catch {
    time = "";
  }
  const lead = t("This changed since you opened it.");
  return st.changedBy ? `${lead} ${time ? tp("{1} edited it at {2}.", st.changedBy, time) : tp("It was edited by {1}.", st.changedBy)}` : lead;
}

/** The popups' values, to be laid over the page's bag. All quiet when no sheet is open. */
export function sheetBag(i: SheetIn): Bag {
  const { s, body, offline } = i;
  const F = s.F;
  const pop = s.pop;
  const pick = (k: string, v: string) => () => {
    if ((F[k] ?? "") !== v) i.setField(k, v);
  };
  const opts = (key: string, list: ReadonlyArray<readonly [string, string?]>) => list.map(([v, label]) => ({ label: label ?? v, pressed: F[key] === v ? "true" : "false", pick: pick(key, v) }));
  const inF = (k: string) => (e: { target?: { value?: string } } | string) => i.setField(k, typeof e === "string" ? e : (e?.target?.value ?? ""));
  const inert = () => {};
  const off: Record<string, string> = {
    "PG-SEC": t("Saving a section"), "PG-COR": t("Recording a correction"), "PG-RET": t("Retracting a value"), "PG-STR": t("Adding a structure"), "PG-EDGE": t("Saving edges and counts"),
    "PG-NOTE": t("Saving a note"), "PG-FIND": t("Adding a finding"), "PG-HC": t("Recording a hidden condition"),
  };
  const sec = findSection(body, F.key ?? "");
  const structs = body.measure.structures;
  const edit = F.mode === "edit" && !!sec;
  // The section sheet's own reading of what is typed.
  const a = rise(F.rise);
  const b2 = F.pmode === "range" ? rise(F.rise2) : null;
  const E0: Fields = {};
  const pNow = pop === "PG-SEC" || pop === "PG-COR" ? pitchOfFields(F, E0) : null;
  const crossing = F.pmode === "range" && isN(a) && b2 && isN(b2) && a.n < 700 && b2.n >= 700;
  let hint = t("7.00/12 or steeper counts as steep.");
  let hintCls = "kit-p kit-muted";
  if (F.pmode !== "range" && isN(a)) hint = `${a.n >= 700 ? tp("Reads {1}: steep.", `${a.text}/12`) : tp("Reads {1}: not steep.", `${a.text}/12`)} ${t("7.00/12 or steeper counts as steep.")}`;
  if (F.pmode === "range" && isN(a) && b2 && isN(b2)) {
    if (crossing) {
      hint = t("Crosses the steep threshold: this section prices as unknown");
      hintCls = "kit-refuse";
    } else hint = a.n >= 700 ? tp("Reads {1} to {2}: steep.", a.text, `${b2.text}/12`) : tp("Reads {1} to {2}: not steep.", a.text, `${b2.text}/12`);
  }
  const kind = F.area === AREA_FOOT ? "plan_area" : "roof_area";
  const sqft = trim(F.sqft);
  const sqNow = kind === "roof_area" && /^\d{1,10}$/.test(sqft) ? fromHundredths(Number(sqft)) : null;
  const ar = sec ? areaChain(sec) : null;
  const onFile = sec ? headOf((kind === "roof_area" ? sec.roofArea : sec.planArea) as never) : null;
  const chSq = edit && !!onFile && !!sqft && /^\d+(\.\d{1,2})?$/.test(sqft) && !sameArea(sqft, onFile.value ?? "0");
  const want = sec ? pitchIn(sec) : null;
  const chP = edit && !!want && !!pNow && !samePitch(pNow, want);
  const corrParts = [chSq ? tp("{1} sq ft becomes {2} sq ft", String(onFile?.value ?? ""), sqft) : "", chP ? tp("The pitch {1} becomes {2}", pitchWord(want), pitchWord(pNow)) : ""].filter(Boolean).join("; ");
  const label = s.busy ? t("Saving…") : chSq || chP ? t("Save as a correction") : t("Save");

  const rm = pop === "PG-RM" ? findSection(body, s.rm) : null;
  const rmAr = rm ? areaChain(rm) : null;
  const rmHas = rm ? [rmAr?.head ? "sq" : null, pitchIn(rm) ? "pitch" : null].filter(Boolean) : [];
  const out = rm ? rm.excluded || rm.scope.kind === "excluded" : false;
  const cs = findSection(body, F.key ?? "");
  const csHas = cs ? [areaChain(cs).head ? ["sq", t("Area")] : null, pitchIn(cs) ? ["pitch", t("Pitch")] : null].filter((x): x is string[] => !!x) : [];
  const cf = F.field === "pitch" ? "pitch" : "sq";
  const csAr = cs ? areaChain(cs) : null;

  // The section sheet's free note has no column (held, see the top); the note and finding sheets' note is real.
  const noteOn = pop === "PG-NOTE" || pop === "PG-FIND";
  const hcCur = hiddenOf(body);
  const hcWhere = hcCur ? (hcCur.sectionId ? (findSection(body, hcCur.sectionId)?.name ?? t("Whole roof")) : t("Whole roof")) : "";
  const hcN = idsOf(F).length;
  return {
    // The shell's own sh keys are not replaced while no sheet of this page is open.
    ...(pop ? { shp: { PGRM: pop === "PG-RM", PGSEC: pop === "PG-SEC", PGCOR: pop === "PG-COR", PGRET: pop === "PG-RET", PGSTR: pop === "PG-STR", PGEDGE: pop === "PG-EDGE", PGNOTE: pop === "PG-NOTE", PGFIND: pop === "PG-FIND", PGHC: pop === "PG-HC" }, shCloseBtn: i.close, shScrim: i.close, shMenuKey: i.menu.key, kitAnch: s.anchor } : {}),
    ...kitLive(null, staleText(s.stale, i.zone)), kitStale: !!s.stale, pgStaleText: staleText(s.stale, i.zone), pgStaleReload: i.reload, kitStaleKeep: i.keep,
    pgF: Object.fromEntries(FIELDS.map((k) => [k, k === "note" && !noteOn ? "" : (F[k] ?? "")])),
    pgErr: s.E, pgBadA: Object.fromEntries(FIELDS.map((k) => [k, s.E[k] ? "true" : "false"])),
    pgIn: Object.fromEntries(FIELDS.map((k) => [k, k === "note" && !noteOn ? inert : inF(k)])),
    pgMsg: s.msg, pgMsgOn: !!s.msg, pgSaveOff: offline || s.busy,
    pgOffLine: offline && pop && off[pop] ? tp("{1} needs a connection. Nothing was saved.", off[pop]!) : "", pgLabel: s.busy ? t("Saving…") : t("Save"),
    pgSec: {
      title: edit ? `${sec!.name} · ${i.jobNumber}` : tp("Add a section · {1}", i.jobNumber), isEdit: edit,
      // A section stays on its structure: while one is on file, the structure buttons do not move it.
      structs: structs.map((st) => ({ label: st.name, pressed: F.struct === st.id ? "true" : "false", pick: edit ? noop : pick("struct", st.id) })),
      pmodes: opts("pmode", [["one", t("One pitch")], ["range", t("A range")]]), range: F.pmode === "range", hint, hintCls,
      hows: opts("how", [[HOW_GAUGE, t("Gauge on the roof")], [HOW_TYPED, t("Typed from a report")]]), areas: opts("area", [[AREA_ROOF, t("Sloped area on the roof")], [AREA_FOOT, t("Footprint")]]), foot: F.area === AREA_FOOT,
      areaLab: F.area === AREA_FOOT ? t("Footprint area (sq ft)") : t("Sloped area on the roof (sq ft)"), traced: opts("traced", [["walls", t("At the walls")], ["drip line", t("At the drip line")]]),
      sqT: sqNow !== null ? tp("Squares at this area: {1}", sqNow) : F.area === AREA_FOOT && sqft ? t("Squares: the server works them out from the footprint and the pitch.") : t("Squares: unknown until an area is entered."),
      corr: chSq || chP, corrT: tp("Saving records a correction: {1}. The old value stays in the history.", corrParts), label,
    },
    pgRm: {
      on: !!rm, name: rm?.name ?? "",
      items: !rm ? [] : [
        { label: t("Edit"), pop: "dialog", dis: false, go: () => i.menu.edit(rm.id) },
        rmHas.length ? { label: t("Correct a value…"), pop: "dialog", dis: false, go: () => i.menu.correct(rm.id) } : null,
        rmHas.length ? { label: t("Retract a value…"), pop: "dialog", dis: false, go: () => i.menu.retract(rm.id) } : null,
        !out ? { label: t("Leave this section out of scope…"), pop: "dialog", dis: false, go: () => i.menu.out(rm.id) } : null,
        out ? { label: offline ? t("Bring back into scope (needs a connection)") : t("Bring back into scope"), pop: "false", dis: offline, go: () => i.menu.back(rm.id) } : null,
      ].filter(Boolean),
    },
    pgCor: {
      name: cs?.name ?? "",
      fields: csHas.map(([k, lab]) => ({ label: lab, pressed: cf === k ? "true" : "false", pick: pick("field", k!) })),
      isSq: cf === "sq", isPitch: cf === "pitch",
      cur: !cs ? "" : cf === "sq" ? (cs.area.squares.known ? `${cs.area.squares.value} sq` : csAr?.head?.includesWaste ? `${csAr.head.value} sq ft · ${t("includes waste")}` : t("unknown")) : pitchOf(cs.pitchText),
      pmodes: opts("pmode", [["one", t("One pitch")], ["range", t("A range")]]), range: F.pmode === "range", label: s.busy ? t("Saving…") : t("Save the correction"), retLabel: s.busy ? t("Saving…") : t("Retract"),
    },
    pgStrKinds: opts("kind", [["House", t("House")], ["Detached garage", t("Detached garage")], ["Other", t("Other")]]),
    pgEdgeHows: opts("how", [[EDGE_GAUGE, t("Taped and counted on the roof")], [HOW_TYPED, t("Typed from a report")]]),
    pgEdgeRows: EDGE_ROWS.map(([k, name]) => ({
      name: t(name), ftId: `pg-f-${k}Ft`, inId: `pg-f-${k}In`, ft: F[`${k}Ft`] ?? "", inch: F[`${k}In`] ?? "", inFt: inF(`${k}Ft`), inIn: inF(`${k}In`),
      err: s.E[`${k}Ft`] || s.E[`${k}In`] || "", bad: s.E[`${k}Ft`] || s.E[`${k}In`] ? "true" : "false", ftAria: tp("Enter the feet for {1}", t(name)), inAria: tp("Enter the inches for {1}", t(name)),
    })),
    pgFindKinds: opts("kind", FIND_KINDS),
    pgHcWhats: opts("what", HIDDEN_WHATS), pgHcOther: F.what === "other",
    pgHcWheres: opts("where", [...sectionsOf(body).map((x) => [x.id, x.name] as const), [WHOLE_ROOF, t("Whole roof")] as const]),
    pgHcWas: hcCur ? tp("This replaces the hidden condition recorded by {1}: {2}, {3}.", hcCur.createdByName || t("not recorded"), hcCur.what === "other" && hcCur.note ? hcCur.note : (HIDDEN_WORD[hcCur.what] ?? hcCur.what), hcWhere) : "",
    pgHcPhT: hcN === 0 ? t("No photo yet") : hcN === 1 ? t("1 photo added") : tp("{1} photos added", hcN), pgHcPhoto: i.photos ?? inert,
    pgFindSave: i.save, pgNoteSave: i.save, pgHcSave: i.save,
    pgSecSave: i.save, pgCorSave: i.save, pgRetSave: i.save, pgStrSave: i.save, pgEdgeSave: i.save,
  };
}

// ---------- a Save, and taking the latest after a 409 (pure over an injected fetch; the page only draws what these return) ----------

export type Outcome =
  | { kind: "errors"; E: Fields; msg: string }
  | { kind: "reason"; plan: Extract<Plan, { run: unknown }> }
  | { kind: "ok"; done: string }
  | { kind: "stale"; stale: Stale }
  | { kind: "refused"; message: string }
  /** The server answered 409 acknowledge_required: the page shows the warnings, and Acknowledge saves again with their fingerprints in the ticket. */
  | { kind: "warnings"; warnings: WarningView[] };

/** Save the sheet on the data as it is now: the fields that are wrong, a reason to ask for, a 409 (who and when, as the server gave them), or what went through. */
export async function saveSheet(s: Sheet, b: InspectionBody, f: Fetch, jobId: string, k: Ticket, reason?: string, zone = "America/Chicago"): Promise<Outcome> {
  if (!s.pop) return { kind: "refused", message: "" };
  const plan = planOf(s.pop, s.F, b);
  if (!plan) return { kind: "refused", message: "" };
  if (plan.E) {
    const n = Object.values(plan.E).filter(Boolean).length;
    return { kind: "errors", E: plan.E, msg: plan.msg ?? (n > 1 ? tp("Fix the {1} marked fields. Nothing was saved.", n) : "") };
  }
  // The reason may be sent blank (""): that is the person's answer, and the server then warns.
  if (plan.needsReason && reason === undefined) return { kind: "reason", plan };
  const r = await plan.run(f, jobId, k, reason);
  if (r.ok) return { kind: "ok", done: plan.done };
  if (r.warnings?.length) return { kind: "warnings", warnings: r.warnings };
  if (isStale(r)) {
    const stale = { changedBy: r.details?.changedBy ?? null, changedAt: r.details?.changedAt ?? null };
    // The hidden-condition sheet has no stale alert on the board: its 409 reads in the sheet's message line.
    return s.pop === "PG-HC" ? { kind: "refused", message: staleText(stale, zone) } : { kind: "stale", stale };
  }
  return { kind: "refused", message: r.message };
}

/** The fields a sheet opens with from the latest data: what "Reload latest" puts back (the typing dropped). */
export function refillFields(s: Sheet, b: InspectionBody): Fields {
  const sec = findSection(b, s.F.key ?? "");
  return s.pop === "PG-SEC" ? secFields(b, s.F.mode === "edit" ? (s.F.key ?? null) : null, s.F.struct ?? null) : (s.pop === "PG-COR" || s.pop === "PG-RET") && sec ? corFields(sec) : s.pop === "PG-STR" ? strFields() : s.pop === "PG-EDGE" ? edgeFields(b) : s.pop === "PG-NOTE" ? noteFields(b, s.F.lineKey ?? "") : s.pop === "PG-HC" ? hcFields(b) : s.F;
}
