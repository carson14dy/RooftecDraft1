import { type SignerRelationship, SIGNER_RELATIONSHIPS } from "@rooftec/domain";
import { useState } from "react";

import { api, ApiError } from "../../lib/api";
import { FormError, useFormKey, useSubmit } from "../measurements/bits";
import { shortHash, validText } from "../quote/view";
import { type AgreementPageData, RELATIONSHIP_TEXT, WARNING_TEXT } from "./view";

/**
 * Prepare an agreement (Owner/Admin; S24, C12, D20/R1): the quote version it binds, who signs and as what, the paper
 * of record and the ownership check. Preparing is also Owner/Admin's approval: the contract and the two-copy notice are
 * rendered once and stored with their SHA-256. Preview shows the exact lines that would print, with no write.
 * Preparing needs the company's legal name and address (S49); the licences print "not set". A tenant or other
 * non-owner signer warns (C12) and never blocks.
 */

interface LineView {
  text: string;
  size?: number;
  bold?: boolean;
  gap?: number;
  pageBreak?: boolean;
}

export function AgreementLines({ lines, label, testId }: { lines: LineView[]; label: string; testId: string }) {
  return (
    <div className="doc-preview">
      <div className="doc-page" data-testid={testId} role="document" aria-label={label}>
        {lines.map((l, i) => (
          <p key={i} className={`doc-line${l.bold ? " bold" : ""}${l.pageBreak ? " page-break" : ""}`} data-size={l.size ?? 10} data-gap={l.gap ?? 0}>
            {l.text}
          </p>
        ))}
      </div>
    </div>
  );
}

interface Props {
  page: AgreementPageData;
  onDone: () => void;
}

const MISSING_NAMES: Record<string, string> = { company_phone: "Company phone" };

/** The preview's `missing` list as one short line: each value the notice needs and the company has not set. */
export function previewMissingText(missing: readonly string[]): string {
  return `Not set, so the notice cannot be prepared yet: ${missing.map((m) => MISSING_NAMES[m] ?? m).join(", ")}.`;
}

const SOURCES = [
  ["county_record", "County record"],
  ["deed", "Deed"],
  ["owner_statement", "Owner's statement"],
] as const;

