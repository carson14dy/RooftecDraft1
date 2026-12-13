// The Production page's permit card, its two sheets (PG-77 record permit, PG-CA check all open permits) and the site card with its review sheet (the kit sheet P-79) (A36a-2).
// Pure, on the page's bag (./bag.ts): no I/O, no clock of its own, no design logic and no sample data.
//   * The permit card prints what GET /api/projects/:id/permit returned for the role and nothing else: the fee only when the read carried it, no owner, contractor, phone or email. A read that
//     was refused or failed reads "Not read". Without a record the card says so; it never says "no permit" for a job that has none recorded (unknown is not the same as no permit).
//   * Recording takes the Owner or an Admin, and the General contractor by the Permit record area and the count rule; "No permit needed" is the Owner's or an Admin's alone, with a reason. The
//     City lookup and the check of all open permits are a person's press; nothing here runs on load.
//   * The site card shows the head install entry's latest review from the readiness read (siteReviews); who recorded it is named only when it is the viewer (the read carries no name).
import type { MemberRole } from "../../../lib/viewer";
import { dayText } from "../../../shell/ProjectFrame";
import type { Bag } from "../../../ui/runtime";
import { gcMayWrite, mayDoAction } from "../access";
import { centsText } from "../materials/actions";
import type { EntryView, InspectionView, PageData, PermitRecordView, SiteReviewView } from "./data";
import { changeLine, feeShown, headPermitOf, INSPECTION_NAME, RESULTS, STATES } from "./permit-save";
import type { Actions, LookResult, UiState } from "./ui";
import { t, tp } from "./words";

const noop = () => {};

export interface PermitCtx {
  role: MemberRole;
  jn: string;
  data: PageData;
  me: { userId: string; name: string } | null;
  online: boolean;
  act: Actions;
  ui: UiState;
  today: string | null;
  installHead: EntryView | null;
  installWhen: string;
  /** The page's own sentence for a card whose read is not back, cannot be shown, or was refused. */
  stateWord: (l: "loading" | "unavailable" | "denied" | "missing", what: string) => string;
  dayOf: (iso: string) => string;
  opts: (list: ReadonlyArray<readonly [string, string]>, key: string) => Array<{ label: string; pressed: string; pick: () => void }>;
  inF: (k: string) => (e: { target?: { value?: string } } | string) => void;
}

const STATE_WORD: Record<string, () => string> = {
  drafted: () => t("Drafted"), applied: () => t("Applied"), pulled: () => t("Pulled"), posted: () => t("Posted"), inspection_scheduled: () => t("Inspection scheduled"), completed: () => t("Completed"),
};
const REQ_WORD: Record<string, () => string> = { yes: () => t("Yes"), no: () => t("No"), unknown: () => t("Unknown") };
const RESULT_WORD: Record<string, () => string> = { passed: () => t("Passed"), failed: () => t("Failed"), scheduled: () => t("Scheduled") };

/** Whether the person records a permit: the Owner or an Admin; the General contractor by the Permit record area's action and the count rule. Fails closed. */
export function mayRecordPermit(role: MemberRole, data: PageData): boolean {
  return role === "owner_admin" || (role === "general_contractor" && gcMayWrite(data) && mayDoAction(data.access ?? undefined, "permitRecord", "permit.record"));
}

/** Whether the person records a site review (sitereview.record): the Owner or an Admin, the Project manager, the General contractor by the Production area's action and the count rule, Sales with the readiness grant. */
export function mayRecordSite(role: MemberRole, data: PageData): boolean {
  return role === "owner_admin" || role === "project_manager"
    || (role === "general_contractor" && gcMayWrite(data) && mayDoAction(data.access ?? undefined, "production", "sitereview.record"))
    || (role === "estimator" && data.readinessGrant === true);
}

const feeText = (cents: string | null | undefined): string => (cents === null || cents === undefined || !/^\d+$/.test(cents) ? t("not entered") : centsText(BigInt(cents)));

/** An inspection as one line: its name, the day, the result and any note. */
function inspectionLine(i: InspectionView): string {
  const base = tp("{1}: inspection day {2} · result {3}", i.name === INSPECTION_NAME ? t("Inspection") : i.name, i.on ? dayText(i.on) : t("a day not entered"), RESULT_WORD[i.result]?.() ?? i.result);
  return i.note ? `${base} · ${noteText(i.note)}` : base;
}

/** A note this page stored ("requested 2026-12-09; window 8 to 12") is worded in the viewer's language on read; any other note is a person's own text and prints as it is. */
function noteText(note: string): string {
  const m = /^requested (\d{4}-\d\d-\d\d)(?:; window (.+))?$/.exec(note);
  if (!m) return note;
  return [tp("Inspection requested on {1}", dayText(m[1]!)), m[2] ? tp("Time window: {1}", m[2]) : ""].filter(Boolean).join(" · ");
}

