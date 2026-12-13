// What the Production page's change-order sheets send (A36b, PR 3), on ./save.ts's pattern: one request on one idempotency key, the server's sentence is the page's, and a 409 asks for a new read.
//   * PG-83 submits a change request: scope, quantities and costs, never a price (POST /api/projects/:id/change-requests). A quantity is typed with its unit ("42 ft"); a blank quantity or
//     cost is not known and is sent as absent, never as 0.
//   * PG-PR prices a request into a change-order version through the prepare route (changeOrder.changeRequestId). The new total is the contract's total plus the typed line amounts, so the
//     lines add up to the change the server checks; the amounts are typed by the Owner or an Admin and nothing here derives a price.
//   * P-84 approves a version on the revision and snapshot hash the sheet read; P-41 returns a request (its own route) or a version (the version's route, on its revision).
import { api, ApiError } from "../../../lib/api";
import { amountText, parseDay } from "../materials/actions";
import type { ChangeRequestView, ChangeOrdersBody } from "./co-data";
import { currentHidden } from "./hc-data";
import { failed, type Outcome, type SaveEnv } from "./save";
import type { ApprState, ChangedRow } from "./ui";
import { t, tp } from "./words";

const clean = (s: string | undefined): string => String(s ?? "").trim();
const MAX_LINES = 50;

/** The heading each of this card's sheets puts focus on when it opens. */
export const CO_FOCUS: Record<string, string> = { co: "pg-83-h", price: "pg-pr-h", appr: "kit-sheet-s-h", ret: "co-ret-h" };
/** What each save is called in the offline sentence. */
export const CO_WHAT: Record<string, () => string> = {
  co: () => t("Sending the change request"), price: () => t("Setting the customer price"), appr: () => t("Approving the change order"), ret: () => t("Returning it"),
};

/** How many change lines the PG-83 sheet holds (the field `n`; 1 to 50). */
export function lineCount(f: Record<string, string>): number {
  const n = Number(f.n);
  return Number.isInteger(n) && n >= 1 && n <= MAX_LINES ? n : 1;
}

/** "42 ft" as 42 and "ft"; blank is not known (null, never 0); a bare number or a unit-less quantity is refused (the server needs the unit with the quantity). */
export function parseQuantity(raw: string): { ok: true; quantity: number | null; unit: string | null } | { ok: false } {
  const s = clean(raw);
  if (!s) return { ok: true, quantity: null, unit: null };
  // The number is plain digits or digits grouped in threes ("1,200"), with one optional decimal part; the unit starts with a letter, so a second "." or a stray "," is refused, never split into a unit.
  const m = /^(\d{1,3}(?:,\d{3})+|\d{1,7})(\.\d{1,4})?\s*(\p{L}.{0,19})$/u.exec(s);
  const quantity = m ? Number(m[1]!.replace(/,/g, "") + (m[2] ?? "")) : 0;
  const unit = m ? m[3]!.trim() : "";
  if (!m || !(quantity > 0) || quantity > 1_000_000 || unit.length < 1 || unit.length > 20 || /[\u0000-\u001f]/.test(unit)) return { ok: false };
  return { ok: true, quantity, unit };
}

/** Plain dollar text ("120.00", "1,200") as whole cents (text), or null when it is not an amount. Zero is allowed (a cost may be $0.00). */
export function dollarsToCents(raw: string): string | null {
  const a = amountText(raw, true);
  if (!a.ok || a.value === null) return null;
  const [whole, frac = ""] = a.value.split(".");
  return String(BigInt(whole! + (frac + "00").slice(0, 2)));
}

/** Whole cents as the plain dollar text the prepare route takes ("-300.00"). */
export function centsToDollars(c: bigint): string {
  const neg = c < 0n;
  const d = (neg ? -c : c).toString().padStart(3, "0");
  return `${neg ? "-" : ""}${d.slice(0, -2)}.${d.slice(-2)}`;
}

/** A change line's customer price, typed with an optional sign ("450.00", "-180.00"): whole cents, never zero. */
export function signedCents(raw: string): { ok: true; cents: bigint } | { ok: false; err: string; blank: boolean } {
  const s = clean(raw).replace(/^\$/, "").replace("−", "-");
  const neg = s.startsWith("-");
  const a = amountText(neg ? s.slice(1).replace(/^\$/, "") : s, false);
  if (!a.ok) return { ok: false, err: a.err, blank: false };
  if (a.value === null) return { ok: false, err: "", blank: true };
  const c = BigInt(dollarsToCents(a.value)!);
  return { ok: true, cents: neg ? -c : c };
}

