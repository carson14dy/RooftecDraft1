// The Production page's Change orders card, its two sheets (PG-83 start a change request, PG-PR customer price), the Approve sheet (the kit sheet P-84) and the Return dialog (P-41) (A36b, PR 3).
// Pure, on the page's bag (./bag.ts calls it): no I/O, no clock of its own, no design logic and no sample data. The meaning of each key follows the design's logic
// (app/ui/legacy/Project-Production.logic.ts), read and not imported.
//   * What the server says is what shows. A request's price is "unknown" until the Owner or an Admin prices it, and then only the version and its state; the amounts come from the change-order read,
//     which only the Owner and Admins are given. Every other role's card is its scope: "Scope change. No amounts are shown here." No dollar figure reaches the General contractor's page.
//   * Start (PG-83) is the General contractor's on a job the count rule lets him write, and the Owner's or an Admin's; it holds scope, quantities and costs and no price. Sales and the Project manager
//     do not see the control. Price, approve and return are the Owner's or an Admin's; the author takes back his own open request.
//   * A change order is a practice copy (questions 35 and 47): the design's practice-copy text and the two "unknown, set by counsel" lines stay, and no send button is offered.
//   * Upload of the signed form, apply, the impact tiles and the hidden condition are PR 4: their keys stay quiet.
import type { MemberRole } from "../../../lib/viewer";
import { centsText } from "../materials/actions";
import type { Bag } from "../../../ui/runtime";
import type { ChangeOrderRow, ChangeOrdersBody, ChangeRequestView } from "./co-data";
import { applyCard } from "./co-apply";
import { lineCount, requestOf } from "./co-save";
import type { PageData } from "./data";
import type { Actions, ApprState, UiState } from "./ui";
import { sentences, t, tp } from "./words";

export interface CoCtx {
  role: MemberRole;
  jobId: string;
  jn: string;
  data: PageData;
  me: { userId: string; name: string } | null;
  online: boolean;
  act: Actions;
  ui: UiState;
  /** The Owner, an Admin, or the General contractor on a job the count rule lets him write. */
  writes: boolean;
  /** A hidden condition is recorded on the job, so PG-83 offers its kind (A36b PR 4). */
  hidden?: boolean;
  dayOf: (iso: string) => string;
  stateWord: (l: "loading" | "unavailable" | "denied" | "missing", what: string) => string;
  opts: (list: ReadonlyArray<readonly [string, string]>, key: string) => Array<{ label: string; pressed: string; pick: () => void }>;
  inF: (k: string) => (e: { target?: { value?: string } } | string) => void;
  tabHref: (k: string) => string;
}

export interface CoParts {
  /** The card's keys and the sheets' own. */
  bag: Bag;
  /** Which of the page's sheet flags this card sets. */
  shp: Record<string, boolean>;
  /** The inputs and the invalid flags the sheets add to the page's. */
  pgIn: Bag;
  pgBadA: Bag;
  /** The shell's generic sheet (P-84), when the Approve sheet is open. */
  kit: Bag | null;
}

const KIND_WORD: Record<string, () => string> = { scope: () => t("Scope"), credit: () => t("Credit"), hidden_condition: () => t("Hidden condition"), price: () => t("Price") };
const WORD: Record<string, () => string> = {
  sent: () => t("Sent for pricing and approval"), draft: () => t("Priced, waiting for approval"), approved: () => t("Approved"), issued: () => t("Approved"), accepted: () => t("Applied"),
  returned: () => t("Returned"), withdrawn: () => t("Withdrawn"), voided: () => t("Voided"), superseded: () => t("Superseded"),
};
const CLS: Record<string, string> = {
  sent: "kit-pill is-held", draft: "kit-pill is-held", approved: "kit-pill is-handed", issued: "kit-pill is-handed", accepted: "kit-pill is-sent", returned: "kit-pill is-failed", withdrawn: "kit-pill is-not", voided: "kit-pill is-not", superseded: "kit-pill is-not",
};
const wordOf = (s: string): string => WORD[s]?.() ?? t("Closed");

