import { formatLongDay } from "@rooftec/domain";

import { api } from "../../lib/api";
import { FormError, useSubmit } from "../measurements/bits";
import { shortHash } from "../quote/view";
import { type AgreementView, DOC_TEXT, PAPER_TEXT, SHOWN_TEXT, SOURCE_TEXT, WARNING_TEXT } from "./view";

/**
 * One agreement's record (S24, C12, D20/R1, invariant 2): its shown state (sent, partially signed and superseded are read
 * from the record, never stored), the quote version and document hash it binds, the paper of record, the ownership check
 * with its C12 warnings, the contract and notice as stored with their short hashes, and Void while it is only approved.
 */

const ICON: Record<string, string> = {
  approved: "m5 12 5 5L20 7",
  sent: "M4 12 20 4l-4 16-4-6zM12 14l8-10",
  partially_signed: "M4 20h16M6 16l10-10 3 3L9 19H6z",
  executed: "m5 12 5 5L20 7M3 21h18",
  cancelled: "M5 5l14 14M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  voided: "M6 6l12 12M18 6 6 18",
  superseded: "M5 12h14M13 6l6 6-6 6",
};

export function ShownPill({ shown }: { shown: AgreementView["shown"] }) {
  return (
    <span className={`pill state-pill agreement-${shown}`} data-state={shown} data-testid="agreement-state">
      <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICON[shown] ?? ICON.approved} />
      </svg>
      {SHOWN_TEXT[shown]}
    </span>
  );
}

interface Props {
  agreement: AgreementView;
  canManage: boolean;
  onDone: () => void;
  onConflict: (message: string) => void;
}

export function AgreementPanel({ agreement: a, canManage, onDone, onConflict }: Props) {
  const voidForm = useSubmit(onDone, onConflict, { conflictShownByCaller: true });
  return (
    <section className="panel stack tight" aria-labelledby="agreement-h" data-testid="agreement-panel">
      <header>
        <div>
          <h2 id="agreement-h">Agreement for quote version {a.versionNumber}</h2>
          <p>Prepared and approved by {a.approved.name ?? "a former member"}, {a.approved.at ?? "time not recorded"}.</p>
        </div>
        <ShownPill shown={a.shown} />
      </header>
      {a.warnings.length > 0 ? (
        <ul className="plain-list" data-testid="c12-warnings">
          {a.warnings.map((w) => (
            <li key={w} className="notice warn">
              <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3 2 20h20zM12 10v4M12 17.5v.01" />
              </svg>
              <span>{WARNING_TEXT[w]}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="kv compact wrap">
        <div>
          <dt>Quote document</dt>
          <dd>
            v{a.versionNumber}, <span className="hash">{shortHash(a.hashes.quote)}</span>
          </dd>
        </div>
        <div>
          <dt>Paper of record</dt>
          <dd>{PAPER_TEXT[a.paperOfRecord]}</dd>
        </div>
        <div>
          <dt>Ownership check</dt>
          <dd>{a.ownerCheck ? `${SOURCE_TEXT[a.ownerCheck.source]}, ${formatLongDay(a.ownerCheck.on)}` : "not recorded"}</dd>
        </div>
        <div>
          <dt>Rules pack</dt>
          <dd data-testid="agreement-pack">
            {a.rulesPack.line}
            {a.rulesPack.current ? "" : " (an older pack than the server runs)"}
          </dd>
        </div>
      </dl>
      <ul className="doc-links" aria-label="Stored documents">
        {a.documents.map((d) => (
          <li key={d.kind}>
            <a className="btn" href={d.url} target="_blank" rel="noopener" data-testid={`doc-${d.kind}`}>
              {DOC_TEXT[d.kind]}
            </a>
            <span className="hash" title="SHA-256 of the stored PDF">
              {d.short}
            </span>
          </li>
        ))}
      </ul>
      {a.voided ? (
        <div className="notice" data-testid="voided-note">
          <div>
            <b>Voided</b>
            <p>
              {a.voided.reason} ({a.voided.name ?? "a former member"}, {a.voided.at ?? "time not recorded"})
            </p>
          </div>
        </div>
      ) : null}
      {canManage && a.state === "approved" ? (
        <details className="fold">
          <summary>
            <span className="btn-like">Void this agreement</span>
          </summary>
          <form
            className="form inset"
            aria-label="Void this agreement"
            onSubmit={voidForm.run((f) => {
              const reason = (f.elements.namedItem("void-reason") as HTMLTextAreaElement).value.trim();
              return api("POST", `/api/agreements/${a.id}/void`, { reason, revision: a.revision });
            })}
          >
            <div className="field">
              <label htmlFor="void-reason">Why</label>
              <textarea className="input" id="void-reason" name="void-reason" required maxLength={500} rows={2} />
              <span className="hint">A voided agreement stays in the record. Nothing more is signed or sent for it; prepare a new one.</span>
            </div>
            <FormError error={voidForm.error} />
            <div>
              <button className="btn" type="submit" disabled={voidForm.busy}>
                Void the agreement
              </button>
            </div>
          </form>
        </details>
      ) : null}
    </section>
  );
}
