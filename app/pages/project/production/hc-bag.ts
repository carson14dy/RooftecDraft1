// The Production page's Hidden condition card, its banner in the Change orders card and the PG-HC quick entry (A36b, PR 4).
// Pure, on the page's bag (./bag.ts calls it): no I/O, no clock, no design logic and no sample data. The meaning of each key follows the design's logic
// (app/ui/legacy/Project-Production.logic.ts), read and not imported.
//   * What the inspection read says is what shows (./hc-data.ts). The General contractor reads "Scope change: …"; everyone else reads who recorded what, with how many photos, and the sentence that
//     hidden-condition prices are unknown (PRC-10), so it needs a change order. No price is shown, suggested or derived: PRC-10 and C14 stay unset, and the PRC-10 chip reads unknown.
//   * The banner lives in the Change orders card; where the viewer's change requests are not read, the same text is the card of its own (the design's `pgHcElse`), so the text shows once.
//   * "Start the change order" opens PG-83 with the kind hidden_condition (the current, not superseded, hidden condition goes with the request: ./co-save.ts). It is offered only to whom PG-83 is offered
//     (`mayStart`) and only while no open or priced request came from this hidden condition.
//   * PG-HC is offered where the server's `may.reportHidden` says so, while no hidden condition is recorded. Its photos are chosen by the person from the job's uploaded inspection and decking photos
//     (`hcPhotos`, drawn by ./hc-photos.tsx into the open sheet); none is chosen for him, and with none uploaded the sheet says so and Record stays off.
import { momentText } from "../overview/bag";
import { settingChip } from "../../../kit/SettingChip";
import type { Bag } from "../../../ui/runtime";
import type { Actions, UiState } from "./ui";
import type { PageData } from "./data";
import { currentHidden, type HiddenRow } from "./hc-data";
import { chosenIds, eligiblePhotos, HC_WHATS } from "./hc-save";
import { sentences, t, tp } from "./words";

export interface HcCtx {
  role: string;
  jn: string;
  zone?: string;
  data: PageData;
  act: Actions;
  ui: UiState;
  /** Whether the viewer is offered "Prepare a change order" (the card's own rule, ./co-bag.ts). */
  mayStart: boolean;
  /** The viewer's language for what this card writes into a field (the prefill of PG-83): the sentence in his words. Absent: as written (English). */
  tr?: (english: string) => string;
  opts: (list: ReadonlyArray<readonly [string, string]>, key: string) => Array<{ label: string; pressed: string; pick: () => void }>;
  inF: (k: string) => (e: { target?: { value?: string } } | string) => void;
}

// The names of the first two kinds, in the sentence: the sheet's own labels in lower case (one set of words for both).
const WHAT_WORD: Record<string, () => string> = Object.fromEntries(HC_WHATS.filter(([k]) => k !== "other").map(([k, label]) => [k, () => label.toLowerCase()]));

/**
 * "3 sheets of soft decking, Main roof": what was found, how much and where. A count that was not taken says so; it is never 0. The name, the count and the place are
 * values of one sentence (the shell turns a whole segment, and a row covers a whole text), so the place is a value of the row, not a loose piece joined after it.
 */
export function foundText(row: HiddenRow, where: string | null): string {
  const what = WHAT_WORD[row.what]?.() ?? (row.note?.trim() || t("something else"));
  const at = where?.trim() || null;
  if (row.sheets === null) return at ? tp("{1}, {2}, sheets not counted", what, at) : tp("{1}, sheets not counted", what);
  if (row.sheets === 1) return at ? tp("1 sheet of {1}, {2}", what, at) : tp("1 sheet of {1}", what);
  return at ? tp("{1#} sheets of {2}, {3}", row.sheets, what, at) : tp("{1#} sheets of {2}", row.sheets, what);
}

/** The card's first sentence: the General contractor's is scope only; the others' name who recorded it, what, and with how many photos. */
export function hiddenText(row: HiddenRow, found: string, gc: boolean): string {
  if (gc) return tp("Scope change: {1}.", found);
  const photos = row.photos.length === 1 ? t("1 photo") : tp("{1#} photos", row.photos.length);
  return tp("{1} recorded {2} with {3}.", row.createdByName ?? t("A team member"), found, photos);
}

/** The card's second sentence for everyone but the General contractor: no price is known. Its own text segment, so that it has its own row. */
export const hiddenPrice = (): string => t("Hidden-condition prices are unknown (PRC-10), so this needs a change order.");

/** One whole sentence for each stage, so that each translates as a sentence: what the photo shows and when it was taken. */
const PHOTO_LABEL: Record<string, (when: string) => string> = {
  inspection: (w) => tp("Inspection photo, taken {1}", w),
  decking_repairs: (w) => tp("Decking and repairs photo, taken {1}", w),
};

