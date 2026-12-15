// The late cancellation requests of an executed agreement (owner6): a customer's written cancellation sent after every cancellation window had ended is kept as a request, and the Owner or an Admin
// releases the customer (the agreement is cancelled, with any documented costs kept recorded) or holds to the contract. Drawn under the generated page, on SendPanel's pattern (./Send.tsx); the
// generated page is not edited. Money is exact cents, as text, never a float. The insurer-denial question sits here because the generated cancellation sheet cannot send it.
import { formatDollarsGrouped } from "@rooftec/domain";
import { useState } from "react";

import { api, ApiError } from "../../../lib/api";
import type { AgreementPage } from "./data";
import { HOWS } from "./ui";
import { t, tp } from "./words";

type Agreement = NonNullable<AgreementPage["agreement"]>;
type Request = Agreement["cancellationRequests"][number];

/** "1250", "$1,250" or "1,250.5" as exact cents text ("125000", "125050"); empty is null (not stated); anything else is not an amount. No float is used. */
export function parseCostsKept(typed: string): { ok: true; cents: string | null } | { ok: false } {
  const s = typed.trim().replace(/^\$/, "").replace(/\s+/g, "");
  if (s === "") return { ok: true, cents: null };
  const m = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return { ok: false };
  const cents = BigInt(m[1]!.replace(/,/g, "")) * 100n + BigInt((m[2] ?? "").padEnd(2, "0") || "0");
  return cents > 999_999_999_999_999n ? { ok: false } : { ok: true, cents: cents.toString() };
}

/** The insurer-denial question is asked only on an executed storm or insurance job whose two windows both have known ends that are past. */
export function insurerQuestionShown(a: Agreement | null): boolean {
  if (!a || a.state !== "executed" || !a.clocks.started) return false;
  if (!a.notices.kinds.includes("storm_notice")) return false;
  const ended = (c: { ends: { known: boolean; text?: string | null } } | null) => c !== null && c.ends.known && !!c.ends.text;
  if (!ended(a.clocks.sd) || !ended(a.clocks.ftc)) return false;
  // The hold's own reading of "now": released or releasable, or held with no window open and no unknown window.
  const h = a.hold;
  return h.status === "released" || h.status === "releasable" || (h.status === "held" && !h.reasons.includes("windows_open") && !h.reasons.includes("holiday_table_gap"));
}

const WHY: Record<string, string> = {
  sent_after_both_windows: t("It was sent after both cancellation windows had ended."),
  sent_after_both_windows_no_insurer_denial: t("It was sent after both cancellation windows had ended, and the Owner stated that no insurer denial reached the customer in the 72 hours before."),
};

const decisionText = (d: Request["decisions"][number]): string => {
  if (d.decision === "hold") return t("Held to the contract");
  return d.costsKeptCents === null ? t("Released: documented costs kept not stated") : tp("Released: documented costs kept {1}", formatDollarsGrouped(BigInt(d.costsKeptCents)));
};

