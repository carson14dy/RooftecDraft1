import { useEffect, useState } from "react";

import { api } from "../../lib/api";
import { FormError, useSubmit } from "../measurements/bits";
import { customerText } from "../quote/view";

/**
 * The company's identity block (S49) that the contract, the notice and the customer's link print: the legal name and
 * address (required before an agreement is prepared, since the notice must give them) and the City and SD excise licence
 * numbers, which print "not set" until entered. Owner/Admin edits them through PATCH /company with the revision read;
 * only documents rendered afterwards use the new values. Everyone else reads them.
 */

interface Company {
  name: string;
  legal_name: string | null;
  legal_address: string | null;
  city_license_no: string | null;
  excise_license_no: string | null;
  revision: number;
}

const FIELDS = [
  ["legal_name", "legalName", "Legal name", true],
  ["legal_address", "legalAddress", "Legal address", true],
  ["city_license_no", "cityLicenseNo", "City contractor licence no.", false],
  ["excise_license_no", "exciseLicenseNo", "SD excise tax licence no.", false],
] as const;

/** The panel shell with the load error and a Retry, shown when the company record could not be read (never nothing). */
export function IdentityLoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <section className="panel stack tight" aria-labelledby="identity-h" data-testid="identity">
      <header>
        <div>
          <h2 id="identity-h">Company identity (S49)</h2>
        </div>
      </header>
      <p className="error" role="alert">
        {message}
      </p>
      <div>
        <button className="btn" type="button" onClick={onRetry}>
          Retry
        </button>
      </div>
    </section>
  );
}

export function IdentityForm({ canEdit, onDone }: { canEdit: boolean; onDone: () => void }) {
  const [company, setCompany] = useState<Company | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    let live = true;
    api<Company>("GET", "/api/company")
      .then((c) => {
        if (!live) return;
        setCompany(c);
        setLoadError(null);
      })
      .catch((e: unknown) => {
        if (live) setLoadError(e instanceof Error && e.message ? e.message : "Could not load the company record.");
      });
    return () => {
      live = false;
    };
  }, [round]);
  const reload = () => {
    setRound((n) => n + 1);
    onDone();
  };
  const { error, busy, run } = useSubmit(reload, reload);
  if (!company) return loadError === null ? null : <IdentityLoadFailed message={loadError} onRetry={() => setRound((n) => n + 1)} />;
  return (
    <section className="panel stack tight" aria-labelledby="identity-h" data-testid="identity">
      <header>
        <div>
          <h2 id="identity-h">Company identity (S49)</h2>
          <p>Printed on the contract, the notice and the customer's link. Only documents made afterwards use a change.</p>
        </div>
      </header>
      {canEdit ? (
        <form
          className="form"
          aria-label="Company identity"
          key={company.revision}
          onSubmit={run(
            async (f) => {
              const body: Record<string, unknown> = { name: company.name, revision: company.revision };
              for (const [column, key, label] of FIELDS) {
                const v = (f.elements.namedItem(key) as HTMLInputElement).value.trim();
                const was = company[column];
                if (v === (was ?? "")) continue;
                body[key] = v === "" ? null : customerText(v, label);
              }
              await api("PATCH", "/api/company", body);
            },
            () => setSaved(true),
          )}
        >
          {FIELDS.map(([column, key, label, required]) => (
            <div className="field" key={key}>
              <label htmlFor={`s49-${key}`}>
                {label}
                {required ? "" : " (optional)"}
              </label>
              <input className="input" id={`s49-${key}`} name={key} defaultValue={company[column] ?? ""} maxLength={200} placeholder="not set" />
            </div>
          ))}
          <FormError error={error} />
          {saved ? (
            <p className="ok-note" role="status">
              Saved. Documents prepared from now on print these values.
            </p>
          ) : null}
          <div>
            <button className="btn" type="submit" disabled={busy}>
              Save the identity block
            </button>
          </div>
        </form>
      ) : (
        <dl className="kv compact wrap">
          {FIELDS.map(([column, key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{company[column] ?? <span className="unknown">not set</span>}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
