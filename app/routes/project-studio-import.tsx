import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { AcknowledgeWarnings } from "../kit/AcknowledgeWarnings";
import { acknowledgeRequired, type WarningView, withAcknowledged } from "../lib/acknowledge";
import { ApiError, api } from "../lib/api";
import { placeHint, type PlaceStructure } from "../lib/studio-place";

export function meta() {
  return [{ title: "Roof Layer Studio import · Rooftec" }];
}

/**
 * Roof Layer Studio import, draft 1 (docs/briefs/studio-intake-draft1.md), an office page at /projects/:id/studio-import (docs/briefs/owner-reach-studio-import.md):
 * the office frame around it reads the viewer, the page keeps its own kit body. A studio file is previewed, saved, and its lines
 * stay DRAFT (never priced) until a person confirms them one by one or all at once. Unknown is shown as "unknown", never 0.
 * The root carries data-sh-words, so every fixed text reads in the person's language through the word files (app/shell/words.ts).
 */
export default function StudioImportPage() {
  const { id = "" } = useParams();
  return <StudioImport id={id} />;
}

const TABLE: React.CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13 };

const MEDIA_TYPE = "application/vnd.rooftec-studio+json";

interface PreviewLine {
  kind: string;
  value: number | null;
  unit: "sq_ft" | "in" | "pct" | "in12";
  label: "draft" | "illustrative";
  studioZero: boolean;
  note: string | null;
  uncertainty: number | null;
  confirmable: boolean;
}
interface EstimateTotal {
  store: string;
  amountCents: number | null;
  status: string | null;
}
interface Preview {
  format: string;
  version: number;
  name: string;
  savedAt: string | null;
  houseSource: string;
  tier: string;
  lines: PreviewLine[];
  notes: string[];
  estimate?: { savedOn: string | null; totals?: EstimateTotal[] };
}
interface Current {
  scope: "section" | "structure";
  id: string;
  name: string;
  measurement: { value: string | null; display?: string | null };
}
interface SetLine extends PreviewLine {
  id: string;
  confirmation: { by: string | null; at: string | null; measurementId: string; asZero: boolean } | null;
  current: Current[];
}
interface StudioSet {
  id: string;
  fileName: string;
  source: string;
  importedByName: string | null;
  importedAt: string;
  modelFile: { id: string; attachedAt: string; ended: boolean } | null;
  name: string;
  savedAt: string | null;
  houseSource: string;
  tier: string;
  notes: string[];
  lines: SetLine[];
  estimate?: { savedOn: string | null; totals: EstimateTotal[] };
}
type Structure = PlaceStructure;

const KIND_WORDS: Record<string, string> = {
  roof_area: "Roof area",
  eave: "Eaves",
  rake: "Rakes",
  ridge: "Ridges",
  hip: "Hips",
  valley: "Valleys",
  step_flashing: "Step flashing",
  headwall: "Headwall",
  drip_edge: "Drip edge",
  waste_pct: "Waste %",
  pitch: "Pitch",
};
const kindWord = (k: string) => KIND_WORDS[k] ?? k.replaceAll("_", " ");

const trim = (n: number) => String(Math.round(n * 100) / 100);

/** A number with its unit; inches as feet and inches. Null is "unknown", never 0. */
function valueText(value: number | null, unit: PreviewLine["unit"]): string {
  if (value === null || !Number.isFinite(value)) return "unknown";
  if (unit === "sq_ft") return `${trim(value)} sq ft`;
  if (unit === "pct") return `${trim(value)}%`;
  if (unit === "in12") return `${trim(value)}/12`;
  let ft = Math.floor(value / 12);
  let rest = Math.round((value - ft * 12) * 10) / 10;
  if (rest >= 12) {
    ft += 1;
    rest = 0;
  }
  return `${ft} ft ${trim(rest)} in`;
}

