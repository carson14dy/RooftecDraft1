// The Quote page (A31a P2): the generated screen's Page (the project frame, then PageBody) and PageAfter (app/ui/generated/_pages/Survey2-Quote.tsx) and the
// approve sheet P-40 (the shell's Sheets block) drawn from the page bag (./bag.ts) on the job's data (./data.ts). What the person does here calls the real routes.
// The dialogs the generated page does not hold are drawn by this page, as Overview draws Retire job: K6 (a reason, for return, void, decline and "mark failed"),
// K7 (the signed copy), "It was sent earlier", and P-31 (hand the approved version over). The shell's own Kit block is not bundled with this page.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useNavigate, useSearchParams } from "react-router";

import type { AgreementPageData, ContactView } from "../../../components/agreement/view";
import { zonedToIso } from "../../../components/agreement/view";
import { acknowledgeRequired, type ShownWarning, type WarningView, withAcknowledged } from "../../../lib/acknowledge";
import { api } from "../../../lib/api";
import { AcknowledgeWarnings } from "../../../kit/AcknowledgeWarnings";
import type { MemberRole } from "../../../lib/viewer";
import { menuKey } from "../../../kit/Menu";
import { syncModal, trapTab } from "../../../kit/Sheet";
import { useOnline } from "../../../shell/hooks";
import { dayText } from "../../../shell/ProjectFrame";
import { Page, PageAfter } from "../../../ui/generated/_pages/Survey2-Quote";
import { Sheets } from "../../../ui/generated/_shell/Sheets";
import type { Bag } from "../../../ui/runtime";
import { type Actions, NO_PREP, NO_UI, quoteBag, type UiState } from "./bag";
import {
  acceptVersion, approveVersion, COPY_METHODS, type CopyMethod, type DeliveryView, declineVersion, failedDelivery, handoffDelivery, newKey, type PrepareInput, prepareVersion, type PricingChoice,
  type QuoteData, type QuoteVersionHead, refOf, returnVersion, sentDelivery, typedDay, typedDollars, headTypedLines, notInclLines, prepLinesFrom, prepLinesGate, type PrepLines, typedPriceFromHead, type VersionRef, warningsOf, uploadSignedCopy, useQuoteData, voidVersion, withdrawVersion,
  currentOf,
} from "./data";
import { t, tp } from "./words";
import { StatusLine } from "../../../ui/StatusLine";
import { isSampleHead, SAMPLE_NO_SEND } from "../../../lib/sample-send";

type Dlg =
  | null
  | { kind: "return" | "void" | "decline" | "withdraw" }
  | { kind: "failed" | "earlier"; d: DeliveryView }
  | { kind: "signed" }
  | { kind: "send" }
  // A rule that warns and never stops: the warnings, what to send again with their fingerprints, what to say when it went through, and what to reset.
  | { kind: "ack"; title: string; warnings: WarningView[]; send: (fingerprints: string[]) => Promise<Result>; doneText: string; after?: () => void };

const MODAL_SHEETS = ["ap", "prep", "tp", "acc", "cmp"];

