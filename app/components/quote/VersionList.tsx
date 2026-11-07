import { Link } from "react-router";

import { Known } from "../measurements/bits";
import { money, when } from "../measurements/view";
import { CLOSED_TEXT, modeText, personText, shortHash, STATE_TEXT, type VersionHeader, validFor } from "./view";

/**
 * The versions of option 1 in number order (CG3; the screen shows one option, N18-4). Each carries its state as a
 * pill with an icon and a word, never colour alone; superseded and expired are derived on read and shown beside
 * it. A total that is unknown reads "unknown" with its reason, never $0.00. Below 640 px a phone list replaces
 * the table.
 */

const ICONS = {
  draft: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  returned: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  approved: "m5 12 5 5L20 7",
  issued: "M4 12 20 4l-4 16-4-6zM12 14l8-10",
  accepted: "m5 12 5 5L20 7M3 21h18",
  declined: "M5 5l14 14M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  voided: "M6 6l12 12M18 6 6 18",
  superseded: "M5 12h14M13 6l6 6-6 6",
  expired: "M12 3 2 20h20zM12 10v4M12 17.5v.01",
} as const;

function Glyph({ d }: { d: string }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/**
 * The version's state, with superseded and expired (both derived, never written) as their own pills. A superseded
 * draft is never approved, so it reads Superseded alone, not "Awaiting approval" (review F9).
 */
export function StatePills({ v }: { v: VersionHeader }) {
  const waitingForever = v.state === "draft" && v.superseded;
  return (
    <span className="state-pills">
      {waitingForever ? null : (
        <span className={`pill state-pill ${v.state}`} data-state={v.state}>
          <Glyph d={ICONS[v.state]} />
          {STATE_TEXT[v.state]}
        </span>
      )}
      {v.superseded && v.state !== "voided" && v.state !== "returned" && v.state !== "declined" ? (
        <span className="pill state-pill superseded" data-state="superseded">
          <Glyph d={ICONS.superseded} />
          Superseded
        </span>
      ) : null}
      {v.expired.known && v.expired.value && (v.state === "approved" || v.state === "issued") ? (
        <span className="pill state-pill expired" data-state="expired">
          <Glyph d={ICONS.expired} />
          Expired
        </span>
      ) : null}
    </span>
  );
}

/** The record line under a version: who prepared it, and who approved, closed or accepted it. */
function people(v: VersionHeader): string[] {
  const out: string[] = [];
  if (v.prepared) out.push(`Prepared: ${personText(v.prepared, when)}`);
  if (v.approved) out.push(`Approved: ${personText(v.approved, when)}`);
  if (v.issued) out.push(`Issued: ${personText(v.issued, when)}`);
  if (v.closed) out.push(`${CLOSED_TEXT[v.state] ?? "Closed"}: ${personText(v.closed, when)}`);
  if (v.accepted) out.push(`Accepted: ${personText(v.accepted, when)}`);
  return out;
}

function HashText({ v }: { v: VersionHeader }) {
  return v.documentSha256 ? (
    <span className="hash" title="SHA-256 of the customer PDF">
      PDF {shortHash(v.documentSha256)}
    </span>
  ) : (
    <span className="hash muted" title="SHA-256 of the frozen inputs">
      inputs {shortHash(v.snapshotSha256)}
    </span>
  );
}

export function VersionList({ versions, selectedId, hrefFor }: { versions: VersionHeader[]; selectedId: string | null; hrefFor: (id: string) => string }) {
  if (versions.length === 0) {
    return (
      <div className="empty">
        <b>No version yet</b>
        <span>Prepare one below: it freezes today's measurements, prices and choices, and never changes again.</span>
      </div>
    );
  }
  return (
    <>
      <div className="table-wrap">
        <table data-testid="versions-table" className="version-list">
          <thead>
            <tr>
              <th>Version</th>
              <th>State</th>
              <th>Pricing</th>
              <th className="n">Total</th>
              <th>Price valid until</th>
              <th>Record</th>
              <th>Hash</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id} data-version={v.number} aria-current={v.id === selectedId ? "true" : undefined}>
                <td>
                  <Link className="inline-link sec" to={hrefFor(v.id)} aria-label={`Open version ${v.number}`}>
                    Version {v.number}
                  </Link>
                </td>
                <td>
                  <StatePills v={v} />
                  {v.stateReason ? <span className="sub">{v.stateReason}</span> : null}
                </td>
                <td>{modeText(v.pricing)}</td>
                <td className="n" data-testid="version-total">
                  <Known m={v.total} show={money} />
                </td>
                <td className="nowrap">{validFor(v)}</td>
                <td>
                  {people(v).map((line) => (
                    <span className="sub" key={line}>
                      {line}
                    </span>
                  ))}
                </td>
                <td>
                  <HashText v={v} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="phone-list" data-testid="versions-phone">
        {versions.map((v) => (
          <div className={`item${v.id === selectedId ? " current" : ""}`} key={v.id} data-version={v.number}>
            <div className="l1">
              <Link className="inline-link sec" to={hrefFor(v.id)} aria-label={`Open version ${v.number}`}>
                Version {v.number}
              </Link>
              <StatePills v={v} />
            </div>
            <div className="l1 money">
              <span>Total</span>
              <span>
                <Known m={v.total} show={money} />
              </span>
            </div>
            {v.stateReason ? <div className="l2">{v.stateReason}</div> : null}
            <div className="l2">{modeText(v.pricing)}</div>
            <div className="l2">Price valid until: {validFor(v)}</div>
            {people(v).map((line) => (
              <div className="l2" key={line}>
                {line}
              </div>
            ))}
            <div className="l2">
              <HashText v={v} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