const uncertaintyText = (n: number | null, unit: PreviewLine["unit"]) => (n === null ? "" : `± ${valueText(n, unit)}`);
const dollars = (cents: number | null) => (cents === null ? "unknown" : `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const when = (iso: string | null) => (iso ? iso.slice(0, 10) : "unknown");

const SKIP_WORDS: Record<string, string> = {
  already_confirmed: "already confirmed",
  illustrative: "a sample house's value",
  reference_only: "reference only",
  unknown: "unknown",
  needs_section: "needs a section",
};

/** One call that carries the studio media type; the server's refusal message comes back as an Error. */
async function postFile(path: string, text: string): Promise<{ status: number; data: any }> {
  const res = await fetch(path, { method: "POST", credentials: "same-origin", headers: { accept: "application/json", "content-type": MEDIA_TYPE }, body: text });
  const raw = await res.text();
  let data: any = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = { message: raw };
  }
  if (!res.ok) {
    const list: string[] = Array.isArray(data?.errors) ? data.errors : [];
    throw new Error(list.length > 0 ? list.join(" ") : (data?.message ?? `Request failed (${res.status}).`));
  }
  return { status: res.status, data };
}

function LinesPreview({ p }: { p: Preview }) {
  return (
    <div data-testid="studio-preview">
      <dl className="kit-p">
        <dt>Format</dt>
        <dd>{p.format} v{p.version}</dd>
        <dt>Name</dt>
        <dd>{p.name}</dd>
        <dt>Saved</dt>
        <dd>{when(p.savedAt)}</dd>
        <dt>House source</dt>
        <dd>{p.houseSource}, {p.tier}</dd>
      </dl>
      {p.notes.length > 0 ? (
        <ul>
          {p.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : null}
      <div className="studio-lines" style={{ overflowX: "auto" }}>
        <table style={TABLE}>
          <caption>Lines in this file</caption>
          <thead>
            <tr>
              <th>Line</th>
              <th>Value</th>
              <th>Label</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {p.lines.map((l, i) => (
              <tr key={i}>
                <td>{kindWord(l.kind)}</td>
                <td>
                  {l.value === null ? <span className="unknown">unknown</span> : valueText(l.value, l.unit)} {uncertaintyText(l.uncertainty, l.unit)}
                </td>
                <td>{l.label === "draft" ? "Draft" : "Illustrative"}</td>
                <td>{l.note ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <EstimateBox estimate={p.estimate} />
    </div>
  );
}

function EstimateBox({ estimate }: { estimate: { totals?: EstimateTotal[] } | undefined }) {
  // No box when the file holds no studio total (a measured-model detail file has none).
  if (!estimate || (estimate.totals ?? []).length === 0) return null;
  return (
    <aside className="kit-p" data-testid="studio-estimate" aria-label="Studio estimate">
      <strong>Studio estimate (internal reference only; Rooftec prices from its own pricebook)</strong>
      {(estimate.totals ?? []).length === 0 ? (
        <p>
          <span className="unknown">unknown</span>
        </p>
      ) : (
        <ul>
          {(estimate.totals ?? []).map((t, i) => (
            <li key={i}>
              {t.store}: {t.amountCents === null ? <span className="unknown">unknown</span> : dollars(t.amountCents)}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

function SetCard({ set, structures: read, projectId, onChanged }: { set: StudioSet; structures: Structure[] | null; projectId: string; onChanged: () => void }) {
  const structures = read ?? [];
  const [structureId, setStructureId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [replace, setReplace] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server's warnings for the press (already measured, replace without a reason, a second section's area), and the request to send again with the Acknowledge.
  const [warnings, setWarnings] = useState<WarningView[]>([]);
  const [pending, setPending] = useState<{ body: Record<string, unknown>; needsSection: boolean; ack: string[] } | null>(null);
  const [needsReplace, setNeedsReplace] = useState(false);
  const [skipped, setSkipped] = useState<{ lineId: string; kind: string; reason: string }[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const sections = structures.find((s) => s.id === structureId)?.sections ?? [];

  const confirm = async (body: Record<string, unknown>, needsSection: boolean, ack: string[] = []) => {
    setError(null);
    setWarnings([]);
    setPending(null);
    setDone(null);
    if (!structureId) return setError(read !== null && read.length === 0 ? "Add a structure on the Measure tab first." : "Choose the structure these lines belong to first.");
    if (needsSection && !sectionId) return setError("Choose the section the roof area belongs to first.");
    setBusy(true);
    try {
      const sent = {
        ...body,
        structureId,
        ...(sectionId ? { sectionId } : {}),
        // A replacement with no reason is a warning from the server, not a stop here.
        ...(replace ? { replace: true, ...(reason.trim() ? { reason: reason.trim() } : {}) } : {}),
      };
      const out = await api<{ confirmed: number; skipped: { lineId: string; kind: string; reason: string }[] }>(
        "POST",
        `/api/projects/${projectId}/studio-imports/${set.id}/confirm`,
        ack.length ? withAcknowledged(sent, ack) : sent,
      );
      setSkipped(out.skipped);
      setNeedsReplace(false);
      setDone(`${out.confirmed} ${out.confirmed === 1 ? "line" : "lines"} confirmed.`);
      onChanged();
    } catch (e) {
      const asked = acknowledgeRequired(e);
      if (asked) {
        // Not a refusal: the screen shows what is not as expected, and Acknowledge sends the same press again.
        setWarnings(asked);
        setPending({ body, needsSection, ack });
      } else {
        if (e instanceof ApiError && e.code === "already_measured") setNeedsReplace(true);
        setError(e instanceof Error ? e.message : "Could not confirm.");
      }
    } finally {
      setBusy(false);
    }
  };

  const idp = `set-${set.id}`;
  const open = set.lines.some((l) => !l.confirmation && l.confirmable);
  const hint = open ? placeHint(read, structureId, set.lines.some((l) => !l.confirmation && l.confirmable && l.kind === "roof_area")) : null;
  return (
    <section className="sv-card sv-sf kit-panel" aria-labelledby={`${idp}-h`} data-testid="studio-set">
      <header>
        <div>
          <h2 id={`${idp}-h`}>{set.source}</h2>
          <p>{`${set.fileName} · imported by ${set.importedByName ?? "unknown"} on ${when(set.importedAt)}`}</p>
          <p data-testid="studio-model-file">
            {set.modelFile ? `Model file on the job when imported: attached ${when(set.modelFile.attachedAt)}` : "No model file was on the job when this was imported."}
          </p>
        </div>
      </header>
      {set.notes.length > 0 ? (
        <ul>
          {set.notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : null}
      <EstimateBox estimate={set.estimate} />
      <div className="kit-form">
        <div className="kit-form">
          <div className="kit-form">
            <label htmlFor={`${idp}-structure`}>Structure</label>
            <select
              className="sv-fld sv-f"
              id={`${idp}-structure`}
              value={structureId}
              onChange={(e) => {
                setStructureId(e.target.value);
                setSectionId("");
              }}
            >
              <option value="">Choose a structure</option>
              {structures.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="kit-form">
            <label htmlFor={`${idp}-section`}>Section (for the roof area)</label>
            <select className="sv-fld sv-f" id={`${idp}-section`} value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={!structureId}>
              <option value="">Choose a section</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        {hint ? (
          <p className="kit-p" role="note" data-testid="studio-place-hint">
            {hint} <Link to={`/projects/${projectId}/measure`}>Open the Measure tab</Link>
          </p>
        ) : null}
      </div>
      <div className="studio-lines" style={{ overflowX: "auto" }}>
        <table style={TABLE}>
          <caption>Lines in this import</caption>
          <thead>
            <tr>
              <th>Line</th>
              <th>Studio value</th>
              <th>Rooftec value now</th>
              <th>Status</th>
              <th>Confirm</th>
            </tr>
          </thead>
          <tbody>
            {set.lines.map((l) => (
              <tr key={l.id} data-kind={l.kind}>
                <td id={`${idp}-${l.id}-kind`}>{kindWord(l.kind)}</td>
                <td>
                  {l.value === null ? <span className="unknown">unknown</span> : valueText(l.value, l.unit)} {uncertaintyText(l.uncertainty, l.unit)}
                  {l.note ? <span className="why"> {l.note}</span> : null}
                </td>
                <td>
                  {l.current.length === 0 ? (
                    <span className="unknown">unknown</span>
                  ) : (
                    l.current.map((c) => (
                      <div key={c.id}>
                        {c.name}: {c.measurement.display ?? (c.measurement.value ?? "unknown")}
                      </div>
                    ))
                  )}
                </td>
                <td>
                  {l.confirmation ? (
                    l.confirmation.asZero
                    ? `Confirmed as 0 by ${l.confirmation.by ?? "unknown"} on ${when(l.confirmation.at)}`
                    : `Confirmed by ${l.confirmation.by ?? "unknown"} on ${when(l.confirmation.at)}`
                  ) : l.label === "illustrative" ? (
                    "Illustrative: a sample house's value, never confirmed"
                  ) : (
                    "Draft, not used for pricing until confirmed"
                  )}
                </td>
                <td>
                  {l.confirmation ? null : (
                    <>
                      {l.confirmable ? (
                        <button className="sv-btn sv-f" type="button" disabled={busy} id={`${idp}-${l.id}-c`} onClick={() => confirm({ lineIds: [l.id] }, l.kind === "roof_area")} aria-labelledby={`${idp}-${l.id}-c ${idp}-${l.id}-kind`}>
                          Confirm
                        </button>
                      ) : null}
                      {l.studioZero && l.label === "draft" ? (
                        <button className="sv-btn sv-f" type="button" disabled={busy} id={`${idp}-${l.id}-z`} onClick={() => confirm({ asZero: [l.id] }, l.kind === "roof_area")} aria-labelledby={`${idp}-${l.id}-z ${idp}-${l.id}-kind`}>
                          Confirm as 0
                        </button>
                      ) : null}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {needsReplace || replace ? (
        <div className="kit-form">
          <div className="kit-form">
            <label>
              <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace current value
            </label>
          </div>
          {replace ? (
            <div className="kit-form">
              <label htmlFor={`${idp}-reason`}>Reason for replacing</label>
              <input className="sv-fld sv-f" id={`${idp}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
            </div>
          ) : null}
          <p>Then press Confirm again.</p>
        </div>
      ) : null}
      {warnings.length && pending ? (
        <AcknowledgeWarnings warnings={warnings} busy={busy} onAcknowledge={(fp) => void confirm(pending.body, pending.needsSection, [...pending.ack, fp])} />
      ) : null}
      {error ? (
        <p className="sv-err" role="alert">
          {error}
        </p>
      ) : null}
      {done ? <p className="kit-p" role="status">{done}</p> : null}
      {skipped.length > 0 ? (
        <div data-testid="studio-skipped">
          <p>Skipped:</p>
          <ul>
            {skipped.map((s) => (
              <li key={s.lineId}>
                {kindWord(s.kind)}: {SKIP_WORDS[s.reason] ?? s.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <button className="sv-btn sv-pri sv-f" type="button" disabled={busy || !open} onClick={() => confirm({ all: true }, false)}>
          Confirm all
        </button>
      </div>
    </section>
  );
}

function StudioImport({ id }: { id: string }) {
  const [sets, setSets] = useState<StudioSet[] | null>(null);
  const [structures, setStructures] = useState<Structure[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  // The last preview of this text was refused (the file is not readable, or this role cannot import): Save import stays off until the text changes.
  const [previewFailed, setPreviewFailed] = useState(false);

  const load = useCallback(() => {
    api<{ sets: StudioSet[] }>("GET", `/api/projects/${id}/studio-imports`)
      .then((r) => {
        setSets(r.sets);
        setLoadError(null);
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : "Could not load."));
    api<{ structures: Structure[] }>("GET", `/api/projects/${id}/measurements`)
      .then((m) => {
        setStructures(m.structures);
      })
      .catch(() => setStructures(null));
  }, [id]);
  useEffect(load, [load]);

  const send = async (path: string, then: (r: { status: number; data: any }) => void, previewFirst = false) => {
    setError(null);
    setSaved(null);
    if (!text.trim()) return setError("Choose a file or paste its text first.");
    setBusy(true);
    try {
      // No preview was run: it runs now, before the file is saved, and the page says so (the server keeps no record of a preview).
      if (previewFirst) {
        const first = await postFile(`/api/projects/${id}/studio-imports/preview`, text);
        setPreview(first.data as Preview);
      }
      then(await postFile(path, text));
      if (previewFirst) setSaved((x) => `${x ? x + " " : ""}No preview had been run, so it was run for you before saving.`);
    } catch (e) {
      setPreview(null);
      setPreviewFailed(true);
      setError(e instanceof Error ? e.message : "Could not read the file.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kit-fr" data-sh-words="">
      <h1 id="pg-h1" tabIndex={-1}>Roof Layer Studio import</h1>
      <p className="kit-p"><Link to={`/projects/${id}/measure`}>Back to the Measure tab</Link></p>
      <p className="kit-p">Studio numbers stay draft until a person confirms them. Draft lines never price a quote.</p>
      {!sets ? (loadError ? <p className="sv-err" role="alert">{loadError}</p> : <p className="kit-p" role="status">Loading the imports…</p>) : (
      <>
        <section className="sv-card sv-sf kit-panel" aria-labelledby="studio-load-h">
          <header>
            <div>
              <h2 id="studio-load-h">Load a studio file</h2>
              <p className="kit-p">Owner or Admin only. Choose a .json file, or paste its text.</p>
            </div>
          </header>
          <div className="kit-form">
            <div className="kit-form">
              <label htmlFor="studio-file">Studio file (.json)</label>
              <input
                className="sv-fld sv-f"
                id="studio-file"
                type="file"
                accept=".json,application/json"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setText(await f.text());
                  setPreview(null);
                  setPreviewFailed(false);
                }}
              />
            </div>
            <div className="kit-form">
              <label htmlFor="studio-text">Or paste the file's text</label>
              <textarea
                className="sv-fld sv-f"
                id="studio-text"
                rows={6}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setPreview(null);
                  setPreviewFailed(false);
                }}
              />
            </div>
            {error ? (
              <p className="sv-err" role="alert">
                {error}
              </p>
            ) : null}
            {saved ? <p className="kit-p" role="status">{saved}</p> : null}
            <div>
              <button className="sv-btn sv-f" type="button" disabled={busy} onClick={() => { setPreviewFailed(false); void send(`/api/projects/${id}/studio-imports/preview`, (r) => setPreview(r.data as Preview)); }}>
                Preview
              </button>{" "}
              <button
                className="sv-btn sv-pri sv-f"
                type="button"
                disabled={busy || previewFailed}
                onClick={() =>
                  send(`/api/projects/${id}/studio-imports`, (r) => {
                    setSaved(r.status === 201 ? "Import saved. Its lines are draft until confirmed." : "This file was already saved. Showing the existing import.");
                    setPreview(null);
                    setText("");
                    load();
                  }, !preview)
                }
              >
                Save import
              </button>
            </div>
          </div>
          {preview ? <LinesPreview p={preview} /> : null}
        </section>

        <h2 className="section-title">Imports on this Project</h2>
        {loadError ? (
          <p className="sv-err" role="alert">
            {loadError}
          </p>
        ) : null}
        {sets.length === 0 ? <p className="kit-p">No studio files have been imported yet.</p> : null}
        {sets.map((s) => (
          <SetCard key={s.id} set={s} structures={structures} projectId={id} onChanged={load} />
        ))}
      </>
      )}
    </div>
  );
}