export interface HcParts {
  /** Whether the open sheet cannot be saved yet: no photo of the job is uploaded for it to be recorded with. */
  off: boolean;
  bag: Bag;
  shp: Record<string, boolean>;
  pgIn: Bag;
  pgBadA: Bag;
}

export function hiddenCondition(c: HcCtx): HcParts {
  const { data, act, ui } = c;
  const gc = c.role === "general_contractor";
  const owner = c.role === "owner_admin";
  const hc = currentHidden(data.hidden);
  const hidden = typeof data.hidden === "string" ? null : data.hidden;
  const sections = typeof data.overview === "string" ? [] : data.overview.sections;
  const reqBody = typeof data.changes === "string" ? null : data.changes;
  const ordBody = typeof data.changeOrders === "string" ? null : data.changeOrders;
  const found = hc ? foundText(hc, sections.find((s) => s.id === hc.sectionId)?.name ?? null) : "";
  const text = hc ? sentences([hiddenText(hc, found, gc), !gc && hiddenPrice()]) : "";

  // A request that came from this hidden condition and is still going (open, or priced): the banner then says so and offers no second start.
  const from = hc && reqBody ? (reqBody.changeRequests.find((r) => r.hiddenConditionId === hc.id && (r.status === "open" || r.status === "priced")) ?? null) : null;
  const priced = from && typeof from.price !== "string" ? from.price : null;
  const no = priced ? (ordBody?.changes.find((v) => v.versionId === priced.versionId)?.number ?? null) : null;
  const started = from ? (no === null ? t("A change request was started from this.") : tp("Change order v{1} was started from this.", no)) : "";

  const start = () => {
    if (!hc) return;
    // The fields are the person's to edit and are not drawn text, so the shell's walk does not reach them: they are written in his language here, from the same rows.
    const say = c.tr ?? ((x: string) => x);
    const sheets = hc.sheets === null ? "" : `${hc.sheets} ${say(t("sheets"))}`;
    act.open("co", { f: { n: "1", kind: "hidden_condition", reason: say(tp("{1} reported finding {2}.", hc.createdByName ?? t("A team member"), found)), l0t: say(tp("Replace what was found: {1}", found)), ...(gc && sheets ? { l0q: sheets } : {}) } });
  };

  const sheet = ui.sheet;
  const F = ui.f;
  const eligible = eligiblePhotos(data.overview);
  const picked = new Set(chosenIds(F.photos));
  const hcPhotos = sheet === "hc"
    ? {
        on: true, legend: t("Photos of what the crew found"), hint: t("Choose the photos that show it. Only the photos you choose are recorded with it."),
        none: eligible.length === 0, noneText: t("Add at least one photo of it first. The crew phone takes the photos of the job."),
        rows: eligible.map((p) => ({ id: p.id, label: (PHOTO_LABEL[p.stage] ?? PHOTO_LABEL.inspection!)(momentText(p.at, c.zone)), checked: picked.has(p.id), pick: () => act.field("photos", (picked.has(p.id) ? [...picked].filter((x) => x !== p.id) : [...picked, p.id]).join(",")) })),
        err: ui.err.photos ?? "",
      }
    : { on: false };
  const chip = settingChip({ id: "PRC-10", name: t("Hidden-condition prices and cap"), who: t("the Owner or an Admin"), status: "Unset" }, false, () => act.go("/settings"));
  // Where the card is read: in the Change orders card when it is, else the card of its own.
  const inChanges = !!hc && !!reqBody;
  return {
    off: eligible.length === 0,
    bag: {
      hcPhotos,
      pgHcOn: inChanges, pgHcElse: !!hc && !inChanges, pgHcText: text, pgHcChip: !gc,
      pgHcStart: inChanges && !from && c.mayStart, pgHcGo: start, pgHcHasStarted: inChanges && !!from, pgHcStarted: started,
      pgHcAdd: !!hidden?.may.reportHidden && !hc, pgHcAddGo: () => act.open("hc", { f: {} }), pgQuick: owner,
      pgHcTitle: tp("Add what the crew found · {1}", c.jn), pgHcWhats: c.opts(HC_WHATS, "what"), pgHcOther: F.what === "other",
      pgHcWheres: c.opts(sections.map((s) => [s.id, s.name] as const), "where"), pgHcLabel: ui.busy ? t("Recording…") : t("Record"), pgHcSave: act.save,
      kitChips: { PRC10: chip },
    },
    shp: { PGHC: sheet === "hc" },
    pgIn: { other: c.inF("other"), n: c.inF("n") },
    pgBadA: { what: ui.err.what ? "true" : "false", other: ui.err.other ? "true" : "false", n: ui.err.n ? "true" : "false", where: ui.err.where ? "true" : "false" },
  };
}