export function PrepareForm({ page, onDone }: Props) {
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone, () => {
    renew();
    onDone();
  });
  const versions = page.eligibleVersions;
  const [versionId, setVersionId] = useState(versions.at(-1)?.id ?? "");
  const [chosen, setChosen] = useState<Record<string, SignerRelationship | null>>(() =>
    Object.fromEntries(page.contacts.map((c, i) => [c.projectContactId, i === 0 ? (c.role === "owner" ? "owner" : "co_owner") : null])),
  );
  const [preview, setPreview] = useState<{ contract: LineView[]; notice: LineView[]; warnings: string[]; missing: string[] } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const missing = page.company.notSet.filter((f) => f === "legalName" || f === "legalAddress");
  const phoneMissing = page.company.notSet.includes("companyPhone");
  const blocked = [
    ...(versions.length === 0 ? ["No approved, issued or accepted quote version: approve a version on the Quote page first."] : []),
    ...(missing.length > 0 ? ["Set the company's legal name and address first (S49): the notice of cancellation must give them."] : []),
    ...(phoneMissing ? ["Company phone: not set. Set it in Settings, Company (S49): the notice of cancellation must give it."] : []),
    ...(page.company.timeZoneMatches ? [] : [`The company's time zone (${page.company.timeZone}) is not the rules pack's (CLK-1).`]),
    ...(page.contacts.length === 0 ? ["No owner or signer contact on this project."] : []),
  ];

  const body = (f: HTMLFormElement) => {
    const value = (name: string) => (f.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null)?.value.trim() ?? "";
    const signers = page.contacts
      .filter((c) => chosen[c.projectContactId])
      .map((c) => ({ projectContactId: c.projectContactId, relationship: chosen[c.projectContactId]! }));
    if (signers.length === 0) throw new Error("Choose at least one signer.");
    const source = value("owner-source");
    const on = value("owner-on");
    if (source !== "" && on === "") throw new Error("Enter the day of the ownership check, or choose Not recorded.");
    return { signers, paperOfRecord: value("paper"), ownerCheck: source === "" ? null : { source, on } };
  };

  const doPreview = async (f: HTMLFormElement | null) => {
    setPreviewError(null);
    if (!f) return;
    try {
      const r = await api<{ contract: { lines: LineView[] }; notice: { lines: LineView[] }; warnings: string[]; missing?: string[] }>("POST", `/api/quote-versions/${versionId}/agreements/preview`, body(f));
      setPreview({ contract: r.contract.lines, notice: r.notice.lines, warnings: r.warnings, missing: r.missing ?? [] });
    } catch (e) {
      setPreviewError(e instanceof ApiError || e instanceof Error ? e.message : "The preview could not be made.");
    }
  };

  const submit = run((f) => api("POST", `/api/quote-versions/${versionId}/agreements`, { idempotencyKey: key, ...body(f) }), renew);

  return (
    <form
      className="form"
      aria-label="Prepare the agreement"
      data-testid="prepare-agreement"
      onSubmit={(e) => {
        if (blocked.length > 0) e.preventDefault();
        else void submit(e);
      }}
    >
      {blocked.length > 0 ? (
        <ul className="plain-list" id="prepare-why" data-testid="prepare-blocked">
          {blocked.map((b) => (
            <li className="why" key={b}>
              {b}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="field">
        <label htmlFor="agreement-version">Quote version</label>
        <select className="input" id="agreement-version" value={versionId} onChange={(e) => setVersionId(e.target.value)} disabled={versions.length === 0}>
          {versions.map((v) => (
            <option key={v.id} value={v.id}>
              Version {v.number}, {v.state}, PDF {v.documentSha256 ? shortHash(v.documentSha256) : "none"}, valid until {validText(v.validUntil)}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="signer-set">
        <legend className="label">Who signs</legend>
        {page.contacts.map((c) => {
          const id = `signer-${c.projectContactId}`;
          const rel = chosen[c.projectContactId] ?? null;
          return (
            <div className="signer-row" key={c.projectContactId}>
              <label className="check" htmlFor={id}>
                <input
                  id={id}
                  type="checkbox"
                  checked={rel !== null}
                  onChange={(e) => setChosen({ ...chosen, [c.projectContactId]: e.target.checked ? (c.role === "owner" ? "owner" : "co_owner") : null })}
                />
                <span>
                  {c.name} <small className="muted">({c.role === "owner" ? "owner on the project" : "signer on the project"})</small>
                </span>
              </label>
              <label className="visually-hidden" htmlFor={`${id}-rel`}>
                {c.name}: signs as
              </label>
              <select
                className="input"
                id={`${id}-rel`}
                value={rel ?? "owner"}
                disabled={rel === null}
                onChange={(e) => setChosen({ ...chosen, [c.projectContactId]: e.target.value as SignerRelationship })}
              >
                {SIGNER_RELATIONSHIPS.map((r) => (
                  <option key={r} value={r}>
                    {RELATIONSHIP_TEXT[r]}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </fieldset>
      {Object.values(chosen).some((r) => r === "tenant" || r === "other_non_owner") ? (
        <p className="notice warn" data-testid="prepare-c12">
          {WARNING_TEXT.non_owner_signer}
        </p>
      ) : null}
      <div className="row2">
        <div className="field">
          <label htmlFor="agreement-paper">Paper of record</label>
          <select className="input" id="agreement-paper" name="paper" defaultValue="rooftec_pdf">
            <option value="rooftec_pdf">The Rooftec contract PDF</option>
            <option value="other_paper">Other paper</option>
          </select>
          <span className="hint">Which paper the customer signs (D20/R1).</span>
        </div>
        <div className="field">
          <label htmlFor="owner-source">Ownership check (C12)</label>
          <select className="input" id="owner-source" name="owner-source" defaultValue="">
            <option value="">Not recorded</option>
            {SOURCES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="owner-on">Day of the ownership check</label>
        <input className="input" id="owner-on" name="owner-on" type="date" max={page.today} />
      </div>
      <FormError error={error} />
      {previewError ? (
        <p className="error" role="alert">
          {previewError}
        </p>
      ) : null}
      <div className="actions-left">
        <button className="btn" type="button" disabled={busy || versions.length === 0} onClick={(e) => void doPreview(e.currentTarget.form)} data-testid="preview-agreement">
          Preview what prints
        </button>
        <button className="btn primary" type="submit" disabled={busy} aria-disabled={blocked.length > 0 ? "true" : undefined} aria-describedby={blocked.length > 0 ? "prepare-why" : undefined}>
          Prepare and approve
        </button>
      </div>
      <p className="hint">Preparing approves the agreement as Owner/Admin: the contract and the two-copy notice are stored once and never change.</p>
      {preview ? (
        <div className="stack tight" data-testid="agreement-preview">
          {preview.missing.length > 0 ? (
            <p className="notice warn" data-testid="preview-missing">
              {previewMissingText(preview.missing)}
            </p>
          ) : null}
          <h3 className="sub-head">Contract</h3>
          <AgreementLines lines={preview.contract} label="Contract preview" testId="contract-preview" />
          <h3 className="sub-head">Notice of cancellation</h3>
          <AgreementLines lines={preview.notice} label="Notice preview" testId="notice-preview" />
        </div>
      ) : null}
    </form>
  );
}