/** Cents as text, with its sign ("-30000" as "-$300.00"). Text in, text out; nothing is added up. An amount that is not whole cents reads "unknown", never $0. */
export function money(c: string | null | undefined): string {
  const m = c === null || c === undefined ? null : /^(-?)(\d+)$/.exec(c);
  return m ? (m[1] ? "-" : "") + centsText(BigInt(m[2]!)) : t("unknown");
}
export const signed = (c: string): string => (/^\d+$/.test(c) && c !== "0" ? "+" : "") + money(c);

interface Item {
  key: string;
  req: ChangeRequestView | null;
  ver: ChangeOrderRow | null;
  /** The state the card draws: "sent" for an open request, else the request's end or the version's state, or "superseded". */
  state: string;
  /** The newest change order, when this one is superseded by it. */
  by?: number | null;
}

function itemsOf(reqs: ChangeRequestView[], orders: ChangeOrdersBody | null): Item[] {
  const stateOf = (r: ChangeRequestView): string => (r.status === "open" ? "sent" : r.status === "priced" ? (typeof r.price === "string" ? "draft" : (r.price.state ?? "draft")) : r.status);
  if (!orders) return reqs.map((r) => ({ key: r.id, req: r, ver: null, state: stateOf(r) }));
  const byVersion = new Map(orders.changes.map((v) => [v.versionId, v]));
  const used = new Set<string>();
  const out: Item[] = [];
  // The requests still waiting for a person come first, newest first; then each version, newest first, with the request it priced.
  for (const r of reqs) {
    const vid = typeof r.price === "string" ? null : r.price.versionId;
    if (vid && byVersion.has(vid)) continue;
    out.push({ key: r.id, req: r, ver: null, state: stateOf(r) });
  }
  // Each prepare supersedes the option's head: a change order still waiting, approved or issued, with a newer one after it, can no longer be approved or applied (the server answers 409 superseded).
  const newest = Math.max(0, ...orders.changes.map((v) => v.number));
  for (const v of [...orders.changes].sort((a, b) => b.number - a.number)) {
    const r = reqs.find((q) => typeof q.price !== "string" && q.price.versionId === v.versionId) ?? null;
    if (!used.has(v.versionId)) out.push({ key: v.versionId, req: r, ver: v, state: ["draft", "approved", "issued"].includes(v.state) && v.number < newest ? "superseded" : v.state, by: v.number < newest ? newest : null });
    used.add(v.versionId);
  }
  return out;
}

const firstName = (n: string | null): string => (n ? (n.split(" ")[0] ?? n) : t("the preparer"));
const qtyText = (l: { quantity: number | null; unit: string | null }): string => (l.quantity === null ? t("quantity unknown") : l.unit ? tp("estimated quantity {1} {2}", l.quantity, l.unit) : tp("estimated quantity {1}", l.quantity));
const costText = (c: string | null): string => tp("estimated cost {1}", c === null ? t("not entered") : money(c));
/** A dollar amount the server wrote ("$10450.00") with the thousands comma the rest of the card uses ("$10,450.00"); any other value (a pitch, a percent, a band) as it came. */
const grouped = (v: string): string => v.replace(/^(-?\$?)(\d{4,})(\.\d+)?$/, (_m, a: string, d: string, f: string | undefined) => a + d.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (f ?? ""));