/** A modal box drawn by this page: focus on its heading, Tab kept inside, Escape closes. */
function Box({ id, title, close, closeAria, width, children }: { id: string; title: string; close: () => void; closeAria: string; width: string; children: ReactNode }) {
  useEffect(() => {
    syncModal(false);
    document.getElementById(`${id}-h`)?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => syncModal(false), 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="sh-modal">
      <div className="sh-scrim" aria-hidden="true" onClick={close} />
      <div id={id} className="sh-dlg kit-dlg" role="dialog" aria-modal="true" aria-labelledby={`${id}-h`} style={{ width }}>
        <div className="sh-dlgh">
          <h2 id={`${id}-h`} tabIndex={-1}>{title}</h2>
          <button type="button" className="sv-btn sh-x sv-f" aria-label={closeAria} onClick={close}>
            <svg width="14" height="14" aria-hidden="true"><use href="#kitg-x" /></svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

type Result = { ok: true } | { ok: false; message: string; status?: number };

/** K6: a reason is typed, and nothing happens until it is. */
function ReasonDialog(p: { id: string; title: string; hint: string; label: string; confirm: string; close: () => void; run: (reason: string) => Promise<Result>; done: () => void }) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return;
    if (!text.trim()) {
      setErr(t("Enter the reason."));
      document.getElementById(`${p.id}-text`)?.focus();
      return;
    }
    setBusy(true);
    setMsg("");
    const r = await p.run(text.trim());
    setBusy(false);
    if (r.ok) p.done();
    else setMsg(r.message);
  };
  return (
    <Box id={p.id} title={p.title} close={p.close} closeAria={t("Close this dialog")} width="440px">
      {msg ? <p className="kit-refuse" role="alert">{msg}</p> : null}
      <p className="kit-p kit-muted">{p.hint}</p>
      <label className="sv-lab">
        <span className="kit-lr">
          <span>{p.label}</span>
          <span className="sv-num"><span className="sv-vh">{t("Characters used: ")}</span>{text.length}</span>
        </span>
        <textarea id={`${p.id}-text`} className="sv-fld sv-f kit-ta" maxLength={500} value={text} aria-invalid={err ? "true" : "false"} onChange={(e) => { setText(e.target.value); setErr(""); }} />
      </label>
      {err ? <p className="sv-err" role="alert">{err}</p> : null}
      <div className="sh-acts">
        <button type="button" className="sv-btn sv-f" onClick={p.close}>{t("Cancel")}</button>
        <button type="button" className="sv-btn sv-pri sv-f" disabled={busy} onClick={() => void go()}>{p.confirm}</button>
      </div>
    </Box>
  );
}

/** A rule that warns and never stops (docs/spec/acknowledge.md): each warning with its Acknowledge; once every one is acknowledged the same request is sent again with their fingerprints. */
function AckDialog(p: { title: string; warnings: WarningView[]; close: () => void; run: (fingerprints: string[]) => Promise<Result>; done: () => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = p.warnings.filter((x) => !x.acknowledged);
  const open = pending.filter((x) => !chosen.includes(x.fingerprint));
  const go = async (fingerprints: string[]) => {
    setBusy(true);
    setMsg("");
    const r = await p.run(fingerprints);
    setBusy(false);
    if (r.ok) p.done();
    else setMsg(r.message);
  };
  const press = (fingerprint: string) => {
    const next = [...chosen, fingerprint];
    setChosen(next);
    if (pending.every((x) => next.includes(x.fingerprint))) void go(next);
  };
  return (
    <Box id="kit-k-ack" title={p.title} close={p.close} closeAria={t("Close this dialog")} width="440px">
      {msg ? <p className="kit-refuse" role="alert">{msg}</p> : null}
      <AcknowledgeWarnings warnings={open} onAcknowledge={press} busy={busy} />
      <div className="sh-acts">
        <button type="button" className="sv-btn sv-f" onClick={p.close}>{t("Cancel")}</button>
      </div>
    </Box>
  );
}

/** K7: the customer's signed copy of a sent quote. */
function SignedDialog(p: { close: () => void; run: (file: File, how: CopyMethod) => Promise<Result>; done: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [how, setHow] = useState("");
  const [err, setErr] = useState<{ file: string; how: string }>({ file: "", how: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return;
    const e = { file: file ? "" : t("Choose the signed file."), how: how ? "" : t("Choose how it came back.") };
    setErr(e);
    if (!file || !how) return;
    setBusy(true);
    setMsg("");
    const r = await p.run(file, how as CopyMethod);
    setBusy(false);
    if (r.ok) p.done();
    else setMsg(r.message);
  };
  return (
    <Box id="kit-k-K7" title={t("Attach a signed copy")} close={p.close} closeAria={t("Close attach a signed copy")} width="440px">
      {msg ? <p className="kit-refuse" role="alert">{msg}</p> : null}
      <div className="sv-lab">
        <span>{t("The signed file")}</span>
        <label className="kit-file sv-f">
          <input id="kit-f-file" type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" aria-invalid={err.file ? "true" : "false"} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setErr({ ...err, file: "" }); }} />
          <span className="kit-file-b" aria-hidden="true">{t("Choose a file…")}</span>
          <span className="kit-file-n">{file?.name ?? ""}</span>
        </label>
      </div>
      <p className="kit-p kit-muted">{t("A PDF, JPEG or PNG of 50 MB or less.")}</p>
      {err.file ? <p className="sv-err" role="alert">{err.file}</p> : null}
      <label className="sv-lab">
        {t("How it came back")}
        <select id="kit-f-came" className="sv-fld sv-f" value={how} aria-invalid={err.how ? "true" : "false"} onChange={(e) => { setHow(e.target.value); setErr({ ...err, how: "" }); }}>
          <option value="">{t("Choose how")}</option>
          {(Object.keys(COPY_METHODS) as CopyMethod[]).map((k) => <option key={k} value={k}>{t(COPY_METHODS[k])}</option>)}
        </select>
      </label>
      {err.how ? <p className="sv-err" role="alert">{err.how}</p> : null}
      <p className="kit-p kit-muted">{t("This is recorded and cannot be edited later. A correction is a new entry.")}</p>
      <div className="sh-acts">
        <button type="button" className="sv-btn sv-f" onClick={p.close}>{t("Cancel")}</button>
        <button type="button" className="sv-btn sv-pri sv-f" disabled={busy} onClick={() => void go()}>{busy ? t("Attaching…") : t("Attach")}</button>
      </div>
    </Box>
  );
}

/** "It was sent earlier": the day and time it went, between the handoff and now. */
function EarlierDialog(p: { zone: string; close: () => void; run: (sentAt: string) => Promise<Result>; done: () => void }) {
  const [when, setWhen] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return;
    let iso = "";
    try {
      iso = zonedToIso(when, p.zone);
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("Enter the day and time."));
      return;
    }
    setBusy(true);
    const r = await p.run(iso);
    setBusy(false);
    if (r.ok) p.done();
    else setErr(r.message);
  };
  return (
    <Box id="kit-k-sent-earlier" title={t("When was it sent?")} close={p.close} closeAria={t("Close when was it sent")} width="420px">
      <label className="sv-lab">
        {t("Sent at (Central time)")}
        <input id="kit-f-sent-at" className="sv-fld sv-f" type="datetime-local" step="1" value={when} aria-invalid={err ? "true" : "false"} onChange={(e) => { setWhen(e.target.value); setErr(""); }} />
      </label>
      <p className="kit-p kit-muted">{t("Between the handoff and now.")}</p>
      {err ? <p className="sv-err" role="alert">{err}</p> : null}
      <div className="sh-acts">
        <button type="button" className="sv-btn sv-f" onClick={p.close}>{t("Cancel")}</button>
        <button type="button" className="sv-btn sv-pri sv-f" disabled={busy} onClick={() => void go()}>{t("Mark sent")}</button>
      </div>
    </Box>
  );
}

type Channel = "none" | "sms_carson_phone" | "email_carson_mailbox" | "in_person";
interface Sent {
  name: string;
  channel: string;
  status: string;
  note: string;
  message: string;
  uri: string | null;
}

/** P-31: hand the approved version over. Queue one delivery per recipient, then hand each off; the message to send (or the paper) is shown here, once. */
function SendDialog(p: { versionId: string; jobId: string; validUntil: string | null; close: () => void; done: () => void }) {
  const [info, setInfo] = useState<Pick<AgreementPageData, "contacts" | "today" | "company"> | "loading" | "unavailable">("loading");
  const [channels, setChannels] = useState<Record<string, Channel>>({});
  const [points, setPoints] = useState<Record<string, string>>({});
  const [day, setDay] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const key = useRef(newKey());
  // Gates 2 (docs/spec/acknowledge.md): a newer version, or another version accepted, warns; Acknowledge sends the same request again.
  const [warnings, setWarnings] = useState<WarningView[]>([]);
  const [ack, setAck] = useState<string[]>([]);
  useEffect(() => {
    void api<AgreementPageData>("GET", `/api/projects/${p.jobId}/agreement`)
      .then((a) => {
        setInfo({ contacts: a.contacts, today: a.today, company: a.company });
        setChannels(Object.fromEntries(a.contacts.map((c, i) => [c.projectContactId, i === 0 ? (c.points.some((x) => x.kind === "phone") ? "sms_carson_phone" : "in_person") : "none"])));
      })
      .catch(() => setInfo("unavailable"));
  }, [p.jobId]);
  const contacts: ContactView[] = typeof info === "string" ? [] : info.contacts;
  const electronic = Object.values(channels).some((c) => c === "sms_carson_phone" || c === "email_carson_mailbox");
  const needsDay = electronic && !p.validUntil;
  const go = async (acknowledged: readonly string[] = ack) => {
    if (busy || typeof info === "string") return;
    const recipients: Array<{ projectContactId: string; channel: string; contactPointId?: string }> = [];
    for (const c of contacts) {
      const channel = channels[c.projectContactId] ?? "none";
      if (channel === "none") continue;
      if (channel === "in_person") {
        recipients.push({ projectContactId: c.projectContactId, channel });
        continue;
      }
      const kind = channel === "sms_carson_phone" ? "phone" : "email";
      const point = points[c.projectContactId] ?? c.points.find((x) => x.kind === kind)?.id;
      if (!point) return setErr(tp("{1} has no {2} on file.", c.name, kind === "phone" ? t("phone") : t("email")));
      recipients.push({ projectContactId: c.projectContactId, channel, contactPointId: point });
    }
    if (recipients.length === 0) return setErr(t("Choose who it goes to."));
    let linkExpiresOn: string | null = null;
    if (electronic && day.trim()) {
      linkExpiresOn = typedDay(day);
      if (!linkExpiresOn) return setErr(t("Enter the date like Nov 30, 2026."));
    } else if (needsDay) return setErr(t("Enter the last day the link works."));
    setBusy(true);
    setErr("");
    try {
      const asked = {
        idempotencyKey: key.current, purpose: "quote", versionId: p.versionId, recipients, mode: "manual", ...(linkExpiresOn ? { linkExpiresOn } : {}),
      };
      const made = await api<{ deliveries: DeliveryView[] }>("POST", "/api/deliveries", acknowledged.length ? withAcknowledged(asked, acknowledged) : asked);
      const out: Sent[] = [];
      for (const d of made.deliveries) {
        const r = d.status === "queued" ? await handoffDelivery(d.id, fetch) : null;
        const body = r && r.ok ? r.body : null;
        out.push({
          name: d.contactName, channel: d.channelText, status: body?.status ?? d.status,
          note: r && !r.ok ? r.message : body?.reason ?? "", message: body?.message ?? "", uri: body?.uri ?? null,
        });
      }
      key.current = newKey();
      setSent(out);
    } catch (e) {
      const asked = acknowledgeRequired(e);
      if (asked) setWarnings(asked);
      else setErr(e instanceof Error ? e.message : t("Nothing was saved. There is no connection."));
    }
    setBusy(false);
  };
  const acknowledge = (fingerprint: string) => {
    const next = [...new Set([...ack, fingerprint])];
    setAck(next);
    if (warnings.every((w) => w.acknowledged || next.includes(w.fingerprint))) void go(next);
  };
  const shownWarnings: ShownWarning[] = warnings.map((w) => (ack.includes(w.fingerprint) && !w.acknowledged ? { ...w, acknowledged: { by: "", at: "", pending: true as const } } : w));
  const close = sent ? p.done : p.close;
  return (
    <Box id="kit-s-P-31" title={t("Send the quote")} close={close} closeAria={t("Close send the quote")} width="520px">
      {info === "loading" ? <p className="kit-p" role="status">{t("Reading the contacts…")}</p> : null}
      {info === "unavailable" ? <p className="kit-refuse" role="alert">{t("The contacts could not be read. Close this and try again.")}</p> : null}
      {sent ? (
        <>
          <ul className="kit-hist" aria-label={t("Hand-overs on record")}>
            {sent.map((s, i) => (
              <li key={i}>
                <b data-sh-nw>{s.name}</b> · {s.channel} · {s.status}
                {s.note ? ` · ${s.note}` : ""}
                {s.message ? <div className="kit-msgbox">{s.message}</div> : null}
                {s.uri ? <a className="kit-act sv-f" href={s.uri}>{t("Open it")}</a> : null}
              </li>
            ))}
          </ul>
          <p className="kit-p kit-muted">{t("Nothing is sent by the app. Send it, then mark it sent from the Sent history.")}</p>
          <div className="sh-acts"><button type="button" className="sv-btn sv-pri sv-f" onClick={p.done}>{t("Close")}</button></div>
        </>
      ) : typeof info === "string" ? null : (
        <>
          {contacts.length === 0 ? <p className="kit-p kit-muted">{t("No owner or signer contact on this project.")}</p> : null}
          {contacts.map((c) => {
            const ch = channels[c.projectContactId] ?? "none";
            const kind = ch === "sms_carson_phone" ? "phone" : "email";
            const opts = c.points.filter((x) => x.kind === kind);
            return (
              <div className="kit-fixed" key={c.projectContactId}>
                <label className="sv-lab">
                  <span data-sh-nw>{c.name}</span>
                  <select className="sv-fld sv-f" value={ch} onChange={(e) => setChannels({ ...channels, [c.projectContactId]: e.target.value as Channel })}>
                    <option value="none">{t("Not this contact")}</option>
                    <option value="sms_carson_phone">{t("Text from my phone")}</option>
                    <option value="email_carson_mailbox">{t("Email from my mailbox")}</option>
                    <option value="in_person">{t("Paper, in person")}</option>
                  </select>
                </label>
                {ch === "sms_carson_phone" || ch === "email_carson_mailbox" ? (
                  <>
                    <label className="sv-lab">
                      {ch === "sms_carson_phone" ? t("Phone") : t("Email")}
                      <select className="sv-fld sv-f" value={points[c.projectContactId] ?? opts[0]?.id ?? ""} onChange={(e) => setPoints({ ...points, [c.projectContactId]: e.target.value })}>
                        {opts.map((x) => <option key={x.id} value={x.id}>{x.masked}{x.consent ? "" : ` (${t("no consent for this channel")})`}</option>)}
                      </select>
                    </label>
                    {(ch === "sms_carson_phone" ? c.eRecords.sms : c.eRecords.email) ? null : <p className="kit-p kit-muted">{t("No e-records consent is on file for this channel: the handoff will be held back.")}</p>}
                  </>
                ) : null}
              </div>
            );
          })}
          {electronic ? (
            <label className="sv-lab">
              {t("The link works until the end of")}
              <input id="kit-f-until" className="sv-fld sv-f" type="text" autoComplete="off" placeholder={tp("For example, {1}", dayText(info.today))} value={day} onChange={(e) => { setDay(e.target.value); setErr(""); }} />
            </label>
          ) : null}
          <AcknowledgeWarnings warnings={shownWarnings} onAcknowledge={acknowledge} busy={busy} />
          {err ? <p className="sv-err" role="alert">{err}</p> : null}
          <div className="sh-acts">
            <button type="button" className="sv-btn sv-f" onClick={p.close}>{t("Cancel")}</button>
            <button type="button" className="sv-btn sv-pri sv-f" disabled={busy} onClick={() => void go()}>{busy ? t("Sending…") : t("Queue for sending")}</button>
          </div>
        </>
      )}
    </Box>
  );
}

const asResult = (r: { ok: true } | { ok: false; message: string; status?: number }): Result => (r.ok ? { ok: true } : { ok: false, message: r.message, status: r.status });

export function Quote({ office, jobId, userId, role, timeZone }: { office: Bag; jobId: string; userId: string; role: MemberRole; timeZone?: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const picked = params.get("version") ?? "";
  const { data, reload, loadCompare, clearCompare, fetchedAt } = useQuoteData(jobId, { userId, role }, picked);
  const online = useOnline();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => setHost(document.body), []);
  const [ui, setUi] = useState<UiState>(NO_UI);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [status, setStatus] = useState("");
  const uiR = useRef(ui);
  uiR.current = ui;
  const dataR = useRef<QuoteData>(data);
  dataR.current = data;
  const busyR = useRef(false);
  // The idempotency keys: one per act, kept while it is retried, renewed once it has succeeded or its inputs have changed.
  const keys = useRef({ prep: newKey(), prepSig: "", tp: newKey(), tpSig: "", acc: newKey(), accSig: "", signed: newKey() });
  // Whether the open Prepare sheet has the head's typed lines (see PrepLines); `seq` drops the answer of a read the sheet no longer waits for.
  const prepRead = useRef<{ state: PrepLines; seq: number }>({ state: "unread", seq: 0 });
  const tpPrepared = useRef<{ price: string; ref: VersionRef } | null>(null);
  const patch = useCallback((p: Partial<UiState>) => setUi((u) => ({ ...u, ...p })), []);
  const say = useCallback((s: string) => setStatus(s), []);

  const zone = timeZone || "America/Chicago";
  const cur = typeof data.quote === "string" ? null : currentOf(data.quote);
  const detail = typeof data.detail === "string" || !data.detail ? null : data.detail;
  const shown: QuoteVersionHead | null = detail ? detail.version : cur;

  /** Run one call: the sheets' buttons are off while it is on its way, and a second press does nothing. */
  const run = useCallback(async (f: () => Promise<void>) => {
    if (busyR.current) return;
    busyR.current = true;
    patch({ busy: true });
    try {
      await f();
    } finally {
      busyR.current = false;
      patch({ busy: false });
    }
  }, [patch]);

  const act: Actions = useMemo(() => {
    const d = () => dataR.current;
    const detailNow = () => (typeof d().detail === "string" || !d().detail ? null : (d().detail as Exclude<QuoteData["detail"], string | null>));
    const quoteNow = () => (typeof d().quote === "string" ? null : (d().quote as Exclude<QuoteData["quote"], string>));
    const curNow = () => {
      const q = quoteNow();
      return q ? currentOf(q) : null;
    };
    const shownNow = () => detailNow()?.version ?? curNow();
    const holdUnset = () => {
      const x = shownNow();
      return !!x && !x.validUntil.known && x.validUntil.reason === "unset (CLK-10)";
    };
    const closeAll = () => {
      setUi((u) => ({ ...u, sheet: "", ap: { until: "", err: "", msg: "" } }));
      setDlg(null);
      clearCompare();
    };
    // A refusal that says the record moved on (409): the version the person was reading stays shown, with the refusal on it, instead of the newest taking its place.
    const hold = (id: string) => {
      setParams({ version: id }, { replace: true });
      reload();
    };
    const refreshed = (message: string) => {
      setStatus(message);
      reload();
    };
    return {
      go: (href) => navigate(href),
      patch,
      closePop: closeAll,
      pickVersion: (id) => setParams(id ? { version: id } : {}, { replace: true }),
      openApprove: () => patch({ sheet: "ap", ap: { until: "", err: "", msg: "" } }),
      approveGo: () => {
        const det = detailNow();
        if (!det) return;
        const typed = uiR.current.ap.until.trim();
        let day: string | null = null;
        if (typed) {
          day = typedDay(typed);
          if (!day) return patch({ ap: { ...uiR.current.ap, err: t("Enter the date like Nov 30, 2026."), msg: "" } });
        } else if (holdUnset()) return patch({ ap: { ...uiR.current.ap, err: t("Enter the date this price is valid until."), msg: "" } });
        void run(async () => {
          const r = await approveVersion(refOf(det), day, fetch);
          if (r.ok) {
            closeAll();
            refreshed(tp("Version {1} was approved.", det.version.number));
          } else if (warningsOf(r)) {
            // A rule that warns and never stops (2026-12-16): the sheet closes, the warning shows with its Acknowledge, and the same request goes again.
            setUi((u) => ({ ...u, sheet: "" }));
            setDlg({
              kind: "ack", title: t("Approve"), warnings: warningsOf(r)!, doneText: tp("Version {1} was approved.", det.version.number),
              send: async (fingerprints) => asResult(await approveVersion(refOf(det), day, fetch, fingerprints)),
            });
            // The page may have been stale (a newer version exists): keep this version on screen, as for any 409 (review F10).
            hold(det.version.id);
          } else {
            patch({ ap: { ...uiR.current.ap, msg: r.message } });
            // The re-read after a 409 shows the version as it now is, which closes P-40 (it draws only for a version still waiting): the refusal stays on the page's status line.
            if (r.status === 409) {
              say(r.message);
              hold(det.version.id);
            }
          }
        });
      },
      openReturn: () => setDlg({ kind: "return" }),
      openVoid: () => {
        setUi((u) => ({ ...u, sheet: "" }));
        setDlg({ kind: "void" });
      },
      openDecline: () => {
        setUi((u) => ({ ...u, sheet: "" }));
        setDlg({ kind: "decline" });
      },
      withdraw: () => setDlg({ kind: "withdraw" }),
      openPrepare: () => {
        patch({ sheet: "prep", prep: NO_PREP, prepErr: "" });
        // A new version starts from the newest one's typed work-not-included lines (the person can edit them); the server copies nothing forward.
        // "Prepare version N" waits for that read: a blank box that only means "not read yet" must never be sent as an empty list.
        const seq = prepRead.current.seq + 1;
        prepRead.current = { state: "pending", seq };
        const head = curNow()?.id ?? null;
        void (async () => {
          const r = await headTypedLines(head, detailNow(), fetch);
          if (prepRead.current.seq !== seq) return;
          const was = uiR.current.prepErr;
          const next = prepLinesFrom(r, uiR.current.prep.notIncl);
          prepRead.current = { state: next.state, seq };
          // A refusal shown while the read was still running goes away once it came back.
          patch({ prep: { ...uiR.current.prep, notIncl: next.box }, ...(next.error || was === prepLinesGate("pending") ? { prepErr: next.error } : {}) });
        })();
      },
      prepGo: () => {
        const pr = uiR.current.prep;
        const bad = (m: string) => patch({ prepErr: m });
        const unread = prepLinesGate(prepRead.current.state);
        if (unread) return bad(unread);
        let pricing: PricingChoice;
        if (pr.mode === "typed") {
          const m = typedDollars(pr.typed);
          if (!m.ok) return bad(m.message);
          pricing = { mode: "final-entered", total: m.text };
        } else pricing = pr.mode === "cost" ? { mode: "cost-derived" } : { mode: "direct-rate", basis: pr.mode };
        const extras: PrepareInput["extras"] = [];
        for (const e of pr.extras) {
          if (!e.t.trim() && !e.a.trim()) continue;
          const m = typedDollars(e.a);
          if (!e.t.trim()) return bad(t("Describe each extra."));
          if (!m.ok) return bad(`${e.t.trim()}: ${m.message}`);
          extras.push({ description: e.t.trim(), amount: m.text });
        }
        const sections = d().draft?.sections ?? [];
        const sec = pr.labSec || sections.find((s) => s.scope.kind === "in-scope")?.id || "";
        const laborOverrides: PrepareInput["laborOverrides"] = [];
        if (pr.labA.trim()) {
          const m = typedDollars(pr.labA);
          if (!m.ok) return bad(`${t("Labor entered by hand")}: ${m.message}`);
          if (!pr.labWhy.trim()) return bad(t("Labor entered by hand: enter why."));
          if (!sec) return bad(t("Choose the section."));
          laborOverrides.push({ sectionId: sec, amount: m.text, reason: pr.labWhy.trim() });
        }
        const steepAddOns: PrepareInput["steepAddOns"] = [];
        if (pr.stA.trim()) {
          const m = typedDollars(pr.stA);
          if (!m.ok) return bad(`${t("Steep add-on, per square")}: ${m.message}`);
          if (!pr.stWhy.trim()) return bad(t("Steep add-on: enter why."));
          if (!sec) return bad(t("Choose the section."));
          steepAddOns.push({ sectionId: sec, perSquare: m.text, reason: pr.stWhy.trim() });
        }
        const workNotIncluded = notInclLines(pr.notIncl);
        // The same request keeps its key, so a retry after a lost answer replays the version that request made; an edited one gets a new key.
        const head = curNow()?.id ?? null;
        const sig = JSON.stringify([head, pricing, extras, workNotIncluded, laborOverrides, steepAddOns]);
        if (keys.current.prepSig !== sig) {
          keys.current.prep = newKey();
          keys.current.prepSig = sig;
        }
        void run(async () => {
          const input = { idempotencyKey: keys.current.prep, expectedHeadVersionId: head, pricing, extras, workNotIncluded, laborOverrides, steepAddOns };
          const r = await prepareVersion(jobId, input, fetch);
          const asked = warningsOf(r);
          if (asked) {
            // A rule that warns and never stops (2026-12-16): the sheet closes, the warning shows with its Acknowledge, and the same request (same key) goes again.
            setUi((u) => ({ ...u, sheet: "" }));
            setDlg({
              kind: "ack", title: t("Prepare a version"), warnings: asked,
              doneText: asked.some((w) => w.key === "quote.prepare_on_accepted") ? t("Prepared as a change order on the accepted version.") : t("The version was prepared."),
              send: async (fingerprints) => asResult(await prepareVersion(jobId, { ...input, acknowledge: fingerprints }, fetch)),
              after: () => {
                keys.current.prep = newKey();
                setUi((u) => ({ ...u, sheet: "", prep: NO_PREP, prepErr: "" }));
                setParams({}, { replace: true });
              },
            });
            return;
          }
          if (!r.ok) {
            patch({ prepErr: r.message });
            if (r.status === 409) reload();
            return;
          }
          keys.current.prep = newKey();
          setUi((u) => ({ ...u, sheet: "", prep: NO_PREP, prepErr: "" }));
          setParams({}, { replace: true });
          refreshed(tp("Version {1} was prepared.", r.body.version.number));
        });
      },
      openCompare: () => {
        const q = quoteNow();
        const x = shownNow();
        patch({ sheet: "cmp" });
        if (!q || !x) return;
        const first = q.options.find((o) => o.position === 1)?.id ?? q.options[0]?.id ?? null;
        const vers = q.versions.filter((v) => v.amendsId === null && v.optionId === first);
        const prev = (v: QuoteVersionHead) => vers.find((y) => y.number === v.number - 1) ?? null;
        const b = vers.length > 1 ? (prev(x) ? x : vers.find((y) => y.number === x.number + 1)!) : null;
        const a = b ? prev(b) : null;
        if (a && b) loadCompare(a.id, b.id);
      },
      openHistory: () => patch({ sheet: "hist" }),
      openMore: () => patch({ sheet: uiR.current.sheet === "more" ? "" : "more" }),
      openAccept: () => {
        patch({ sheet: "acc", acc: { how: "", note: "" }, accE: "" });
      },
      acceptGo: () => {
        const det = detailNow();
        const { how, note } = uiR.current.acc;
        if (!det || !det.version.documentSha256) return;
        if (!how) return patch({ accE: t("Choose how the customer accepted.") });
        const doc = det.version.documentSha256;
        // The same request keeps its key (a retry replays); a changed one gets a new key.
        const sig = JSON.stringify([det.version.id, det.version.revision, how, note]);
        if (keys.current.accSig !== sig) {
          keys.current.acc = newKey();
          keys.current.accSig = sig;
        }
        void run(async () => {
          const acceptWith = (acknowledged: readonly string[]) => acceptVersion({ ...refOf(det), documentSha256: doc }, { way: how, note, signed: det.signedCopy, key: keys.current.acc, acknowledged }, fetch);
          const r = await acceptWith([]);
          if (r.ok) {
            keys.current.acc = newKey();
            closeAll();
            refreshed(tp("Version {1} was accepted.", det.version.number));
          } else if (warningsOf(r)) {
            // No valid-until date is set (CLK-10): the sheet closes, the warning shows with its Acknowledge, and the same request (same key) goes again.
            setUi((u) => ({ ...u, sheet: "" }));
            setDlg({
              kind: "ack", title: t("Record acceptance"), warnings: warningsOf(r)!, doneText: tp("Version {1} was accepted.", det.version.number),
              send: async (fingerprints) => asResult(await acceptWith(fingerprints)),
              after: () => { keys.current.acc = newKey(); },
            });
            hold(det.version.id);
          } else {
            patch({ accE: r.message });
            if (r.status === 409) hold(det.version.id);
          }
        });
      },
      foldToggle: () => setUi((u) => ({ ...u, fold: !u.fold })),
      tpGo: () => {
        const { price, until, why } = uiR.current.tp;
        const m = typedDollars(price);
        let day: string | null = null;
        const e = { msg: "", price: m.ok ? "" : m.message, until: "" };
        if (until.trim()) {
          day = typedDay(until);
          if (!day) e.until = t("Enter the date like Nov 30, 2026.");
        } else if (holdUnset()) e.until = t("Enter the date this price is valid until.");
        if (e.price || e.until || !m.ok) return patch({ tpE: e, tpOk: null });
        patch({ tpE: { msg: "", price: "", until: "" }, tpOk: { price: m.text, until: day ?? "", why }, tpConf: "", sheet: "tp" });
      },
      tpApprove: () => {
        const ok = uiR.current.tpOk;
        // Nothing to approve until the price and the day are entered and checked: say what to do, never do nothing.
        if (!ok) return say(t("Enter the price and the day, then check them before approving."));
        void run(async () => {
          // A draft prepared for another price is not approved: the price the person confirmed is the one that goes.
          // One read of the head serves the lines, the expected head and the key: a reload between them cannot pair one head's lines with another's id.
          const head = curNow()?.id ?? null;
          const sig = JSON.stringify([head, ok.price]);
          if (tpPrepared.current && tpPrepared.current.price !== ok.price) tpPrepared.current = null;
          if (!tpPrepared.current && keys.current.tpSig !== sig) {
            keys.current.tp = newKey();
            keys.current.tpSig = sig;
          }
          // The sheet stands alone, so the version it makes keeps the newest version's typed work-not-included lines, as the Prepare sheet starts with them.
          const r = await typedPriceFromHead({ projectId: jobId, head, shown: detailNow(), total: ok.price, validUntil: ok.until || null, key: keys.current.tp, prepared: tpPrepared.current?.ref ?? null }, fetch);
          if (r.prepared) tpPrepared.current = { price: ok.price, ref: r.prepared };
          if (r.done.ok) {
            tpPrepared.current = null;
            keys.current.tp = newKey();
            setUi((u) => ({ ...u, sheet: "", fold: false, tp: { price: "", until: "", why: "" }, tpOk: null, tpConf: "" }));
            setParams({}, { replace: true });
            return refreshed(t("The typed price was approved."));
          }
          patch({ tpConf: r.done.message });
          // The new draft stays on screen, with the refusal on it; a retry only approves it.
          if (r.prepared) setParams({ version: r.prepared.id }, { replace: true });
          if (r.done.status === 409 || r.prepared) reload();
        });
      },
      tpReload: () => {
        tpPrepared.current = null;
        keys.current.tp = newKey();
        setUi((u) => ({ ...u, sheet: "", tpOk: null, tpConf: "" }));
        reload();
      },
      openSend: () => (isSampleHead(d().head) ? say(SAMPLE_NO_SEND) : setDlg({ kind: "send" })),
      openSignedCopy: () => {
        keys.current.signed = newKey();
        setDlg({ kind: "signed" });
      },
      deliverySent: (del) => {
        void run(async () => {
          const r = await sentDelivery(del, null, fetch);
          if (r.ok) refreshed(t("Marked sent."));
          else setStatus(r.message);
        });
      },
      deliveryEarlier: (del) => setDlg({ kind: "earlier", d: del }),
      deliveryFail: (del) => setDlg({ kind: "failed", d: del }),
      openModel: () => void window.open(`/api/projects/${jobId}/model-file/content`, "_blank", "noopener"),
      retry: reload,
      menuKey: (e) => menuKey(e, () => setUi((u) => ({ ...u, sheet: u.sheet === "more" ? "" : u.sheet }))),
    };
  }, [jobId, navigate, patch, reload, run, say, setParams, loadCompare, clearCompare]);

  const v = useMemo(() => {
    const b = quoteBag({ jobId, role, userId, timeZone, data, picked, now, fetchedAt, offline: !online, ui, act, office });
    // P-40 draws no refusal line of its own (the generated sheet reads `kitMsg` only in other sheets): the server's refusal rides in the sheet's own note line.
    return ui.ap.msg && b.kitAp ? { ...b, kitAp: { ...(b.kitAp as Bag), why: ui.ap.msg } } : b;
  }, [jobId, role, userId, timeZone, data, fetchedAt, picked, now, online, ui, act, office]);

  // The sheets the generated page draws are modal (except the history drawer and the More menu): Tab stays inside, the page behind is inert, Escape closes.
  const modal = MODAL_SHEETS.includes(ui.sheet);
  useEffect(() => {
    if (!modal) return undefined;
    syncModal(false);
    document.querySelector<HTMLElement>(".sh-dlg h2")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") act.closePop();
      else if (e.key === "Tab") trapTab(e, false);
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      setTimeout(() => syncModal(false), 0);
    };
  }, [modal, act]);
  const side = ui.sheet === "hist" || ui.sheet === "more";
  useEffect(() => {
    if (!side) return undefined;
    if (ui.sheet === "more") document.querySelector<HTMLElement>("#pg-more-menu [role^='menuitem']")?.focus();
    else document.getElementById("pg-hist-h")?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && act.closePop();
    const away = (e: MouseEvent) => {
      const el = e.target as Element | null;
      if (ui.sheet === "more" && !el?.closest?.("#pg-more-menu, [aria-haspopup='menu']")) patch({ sheet: "" });
    };
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", away);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("mousedown", away);
    };
  }, [side, ui.sheet, act, patch]);

  const closeDlg = () => setDlg(null);
  /** A refusal that says the version moved on keeps this version shown, with the refusal on its dialog. */
  const held = (v: QuoteVersionHead, r: Result): Result => {
    if (!r.ok && r.status === 409) {
      setParams({ version: v.id }, { replace: true });
      reload();
    }
    return r;
  };
  const finished = (message: string) => () => {
    setDlg(null);
    setStatus(message);
    reload();
  };
  const x = shown;
  const loading = data.head === "loading" || data.quote === "loading";
  const dialog = (() => {
    if (!dlg || !x) return null;
    switch (dlg.kind) {
      case "return":
        return (
          <ReasonDialog id="kit-k-K6" title={tp("Return version {1}", x.number)} hint={t("The preparer prepares a new version with the change. A returned version is never approved.")} label={t("Why it is returned")} confirm={t("Return")}
            close={closeDlg} run={async (reason) => held(x, asResult(await returnVersion(x, reason, fetch)))} done={finished(tp("Version {1} was returned.", x.number))} />
        );
      case "void":
        return (
          <ReasonDialog id="kit-k-K6" title={tp("Void version {1}", x.number)} hint={t("A voided version can no longer be sent or accepted. It stays in the history.")} label={t("Why it is voided")} confirm={t("Void")}
            close={closeDlg} run={async (reason) => held(x, asResult(await voidVersion(x, reason, fetch)))} done={finished(tp("Version {1} was voided.", x.number))} />
        );
      case "decline":
        return (
          <ReasonDialog id="kit-k-K6" title={tp("Mark version {1} declined", x.number)} hint={t("The customer said no. What did they say?")} label={t("What the customer said")} confirm={t("Mark declined")}
            close={closeDlg} run={async (reason) => held(x, asResult(await declineVersion(x, reason, fetch)))} done={finished(tp("Version {1} was marked declined.", x.number))} />
        );
      case "withdraw":
        return (
          <ReasonDialog id="kit-k-K6" title={tp("Withdraw version {1}", x.number)} hint={tp("Withdrawing takes version {1} back from approval. Prepare a new version to change it.", x.number)} label={t("Why it is withdrawn")} confirm={t("Withdraw")}
            close={closeDlg} run={async (reason) => held(x, asResult(await withdrawVersion(x.id, fetch, reason)))} done={finished(tp("Version {1} was withdrawn.", x.number))} />
        );
      case "failed":
        return (
          <ReasonDialog id="kit-k-K6" title={t("Mark it failed")} hint={t("It did not reach the customer. What happened?")} label={t("What happened")} confirm={t("Mark failed")}
            close={closeDlg} run={async (reason) => asResult(await failedDelivery(dlg.d, reason, fetch))} done={finished(t("Marked failed."))} />
        );
      case "earlier":
        return <EarlierDialog zone={zone} close={closeDlg} run={async (at) => asResult(await sentDelivery(dlg.d, at, fetch))} done={finished(t("Marked sent."))} />;
      case "signed":
        return (
          <SignedDialog close={closeDlg}
            run={async (file, how) => {
              const r = await uploadSignedCopy(x.id, file, how, keys.current.signed, fetch);
              const asked = warningsOf(r);
              if (!asked) return asResult(r);
              // A rule that warns and never stops: the same file goes again with the fingerprints, under the same key.
              setDlg({
                kind: "ack", title: t("Attach a signed copy"), warnings: asked, doneText: t("The signed copy was attached."),
                send: async (fingerprints) => asResult(await uploadSignedCopy(x.id, file, how, keys.current.signed, fetch, fingerprints)),
                after: () => { keys.current.signed = newKey(); },
              });
              return { ok: false, message: "" };
            }}
            done={() => { keys.current.signed = newKey(); finished(t("The signed copy was attached."))(); }} />
        );
      case "ack":
        return (
          <AckDialog title={dlg.title} warnings={dlg.warnings} close={closeDlg}
            run={async (fingerprints) => held(x, await dlg.send(fingerprints))} done={() => { dlg.after?.(); finished(dlg.doneText)(); }} />
        );
      case "send":
        return <SendDialog versionId={x.id} jobId={jobId} validUntil={x.validUntil.known ? x.validUntil.value : null} close={closeDlg} done={finished(t("The hand-over was recorded."))} />;
      default:
        return null;
    }
  })();

  return (
    <div data-sh-words style={{ display: "contents" }}>
      {loading ? <p className="kit-p" role="status">{t("Loading the job…")}</p> : null}
      <StatusLine text={status} />
      {Page(v)}
      {host
        ? createPortal(
            <div data-sh-words style={{ display: "contents" }}>
              {PageAfter(v)}
              {v.kitSheetS ? Sheets(v) : null}
              {dialog}
            </div>,
            host,
          )
        : null}
    </div>
  );
}