export function LateCancellation({ page, insurerNone, onInsurer, onDone, online }: { page: AgreementPage; insurerNone: boolean; onInsurer: (none: boolean) => void; onDone: (notice: string) => void; online: boolean }) {
  const a = page.agreement;
  const [open, setOpen] = useState<string | null>(null);
  const [costs, setCosts] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  // History stays on the page after a release cancels the agreement (read only); decisions are taken on an executed agreement only.
  if (!a || !page.can.manage || (a.state !== "executed" && a.state !== "cancelled")) return null;
  const live = a.state === "executed";
  const requests = a.cancellationRequests;
  const question = insurerQuestionShown(a);
  if (requests.length === 0 && !question) return null;

  const decide = (r: Request, decision: "release" | "hold") => {
    if (busy) return;
    const parsed = decision === "release" ? parseCostsKept(costs) : ({ ok: true, cents: null } as const);
    if (!parsed.ok) return setErr(t("Enter the costs kept as dollars and cents, like 1250 or 1250.50, or leave it empty."));
    const n = note.trim();
    if (n.length > 500) return setErr(t("A note is 500 characters or fewer."));
    setBusy(true);
    setErr("");
    api("POST", `/api/agreements/${a.id}/cancellation-requests/${r.id}/decision`, { decision, revision: a.revision, ...(parsed.cents !== null ? { costsKeptCents: parsed.cents } : {}), ...(n ? { note: n } : {}) })
      .then(() => {
        setBusy(false);
        setOpen(null);
        setCosts("");
        setNote("");
        onDone(decision === "release" ? t("The customer was released; the agreement is cancelled.") : t("Held to the contract"));
      })
      .catch((e: unknown) => {
        setBusy(false);
        // The server's own sentence; a stale revision or a decided request is also read again.
        setErr(e instanceof ApiError ? e.message : t("The connection dropped, so it may or may not have been saved. Try again."));
        if (e instanceof ApiError && e.status === 409) onDone("");
      });
  };

  return (
    <div data-testid="late-cancellation">
      {question ? (
        <fieldset className="kit-fs" data-testid="insurer-denial">
          <legend>{t("For a notice sent after both windows on a storm or insurance job: did the insurer deny the claim, in whole or in part, in the 72 hours before the customer sent it?")}</legend>
          <label className="kit-p">
            <input type="radio" name="pg-insurer" checked={insurerNone} onChange={() => onInsurer(true)} /> {t("No denial in those 72 hours")}
          </label>
          <label className="kit-p">
            <input type="radio" name="pg-insurer" checked={!insurerNone} onChange={() => onInsurer(false)} /> {t("Denied, or not known")}
          </label>
        </fieldset>
      ) : null}
      {requests.length > 0 ? (
        <section className="kit-panel" aria-label={t("Late cancellation request")}>
          <h2 className="kit-p">{t("Late cancellation request")}</h2>
          {live ? <p className="kit-p" role="note">
            {t("The agreement stays executed until the Owner releases the customer. The costs kept are a record only: the refund owed is still worked out as before, pending counsel.")}
          </p> : null}
          {requests.map((r) => {
            const last = r.decisions.at(-1);
            const decidable = live && !r.decisions.some((d) => d.decision === "release");
            return (
              <div key={r.id} role="group" aria-label={tp("Late cancellation request sent {1}", r.sentAt ?? "")} className="kit-p">
                <p className="kit-p">{tp("Sent {1}, received {2}, {3}.", r.sentAt ?? t("not stated"), r.receivedAt ?? t("not stated"), HOWS[r.method] ?? r.method)}</p>
                <p className="kit-p">{WHY[r.why] ?? r.why}</p>
                {r.note ? <p className="kit-p">{r.note}</p> : null}
                {live && r.decisions.length === 0 ? <p className="kit-p">{t("Waiting for the Owner’s decision")}</p> : null}
                {r.decisions.map((d, i) => (
                  <p className="kit-p" key={i}>
                    {decisionText(d)}
                    {d.decidedAt ? ` · ${d.decidedAt}` : ""}
                    {d.decidedBy ? ` · ${d.decidedBy}` : ""}
                    {d.note ? ` · ${d.note}` : ""}
                  </p>
                ))}
                {decidable ? (
                  open === r.id ? (
                    <form
                      className="kit-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        decide(r, "release");
                      }}
                    >
                      <label className="sv-fld" htmlFor={`pg-late-costs-${r.id}`}>
                        {t("Documented costs kept, in dollars (optional)")}
                      </label>
                      <input id={`pg-late-costs-${r.id}`} className="kit-input" type="text" inputMode="decimal" autoComplete="off" value={costs} onChange={(e) => (setErr(""), setCosts(e.target.value))} />
                      <label className="sv-fld" htmlFor={`pg-late-note-${r.id}`}>
                        {t("Note (optional)")}
                      </label>
                      <input id={`pg-late-note-${r.id}`} className="kit-input" type="text" autoComplete="off" value={note} onChange={(e) => (setErr(""), setNote(e.target.value))} />
                      <button type="submit" className="kit-act sv-btn" disabled={busy || !online}>
                        {busy ? t("Saving…") : t("Record the release")}
                      </button>
                      <button type="button" className="kit-act sv-btn" onClick={() => (setOpen(null), setErr(""))}>
                        {t("Cancel")}
                      </button>
                    </form>
                  ) : (
                    <div className="kit-row">
                      <button type="button" className="kit-act sv-btn" disabled={busy || !online} onClick={() => (setOpen(r.id), setErr(""))}>
                        {t("Release the customer…")}
                      </button>
                      {last?.decision === "hold" ? null : (
                        <button type="button" className="kit-act sv-btn" disabled={busy || !online} onClick={() => decide(r, "hold")}>
                          {t("Hold to the contract")}
                        </button>
                      )}
                    </div>
                  )
                ) : null}
              </div>
            );
          })}
          {err ? (
            <div className="kit-banner" role="alert">
              {err}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