export function changeOrders(c: CoCtx): CoParts {
  const { role, data, act, ui, online } = c;
  const owner = role === "owner_admin";
  const gc = role === "general_contractor";
  const F = ui.f;
  const sheet = ui.sheet;
  const reqBody = typeof data.changes === "string" ? null : data.changes;
  const ordBody = typeof data.changeOrders === "string" ? null : data.changeOrders;
  // The amounts are the Owner's and the Admins' and are shown only when their read is back.
  const seeAmt = owner && !!ordBody;
  const items = reqBody ? itemsOf(reqBody.changeRequests, seeAmt ? ordBody : null) : [];
  const jn = c.jn;
  const focus = (id: string) => () => {
    if (typeof document !== "undefined") document.getElementById(id)?.focus();
  };

  // ---- the card
  const cards = items.map((it) => {
    const { req, ver, state } = it;
    const id = "pg-co-h-" + it.key;
    const mine = !!req && !!c.me && req.createdBy === c.me.userId;
    const open = !!req && req.status === "open";
    const author = req?.createdByName ?? null;
    const kindWord = KIND_WORD[req?.kind ?? ver?.kind ?? ""]?.() ?? "";
    const prep = [
      req ? tp("Prepared by {1}, {2}", author ?? t("unknown"), c.dayOf(req.createdAt)) : "",
      kindWord,
      (req?.midInstall ?? ver?.midInstall) === undefined ? "" : (req?.midInstall ?? ver?.midInstall) ? t("mid-install: yes") : t("mid-install: no"),
    ].filter(Boolean).join(" · ");
    // Lines: the scope for everyone; the Owner's and Admins' page adds the costs the request carried and the customer price once priced. An amount not entered or not set reads so, never $0.
    const lineAt = (i: number) => (req && ver && req.lines.length === ver.lines.length && req.lines[i]?.text === ver.lines[i]?.text ? req.lines[i]! : null);
    const lines = (ver && seeAmt ? ver.lines.map((l, i) => ({ text: l.text, price: signed(l.cents), q: lineAt(i) })) : (req?.lines ?? []).map((l) => ({ text: l.text, price: seeAmt ? t("price unknown") : "", q: l }))).map((l) => ({
      t: [
        l.text,
        l.q ? qtyText(l.q) : "",
        seeAmt && l.q && l.q.costCents !== undefined ? costText(l.q.costCents) : "",
        l.price,
      ].filter(Boolean).join(" · "),
    }));
    const applied = ver?.state === "accepted" && seeAmt ? tp("Accepted, locked. Applied {1}. Contract v{2} became {3}.", ver.acceptedAt ? c.dayOf(ver.acceptedAt) : t("unknown"), ver.number, money(ver.newTotal)) : "";
    const returned = req?.status === "returned" ? tp("Returned to {1}: {2}", author ?? t("the preparer"), req.returnReason ?? "") : "";
    const canPrice = owner && open && !!ordBody?.root && ordBody.contractTotal !== null;
    const live = state !== "superseded";
    const canApprove = owner && !!ver && ver.state === "draft" && live;
    const canWithdraw = mine && open;
    const canReturnReq = owner && open && !mine;
    const canReturnVer = owner && !!ver && ver.state === "draft" && live;
    const canReturn = canWithdraw || canReturnReq || canReturnVer;
    const num = ver?.number ?? 0;
    return {
      id, why: "pg-co-why-" + it.key, head: ver ? tp("Change order v{1}", num) : tp("Change request · {1}", kindWord), word: wordOf(state), cls: CLS[state] ?? "kit-pill is-not",
      prep, reason: req?.reason ?? ver?.reason ?? "", lines, hasPhotos: false, photos: "",
      totals: ver && seeAmt ? tp("Old contract {1} · This change {2} · New contract {3}", money(ver.oldTotal), signed(ver.change), money(ver.newTotal)) : open && owner ? t("Customer price: unknown. It is set before the change order is approved.") : "",
      hasTotals: owner && (!!ver ? seeAmt : open),
      priceLine: owner && open ? tp("{1} sent the scope, quantities and costs. The Owner sets the customer price before approving it.", author ?? t("the preparer")) : "", hasPriceLine: owner && open,
      sentLine: mine && open && req ? tp("Sent for pricing and approval · {1}", c.dayOf(req.createdAt)) : "", hasSent: mine && open,
      gcScope: t("Scope change. No amounts are shown here."), hasGcScope: !owner,
      approved: "", hasApproved: false, sendRec: "", hasSendRec: false,
      applied, hasApplied: applied !== "", returned, hasReturned: returned !== "", superseded: it.by ? tp("Superseded by change order v{1}.", it.by) : "", hasSuperseded: !live, stale: "", hasStale: false,
      own: canPrice || canApprove || canReturn,
      canPrice, price: () => req && act.open("price", { entId: req.id, f: {} }),
      canApprove, apOff: !online, apWhy: canApprove && !online ? t("Approving needs a connection.") : "", approve: () => ver && act.apprOpen(ver.versionId),
      canReturn, retLabel: !canReturn ? "" : canWithdraw ? t("Withdraw request…") : canReturnReq ? tp("Return it to {1}…", firstName(author)) : tp("Return change order v{1}…", num),
      ret: () => {
        if (canWithdraw && req) act.withdrawRequest(req.id);
        else if (canReturnReq && req) act.open("ret", { entId: req.id, f: { rk: "request" } });
        else if (ver) act.open("ret", { entId: ver.versionId, f: { rk: "version" } });
      },
      canOpen: false, openHref: "", openLabel: "", canAgain: false, again: () => {},
      noSend: owner && !!ver && live && (ver.state === "approved" || ver.state === "issued"),
      // The signed form and the apply (A36b PR 4): the Owner's and Admins', on an approved or issued change order that is not superseded.
      ...applyCard({ owner, online, superseded: !live, ver, why: "pg-co-why-" + it.key, act, dayOf: c.dayOf }),
    };
  });

  const lin = [
    ...(seeAmt && ordBody!.root ? [{ t: tp("v{1} · Accepted (contract)", ordBody!.root.number), href: c.tabHref("quote"), isLink: true, btn: false, lock: true, go: () => {} }] : []),
    ...[...items].reverse().map((it) => {
      const kind = KIND_WORD[it.req?.kind ?? it.ver?.kind ?? ""]?.() ?? "";
      return {
        t: it.ver ? tp("v{1} · Change order · {2}", it.ver.number, wordOf(it.state)) : tp("Change request · {1} · {2}", kind, wordOf(it.state)),
        href: "", isLink: false, btn: true, lock: it.state === "accepted", go: focus("pg-co-h-" + it.key),
      };
    }),
  ];

  // ---- the head of the card: the contract in force for the Owner and Admins, the state of the read for anyone it did not come back for
  const contractNo = ordBody?.root ? (ordBody.contractVersionId === ordBody.root.versionId ? ordBody.root.number : (ordBody.changes.find((v) => v.versionId === ordBody.contractVersionId)?.number ?? null)) : null;
  const contract = (() => {
    if (typeof data.changes === "string") return c.stateWord(data.changes, t("the change orders"));
    if (!owner) return "";
    if (typeof data.changeOrders === "string") return c.stateWord(data.changeOrders, t("the change-order amounts"));
    if (!ordBody!.root) return t("No executed agreement yet");
    return contractNo === null || ordBody!.contractTotal === null ? t("Contract: unknown") : tp("Contract in force v{1} · {2}", contractNo, money(ordBody!.contractTotal));
  })();

  // ---- who starts one
  const rdy = typeof data.readiness === "string" ? null : data.readiness;
  const agreement = rdy?.facts.find((f) => f.line === "agreement");
  const executed = owner ? !ordBody || ordBody.root !== null : !(agreement && agreement.status !== "ready");
  const mayStart = c.writes && (owner || gc) && !!reqBody && executed;
  // Each sentence is its own text segment, so each has its own row in the person's language (the shell turns one segment at a time).
  const note = sentences([
    reqBody && items.length === 0 ? t("No change request or change order on this job yet.") : "",
    gc && mayStart ? t("You enter the scope, quantities and costs. The Owner sets the customer price, approves and applies it.") : "",
    !owner && !gc && reqBody ? t("The General contractor, the Owner or an Admin starts a change order. You read it here.") : "",
    owner && ordBody && !ordBody.root ? t("A change order needs an executed agreement.") : "",
  ]);

  // ---- PG-83: a change request (scope, quantities and costs; no price)
  const n = lineCount(F);
  const rows = Array.from({ length: n }, (_x, i) => {
    const key = (k: string) => `l${i}${k}`;
    return {
      i, tLab: tp("Line {1}: what changes", i + 1), delLab: tp("Remove line {1}", i + 1), idT: `pg-f-l${i}t`, idA: `pg-f-l${i}a`, idQ: `pg-f-l${i}q`, idC: `pg-f-l${i}c`,
      t: F[key("t")] ?? "", amount: "", qty: F[key("q")] ?? "", cost: F[key("c")] ?? "", canDel: n > 1,
      del: () => {
        for (let j = i; j < n - 1; j += 1) for (const k of ["t", "q", "c"]) act.field(`l${j}${k}`, F[`l${j + 1}${k}`] ?? "");
        for (const k of ["t", "q", "c"]) act.field(`l${n - 1}${k}`, "");
        act.field("n", String(n - 1));
      },
      inT: c.inF(key("t")), inA: () => {}, inQ: c.inF(key("q")), inC: c.inF(key("c")),
    };
  });
  const amends = owner ? contract : t("the executed agreement of this job");

  // ---- PG-PR: the customer price of one request
  const priceReq = sheet === "price" ? requestOf(data.changes, ui.entId) : null;
  const priceRows = (priceReq?.lines ?? []).map((l, i) => ({
    id: `pg-f-p${i}`, label: [l.text, qtyText(l), l.costCents !== undefined ? costText(l.costCents) : ""].filter(Boolean).join(" · "), v: F[`p${i}`] ?? "", inP: c.inF(`p${i}`),
  }));

  // ---- P-84: the kit's approve sheet on a change-order version
  const apVer = sheet === "appr" ? (ordBody?.changes.find((v) => v.versionId === ui.entId) ?? null) : null;
  const ap: ApprState | null = apVer ? ui.appr : null;
  // One whole sentence per row, so the shell turns it into Español by one pattern row, its parts (the amounts, the date) by their own rows.
  const apLines = (ap?.changed ?? []).map((x) => {
    const used = x.value === undefined ? "" : grouped(x.value);
    const amounts = x.amountHidden || x.value === undefined ? t("price not shown") : !x.default ? tp("no default, used {1}", used) : x.default.known ? tp("default {1}, used {2}", grouped(x.default.value), used) : tp("no default ({1}), used {2}", x.default.reason, used);
    return { t: tp("{1} ({2}): {3}, changed from the default by {4}, {5}", x.what, x.id, amounts, x.by ?? t("unknown"), x.at ? c.dayOf(x.at) : t("time unknown")) };
  });
  const apReady = ap?.state === "ready";
  const busy = ui.busy;
  const kit: Bag | null = apVer
    ? {
        kitSheetS: true, kitSheetId: "P-84", kitSheetTitle: tp("Approve change order v{1}, {2}?", apVer.number, jn), kitSheetW: "width:440px", kitCloseAria: t("Close approve change order"),
        kitAp: {
          on: true, isCo: true, version: tp("Change order v{1} · {2}", apVer.number, jn), totalLabel: t("This change"), total: signed(apVer.change), after: money(apVer.newTotal), unknown: false,
          untilLabel: t("Price valid until"),
          untilHelp: ap?.holdUnset ? t("Required, because the price-hold days are not set (CLK-10).") : t("Left empty, the price is valid for the company’s price-hold days from the approval day. Type a date to change it for this version."),
          chg: apLines, hasChg: apLines.length > 0, noChg: apReady && apLines.length === 0,
          why: !ap || ap.state === "loading" ? t("Reading the change order…") : ap.state === "failed" ? ap.message : !online ? t("Needs a connection") : "",
          off: !apReady || !online || busy, label: busy ? t("Approving…") : t("Approve"),
        },
        kitF: { until: F.until ?? "" }, kitBad: { until: ui.err.until ? "true" : "false" }, kitErr: { until: ui.err.until ?? "" }, kitIn: { until: c.inF("until") }, kitMsg: ui.msg,
        kitApGo: act.save, kitOffHold: !apReady || !online || busy, kitOffLine: !online ? tp("{1} needs a connection. Nothing was saved.", t("Approving the change order")) : "",
      }
    : null;

  // ---- P-41: the Return dialog (a request goes back through its route, a version through the version's)
  const retReq = sheet === "ret" && F.rk === "request" ? requestOf(data.changes, ui.entId) : null;
  const retVer = sheet === "ret" && F.rk === "version" ? (ordBody?.changes.find((v) => v.versionId === ui.entId) ?? null) : null;
  const coRet = sheet === "ret" && (retReq || retVer)
    ? {
        on: true, title: retReq ? tp("Return the change request to {1}", firstName(retReq.createdByName)) : tp("Send change order v{1} back", retVer!.number),
        hint: retReq ? tp("{1} sees the reason and can start a new request.", firstName(retReq.createdByName)) : t("The reason is kept with the change order. Prepare a new one to go on."),
        label: t("Why it goes back"), confirm: busy ? t("Returning…") : t("Return"), max: retReq ? 1000 : 500, text: F.reason ?? "", err: ui.err.reason ?? "",
        msg: ui.msg || (!online ? tp("{1} needs a connection. Nothing was saved.", t("Returning it")) : ""), off: busy || !online, close: act.close, change: c.inF("reason"), go: act.save, closeAria: t("Close return"), cancel: t("Cancel"),
      }
    : { on: false };

  return {
    bag: {
      pgCoPrep: mayStart, pgCoPrepGo: () => act.open("co", { f: { n: "1" } }), pgCoX: sheet === "co" ? "true" : "false", pgCoContract: contract, pgLin: lin, pgCoCards: cards,
      pgCoPrepNote: note, pgCoPriceNote: t("The Owner sets the customer price before approving it."), pgCoAmendNote: t("It amends the contract and never changes it. The Owner approves every change order before it goes anywhere."),
      // PG-83: a request holds quantities and costs for the Owner's page and the General contractor's alike, and no price.
      pgCoH: tp("Prepare a change order · {1}", jn), pgCoAmends: amends, pgCoKinds: c.opts([["scope", t("Scope")], ["credit", t("Credit")], ...(c.hidden ? [["hidden_condition", t("Hidden condition")] as const] : [])], "kind"), pgCoMids: c.opts([["yes", t("Yes")], ["no", t("No")]], "mid"),
      pgCoLines: rows, pgCoGc: true, pgCoAmt: false, pgCoLiveOn: false, pgCoMore: n < 50, pgCoAdd: () => act.field("n", String(n + 1)), pgCoMeasure: c.tabHref("measure"),
      pgCoErrLines: ui.err.lines ?? "", pgCoSave: act.save, pgCoLabel: busy ? t("Sending…") : gc ? t("Send for pricing and approval") : t("Submit the request"),
      // PG-PR
      pgPrH: priceReq ? tp("Set the customer price · {1}", KIND_WORD[priceReq.kind]?.() ?? "") : "", pgPrLines: priceRows, pgPrLabel: busy ? t("Saving…") : t("Set the price"), pgPrSave: act.save, pgPrErr: ui.err.prices ?? "",
      pgStaleReload: () => c.act.retry(), coRet,
    },
    shp: { PG83: sheet === "co", PGPR: sheet === "price" },
    pgIn: { reason: c.inF("reason") },
    pgBadA: { kind: ui.err.kind ? "true" : "false", reason: ui.err.reason ? "true" : "false", mid: ui.err.mid ? "true" : "false" },
    kit,
  };
}