const NO_READ = (msg: string): Outcome => ({ done: false, msg, reload: true });
/** A refusal that says the record moved: the sheet's values are stale, so it closes with the server's sentence and the page reads again. */
const moved = (e: unknown): Outcome => (e instanceof ApiError && e.status === 409 ? { done: false, msg: e.message, reload: true, close: true } : failed(e));

/** The newest version on the contract's option (a priced change names the head it was read on). */
function headVersionId(o: ChangeOrdersBody): string | null {
  const last = [...o.changes].sort((a, b) => a.number - b.number).at(-1);
  return last?.versionId ?? o.root?.versionId ?? null;
}

export async function runCoSave(env: SaveEnv): Promise<Outcome> {
  const { ui, data, key } = env;
  const F = ui.f;
  try {
    switch (ui.sheet) {
      case "co": {
        const err: Record<string, string> = {};
        // The hidden_condition kind goes only with the job's current hidden condition (A36b PR 4); the request names it.
        const hidden = currentHidden(data.hidden);
        const kind = F.kind === "scope" || F.kind === "credit" || (F.kind === "hidden_condition" && hidden) ? F.kind : null;
        const reason = clean(F.reason);
        if (!kind) err.kind = t("Choose the kind.");
        if (!reason) err.reason = t("Say why the job changes.");
        else if (reason.length > 1000) err.reason = t("The reason is 1,000 characters at most.");
        if (F.mid !== "yes" && F.mid !== "no") err.mid = t("Say whether the install has started.");
        const lines: Array<Record<string, unknown>> = [];
        let lineErr = "";
        for (let i = 0; i < lineCount(F); i += 1) {
          const text = clean(F[`l${i}t`]);
          const rawQ = clean(F[`l${i}q`]);
          const rawC = clean(F[`l${i}c`]);
          if (!text && !rawQ && !rawC) continue;
          const q = parseQuantity(rawQ);
          const cost = rawC ? dollarsToCents(rawC) : null;
          if (!text) lineErr ||= tp("Line {1}: say what changes.", i + 1);
          else if (text.length > 500) lineErr ||= tp("Line {1}: say it in 500 characters or fewer.", i + 1);
          else if (!q.ok) lineErr ||= tp("Line {1}: enter the quantity with its unit, like 42 ft. Leave it empty when it is not known.", i + 1);
          else if (rawC && cost === null) lineErr ||= tp("Line {1}: enter the cost as a number, like 120.00.", i + 1);
          else lines.push({ text, ...(q.ok && q.quantity !== null ? { quantity: q.quantity, unit: q.unit } : {}), ...(cost !== null ? { costCents: cost } : {}) });
        }
        if (!lineErr && lines.length === 0) lineErr = t("Enter at least one change line.");
        if (lineErr) err.lines = lineErr;
        if (Object.keys(err).length) return { done: false, err, msg: Object.keys(err).length > 1 ? tp("Fix the {1} marked fields. Nothing was recorded.", Object.keys(err).length) : "" };
        await api("POST", `/api/projects/${encodeURIComponent(env.jobId)}/change-requests`, { idempotencyKey: key, kind, reason, midInstall: F.mid === "yes", lines, ...(kind === "hidden_condition" && hidden ? { hiddenConditionId: hidden.id } : {}) });
        return { done: true, notice: t("Change request sent for pricing and approval.") };
      }
      case "price": {
        const req = typeof data.changes === "string" ? null : (data.changes.changeRequests.find((r) => r.id === ui.entId) ?? null);
        const orders = typeof data.changeOrders === "string" ? null : data.changeOrders;
        if (!req || req.status !== "open" || !orders || !orders.root || orders.contractTotal === null) return NO_READ(t("The change request was not read, so nothing was saved."));
        const head = headVersionId(orders);
        let sum = 0n;
        const lines: Array<{ text: string; amount: string }> = [];
        for (let i = 0; i < req.lines.length; i += 1) {
          const c = signedCents(F[`p${i}`] ?? "");
          if (!c.ok) return { done: false, err: { [`p${i}`]: "1", prices: c.blank ? tp("Line {1}: enter the customer price, like 450.00 or -180.00.", i + 1) : tp("Line {1}: the price is not valid. {2}", i + 1, c.err) } };
          sum += c.cents;
          lines.push({ text: req.lines[i]!.text, amount: centsToDollars(c.cents) });
        }
        const total = BigInt(orders.contractTotal) + sum;
        if (total <= 0n) return { done: false, err: { prices: t("The new contract would not be above $0.00.") } };
        await api("POST", `/api/projects/${encodeURIComponent(env.jobId)}/quote-versions`, {
          idempotencyKey: key, expectedHeadVersionId: head, pricing: { mode: "final-entered", total: centsToDollars(total) },
          changeOrder: { kind: req.kind, reason: req.reason, midInstall: req.midInstall, changeRequestId: req.id, lines },
        });
        return { done: true, notice: t("Customer price set. Approve it next.") };
      }
      case "appr": {
        const a = ui.appr;
        if (!a || a.state !== "ready") return NO_READ(t("The change order was not read, so nothing was approved."));
        const typed = clean(F.until);
        let until: string | null = null;
        if (typed) {
          until = parseDay(typed, env.today);
          if (!until) return { done: false, err: { until: t("Enter the date like Nov 30, 2026.") } };
        } else if (a.holdUnset) return { done: false, err: { until: t("Enter the date this price is valid until.") } };
        await api("POST", `/api/quote-versions/${encodeURIComponent(ui.entId)}/approve`, { revision: a.revision, snapshotSha256: a.snapshotSha256, ...(until ? { validUntil: until } : {}) });
        return { done: true, notice: t("Change order approved.") };
      }
      case "ret": {
        const reason = clean(F.reason);
        const isRequest = F.rk === "request";
        if (!reason) return { done: false, err: { reason: t("Enter the reason.") } };
        if (reason.length > (isRequest ? 1000 : 500)) return { done: false, err: { reason: isRequest ? t("The reason is 1,000 characters at most.") : t("The reason is 500 characters at most.") } };
        if (isRequest) {
          await api("POST", `/api/change-requests/${encodeURIComponent(ui.entId)}/return`, { idempotencyKey: key, reason });
          return { done: true, notice: t("Request returned.") };
        }
        const d = await api<{ version: { revision: number } }>("GET", `/api/quote-versions/${encodeURIComponent(ui.entId)}`);
        await api("POST", `/api/quote-versions/${encodeURIComponent(ui.entId)}/return`, { reason, revision: d.version.revision });
        return { done: true, notice: t("Change order returned.") };
      }
      default:
        return { done: false };
    }
  } catch (e) {
    return ui.sheet === "appr" || ui.sheet === "price" || (ui.sheet === "ret" && F.rk !== "request") ? moved(e) : failed(e);
  }
}

