import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";

import { ExportRecords } from "../components/ExportRecords";
import { Icon, type IconName } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { Shell } from "../components/Shell";
import { StatePanel } from "../components/StatePanel";
import { api } from "../lib/api";

export function meta() {
  return [{ title: "Settings · Rooftec" }];
}

interface Company {
  name: string;
  time_zone: string | null;
  legal_name: string | null;
  legal_address: string | null;
  city_license_no: string | null;
  excise_license_no: string | null;
}
interface Notice {
  level: "ok" | "warn" | "alert";
  message: string;
}

/**
 * The Settings hub (template 20), from reads that exist: the company record, the backup notice (Owner/Admin) and links.
 * Nothing here is editable: the identity block is set on a project's Agreement page. The export is the one shared
 * flow (ExportRecords), also under Account in the sidebar. The templates' Role permissions table, workspace readiness and "Add record" are not built.
 */
export default function SettingsPage() {
  return (
    <Shell where="Settings">
      {(me) => (
        <main className="canvas">
          <PageHead crumbs={[{ label: "Settings" }]} title="Company & workspace" sub="Company, pricebook, backups and the crew view." />
          <Hub owner={me.role === "owner_admin"} />
        </main>
      )}
    </Shell>
  );
}

function Tile({ to, icon, title, text, planned }: { to: string; icon: IconName; title: string; text: string; planned?: boolean }) {
  return (
    <Link className={`nav-tile${planned ? " planned" : ""}`} to={to}>
      <span className="icon-tile sm"><Icon name={icon} size={20} /></span>
      <span className="nav-tile-text">
        <b>
          {title}
          {planned ? <span className="pill"> Planned</span> : null}
        </b>
        <small>{text}</small>
      </span>
    </Link>
  );
}

const Value = ({ children }: { children: ReactNode }) => <dd>{children}</dd>;
const text = (v: string | null | undefined) => (v && v.trim() ? v : <span className="unknown">Not completed</span>);

function Hub({ owner }: { owner: boolean }) {
  const [company, setCompany] = useState<Company | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [backup, setBackup] = useState<Notice | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    api<Company>("GET", "/api/company")
      .then((c) => alive && setCompany(c))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [tries]);
  useEffect(() => {
    if (!owner) return;
    let alive = true;
    api<{ notice: Notice }>("GET", "/api/system/backups")
      .then((b) => alive && setBackup(b.notice))
      .catch(() => alive && setBackup(null));
    return () => {
      alive = false;
    };
  }, [owner]);

  return (
    <>
      <div className="nav-tiles" aria-label="Settings areas">
        <Tile to="/pricebook" icon="list" title="Pricebook" text="Manual prices and the recipe" />
        {owner ? <Tile to="/crew" icon="user" title="Crew view" text="Open the page the crew sees" /> : null}
        <Tile to="/planned/team" icon="user" title="Team and permissions" text="Roles and who sees internal costs" planned />
      </div>
      <div className="st-grid">
        <section className="panel" aria-labelledby="st-company">
          <header>
            <h2 id="st-company">Company</h2>
          </header>
          {failed ? (
            <StatePanel kind="unavailable" icon="gear" title="Company unavailable" message="The company record could not be loaded." actions={<button className="btn" type="button" onClick={() => setTries((n) => n + 1)}>Retry</button>} headingLevel={3} />
          ) : !company ? (
            <StatePanel kind="loading" headingLevel={3} />
          ) : (
            <>
              <dl className="st-facts">
                <div><dt>Display name</dt><Value>{company.name}</Value></div>
                <div><dt>Legal business name</dt><Value>{text(company.legal_name)}</Value></div>
                <div><dt>Legal address</dt><Value>{text(company.legal_address)}</Value></div>
                <div><dt>City license number</dt><Value>{text(company.city_license_no)}</Value></div>
                <div><dt>Excise license number</dt><Value>{text(company.excise_license_no)}</Value></div>
                <div><dt>Time zone</dt><Value>{text(company.time_zone)}</Value></div>
              </dl>
              <div className="notice info">
                <Icon name="info" />
                <p>The legal name, address and license numbers are set on a project&apos;s Agreement page, in its identity form. They print on documents made afterwards.</p>
              </div>
            </>
          )}
        </section>
        {owner ? (
          <section className="panel" aria-labelledby="st-backup" data-testid="settings-backup">
            <header>
              <h2 id="st-backup">Backup and export</h2>
            </header>
            {backup === undefined ? (
              <p className="hint" role="status">Loading your records...</p>
            ) : backup ? (
              <div className={`backup-note ${backup.level}`} role="status" data-testid="settings-backup-note">
                <Icon name={backup.level === "ok" ? "check" : "warning"} size={20} />
                <p>{backup.message}</p>
              </div>
            ) : (
              <div className="notice caution" role="status">
                <Icon name="warning" />
                <p>The backup state could not be read.</p>
              </div>
            )}
            <p className="st-line">
              <Icon name="info" size={20} />
              <span>Every record, and every photo synced by the moment you ask; a large export comes in parts. The same export is under Account in the sidebar.</span>
            </p>
            <div className="st-export">
              <ExportRecords variant="page" />
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}