/** The values PG-77 opens with: the record it is based on (or the address's default for the first one). The fee is the read's own, for a role that sees it. */
export function permitPrefill(prior: PermitRecordView | null, defaults: { permitRequired: string; authority: string | null } | null, role: string): Record<string, string> {
  const day = (v: string | null) => (v ? dayText(v) : "");
  const f: Record<string, string> = { req: prior?.permitRequired ?? defaults?.permitRequired ?? "" };
  if (prior?.permitRequired === "no") f.reason = prior.noPermitReason ?? "";
  f.status = prior?.status ?? (f.req === "yes" ? "drafted" : "");
  f.authority = prior?.authority ?? defaults?.authority ?? "";
  f.number = prior?.permitNumber ?? "";
  f.applied = day(prior?.appliedOn ?? null);
  f.issued = day(prior?.issuedOn ?? null);
  f.finaled = day(prior?.finaledOn ?? null);
  if (feeShown(prior, role)) {
    f.fee = prior?.feeCents ? centsText(BigInt(prior.feeCents)) : "";
    f.cardFee = prior?.cardFeeCents ? centsText(BigInt(prior.cardFeeCents)) : "";
  }
  return f;
}

export function permitSite(c: PermitCtx): { bag: Bag; shp: Record<string, boolean>; pgIn: Record<string, unknown>; kit: Bag | null } {
  const { data, ui, act, role, jn } = c;
  const online = c.online;
  const sheet = ui.sheet;
  const F = ui.f;
  const owner = role === "owner_admin";
  const recorder = mayRecordPermit(role, data);
  const pr = data.permit;
  const body = typeof pr === "string" ? null : pr;
  const prior = body?.permit ?? null;
  const notice = (text: string) => () => act.notice(text);
  const nameOf = (id: string): string => (c.me && c.me.userId === id ? c.me.name : t("a company member"));

  // ---- the permit card
  const rows: Array<Record<string, unknown>> = [];
  let none = false;
  if (body) {
    if (prior) {
      const yes = prior.permitRequired === "yes";
      const order = prior.status ? (STATES as readonly string[]).indexOf(prior.status) : -1;
      const line = [
        prior.authority ? tp("Permit authority: {1}", prior.authority) : "",
        yes ? tp("Permit number: {1}", prior.permitNumber ?? t("not entered")) : "",
        prior.appliedOn ? tp("Permit applied on {1}", dayText(prior.appliedOn)) : "",
        prior.issuedOn ? tp("Permit issued on {1}", dayText(prior.issuedOn)) : yes && order >= 2 ? t("Issued: not entered") : "",
        prior.finaledOn ? tp("Permit finaled on {1}", dayText(prior.finaledOn)) : "",
        prior.permitRequired === "no" ? tp("Reason for no permit: {1}", prior.noPermitReason ?? t("not entered")) : "",
        prior.permitRequired === "unknown" ? t("Unknown is not the same as no permit.") : "",
        yes ? (prior.expires.known ? tp("Permit expires on {1}", dayText(prior.expires.value)) : t("Expires: unknown")) : "",
        prior.postedCardPhotoId ? t("Photo of the card on file") : "",
      ].filter(Boolean).join(" · ");
      const cityLines = [...new Set(Object.values(prior.sources ?? {}).map((s) => s.line))];
      rows.push({
        cls: "pg-prec is-cur",
        head: tp("Current · Permit required: {1}{2}", REQ_WORD[prior.permitRequired]?.() ?? prior.permitRequired, yes && prior.status ? ` · ${STATE_WORD[prior.status]?.() ?? prior.status}` : ""),
        sub: "", hasSub: false, rows: line,
        // The fee is printed only when the read carried it for this role.
        fees: "feeCents" in prior && yes ? tp("Permit fee: {1} · Card service fee: {2}", feeText(prior.feeCents), feeText(prior.cardFeeCents)) : "", hasFees: "feeCents" in prior && yes,
        insp: yes ? prior.inspections.map((i) => ({ t: inspectionLine(i) })) : [], expires: false,
        city: cityLines.join(" · "), hasCity: cityLines.length > 0,
        by: tp("Recorded {1} by {2}", c.dayOf(prior.createdAt), nameOf(prior.createdBy)),
      });
    } else if (body.defaults.permitRequired === "unknown") none = true;
    else {
      rows.push({
        cls: "pg-prec is-cur", head: t("No permit record on this job yet."), sub: "", hasSub: false,
        rows: tp("By the address, a permit is required: {1}. Nothing is recorded yet.", REQ_WORD[body.defaults.permitRequired]?.() ?? body.defaults.permitRequired),
        fees: "", hasFees: false, insp: [], expires: false, city: "", hasCity: false, by: "",
      });
    }
  }
  const files = prior && prior.fileIds.length ? [{ t: tp("Permit files on record: {1}. Opening them is not on this page yet.", prior.fileIds.length) }] : [];
  const readNote = typeof pr === "string" ? c.stateWord(pr, t("the permit")) : !recorder ? t("The Owner, an Admin and the General contractor record the permit. You read it.") : "";
  const card: Bag = {
    pgPermitCard: true, pgPermits: rows, pgPermitNone: none, pgPermitHasFiles: files.length > 0, pgPermitFiles: files, pgHold: "",
    pgPermitRec: recorder && !!body, pgPermitX: sheet === "permit" ? "true" : "false",
    pgPermitGo: () => act.open("permit", { permitId: prior?.id ?? null, f: permitPrefill(prior, body?.defaults ?? null, role) }),
    pgCaGo: () => act.check(),
    pgPermitReadOn: readNote !== "", pgPermitRead: readNote,
  };

  // ---- PG-77
  const req = F.req ?? "";
  const lk = ui.look;
  const one: LookResult | null = lk && lk.results.length === 1 ? lk.results[0]! : null;
  const lkUsable = !!one && one.usable && !!one.token;
  const lkMis = !!lk && !lk.running && !lkUsable && lk.state !== "unavailable";
  const lkMisText = !lk ? "" : one && !lkUsable ? (one.refusal ?? one.flags[0] ?? t("This result cannot be used.")) : lk.results.length > 1 ? t("Several results at this address. Type the permit number and look up again.") : (lk.message ?? t("The City has no permit for this address yet."));
  const lkRows = lkUsable && one
    ? [
      { k: t("Number"), v: one.permitNumber ?? t("not listed") }, { k: t("Status"), v: one.status ?? t("not listed") }, { k: t("Applied"), v: one.appliedOn ?? t("not listed") },
      { k: t("Issued"), v: one.issuedOn ?? t("not listed") }, { k: t("Finaled"), v: one.finalizedOn ?? t("not listed") },
      ...one.flags.map((f) => ({ k: t("Note"), v: f })),
    ]
    : [];
  const lkChanges = lkUsable && one ? one.changes.map((x) => ({ t: changeLine(x) })) : [];
  const yesList: Array<[string, string]> = [["yes", t("Yes")], ...(owner ? [["no", t("No")] as [string, string]] : []), ["unknown", t("Unknown")]];
  const expiry = prior && prior.expires.known ? dayText(prior.expires.value) : t("unknown");
  const permit: Bag = {
    pgPmH: tp("Record permit · {1}", jn), pgMsg: ui.msg,
    pgLookOff: !online || ui.busy || !!lk?.running, pgLookGo: act.lookup,
    pgLookOffLine: !online ? t("Looking up at the City needs a connection.") : "",
    pgSearchGo: notice(t("The City's permit search is not linked from this page yet.")), pgSearchOn: false,
    pgLookOn: !!lk && !lk.running, pgLookUnavail: !!lk && !lk.running && lk.state === "unavailable", pgLookNone: false, pgLookMis: lkMis, pgLookMisText: lkMisText,
    pgLookRes: lkUsable, pgLookRows: lkRows, pgLookHasChg: lkChanges.length > 0, pgLookChg: lkChanges, pgLookSame: lkUsable && lkChanges.length === 0,
    pgLook: { src: lk ? [one ? (one.source === "city" ? t("From the City, today") : t("From the stored City data")) : t("Checked the stored copy, then the City."), lk.cityNote ?? ""].filter(Boolean).join(" · ") : "" },
    pgLookAsOf: lk ? [lk.asOfText, lk.credit].filter(Boolean).join(" · ") : "",
    pgLookUse: act.useLook, pgLookUseLabel: ui.busy ? t("Saving…") : t("Use these"),
    pgReqs: c.opts(yesList, "req"), pgReqYes: req === "yes", pgReqUnk: req === "unknown", pgReqNo: req === "no" && owner, pgReqGcNote: !owner,
    pgStats: c.opts(STATES.map((s) => [s, STATE_WORD[s]!()] as const), "status").map((o) => ({ ...o, hasSub: false, sub: "" })),
    pgPmAuthHint: "", pgFeeOn: req === "yes" && feeShown(prior, role), pgPhotoNeed: false,
    pgPfileIn: () => act.warn("pfile", t("A file is not attached on this page yet. Record the permit without one.")), pgPfileName: "",
    pgInspHasOld: !!prior && prior.inspections.length > 0, pgInspOld: prior ? prior.inspections.map((i) => ({ t: inspectionLine(i) })) : [],
    pgInspRes: c.opts(RESULTS.map((r) => [r, RESULT_WORD[r]!()] as const), "iRes"),
    pgPermitLabel: ui.busy ? t("Recording…") : t("Record"), pgPermitSave: act.save,
    kitChips: { PRM1: { cls: "kit-chip sv-f", aria: tp("Expires: {1}. How it is worked out", expiry), open: notice(t("Expires is worked out from the issue day and the permit expiry setting. Until that setting is set, it reads unknown.")), label: expiry } },
  };

  // ---- PG-CA
  const ck = ui.check;
  const withChange = (ck?.rows ?? []).map((r, n) => ({ r, n })).filter((x) => x.r.changes.length > 0 && !x.r.used && !!x.r.token);
  const check: Bag = {
    pgCaReady: !!ck && !ck.running && !ck.unavailable, pgCaUnavail: !!ck && !ck.running && ck.unavailable,
    pgCaRows: (ck?.rows ?? []).map((r, n) => ({
      head: r.head, src: r.src, ch: r.changes.map((x) => ({ t: x })), hasCh: r.changes.length > 0 && !r.used, none: r.changes.length === 0 && !r.used, used: r.used,
      use: () => act.useCheck(n),
    })),
    pgCaNone: ui.msg || (ck ? ck.noted.join(" · ") : ""),
    pgCaCredit: ck?.credit ?? "",
    pgCaAll: () => act.useCheck(null), pgCaAllOff: withChange.length === 0 || !online || ui.busy || !!ck?.running,
    pgCaAllWhy: !online ? t("Using City data needs a connection.") : ck?.running ? t("Checking the City…") : withChange.length === 0 ? t("No changes to use.") : "",
  };

  // ---- the site card
  const rd = data.readiness;
  const reviews: SiteReviewView[] = typeof rd === "string" ? [] : (rd.siteReviews ?? []);
  const head = c.installHead;
  const review = head ? (reviews.find((r) => r.scheduleEntryId === head.id) ?? null) : null;
  const siteMay = mayRecordSite(role, data);
  const sched = data.schedule;
  const siteNone = typeof rd === "string" ? c.stateWord(rd, t("the site review")) : typeof sched === "string" ? c.stateWord(sched, t("the install entry")) : !head ? t("No install entry to review.") : review ? "" : t("No review on this install date.");
  const site: Bag = {
    pgSiteFor: c.installWhen,
    pgSiteDone: !!review, pgSiteText: review ? tp("Weather {1} · site {2}{3}", review.weatherOk ? t("OK") : t("not OK"), review.siteOk ? t("OK") : t("not OK"), review.safetyNote ? ` · ${review.safetyNote}` : "") : "",
    pgSiteBy: review ? tp("Reviewed by {1}, {2}", nameOf(review.createdBy), c.dayOf(review.createdAt)) : "",
    pgSiteNone: !review, pgSiteNoneText: siteNone,
    pgSiteRec: siteMay && !!head && head.status !== "cancelled" && typeof rd !== "string",
    pgSiteGo: () => { if (head) act.open("site", { entId: head.id, f: {} }); },
  };

  // ---- P-79, the site review sheet (the kit sheet)
  const kit: Bag | null = sheet === "site"
    ? {
      kitSheetS: true, kitSheetId: "P-79", kitSheetTitle: tp("Site review · {1}", jn), kitSheetW: "width:460px", kitCloseAria: t("Close site review"), kitOn: { P79: true },
      kitSr: { install: c.installWhen, why: ui.msg, off: ui.busy || !online || !siteMay, label: ui.busy ? t("Saving…") : t("Record") },
      kitF: { weather: F.weather === "1", site: F.site === "1", safety: F.safety ?? "", sign: F.sign ?? "" },
      kitTog: { weather: () => act.field("weather", F.weather === "1" ? "" : "1"), site: () => act.field("site", F.site === "1" ? "" : "1") },
      kitIn: { safety: c.inF("safety"), sign: c.inF("sign") }, kitBad: { safety: ui.err.safety ? "true" : "false", sign: ui.err.sign ? "true" : "false" }, kitErr: { safety: ui.err.safety ?? "", sign: ui.err.sign ?? "" },
      kitSrSave: act.save, kitOffLine: !online ? tp("{1} needs a connection. Nothing was saved.", t("Recording the site review")) : "",
    }
    : null;

  return {
    bag: { ...card, ...permit, ...check, ...site },
    shp: { PG77: sheet === "permit", PGCA: sheet === "check" },
    pgIn: { reason: c.inF("reason"), authority: c.inF("authority"), number: c.inF("number"), applied: c.inF("applied"), issued: c.inF("issued"), finaled: c.inF("finaled"), fee: c.inF("fee"), cardFee: c.inF("cardFee"), iReq: c.inF("iReq"), iDay: c.inF("iDay"), iWin: c.inF("iWin") },
    kit,
  };
}