/** The author takes back an open change request. */
export async function runRequestWithdraw(id: string, key: string): Promise<Outcome> {
  try {
    await api("POST", `/api/change-requests/${encodeURIComponent(id)}/withdraw`, { idempotencyKey: key });
    return { done: true, notice: t("Request withdrawn.") };
  } catch (e) {
    return failed(e);
  }
}

/** The Approve sheet's reads: the version (revision, snapshot hash, whether CLK-10 is set) and the list of prices that differ from their default. A failed read says so; nothing is guessed. */
export async function loadApproval(versionId: string): Promise<ApprState> {
  const id = encodeURIComponent(versionId);
  const none = { revision: 0, snapshotSha256: "", holdUnset: false, changed: [] as ChangedRow[] };
  try {
    const [d, c] = await Promise.all([
      api<{ version: { revision: number; snapshotSha256: string; validUntil?: { known: boolean; reason?: string } } }>("GET", `/api/quote-versions/${id}`),
      api<{ changedPrices?: ChangedRow[] }>("GET", `/api/quote-versions/${id}/changed-prices`),
    ]);
    const v = d.version;
    return { state: "ready", message: "", revision: v.revision, snapshotSha256: v.snapshotSha256, holdUnset: v.validUntil?.known === false && v.validUntil.reason === "unset (CLK-10)", changed: Array.isArray(c.changedPrices) ? c.changedPrices : [] };
  } catch (e) {
    return { ...none, state: "failed", message: e instanceof ApiError ? e.message : t("The change order could not be read. Try again.") };
  }
}

/** The request a price sheet is opened on, from the page's read. */
export const requestOf = (changes: { changeRequests: ChangeRequestView[] } | string, id: string): ChangeRequestView | null => (typeof changes === "string" ? null : (changes.changeRequests.find((r) => r.id === id) ?? null));
