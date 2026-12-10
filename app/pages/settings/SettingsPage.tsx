import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams } from "react-router";

import { api, ApiError } from "../../lib/api";
import { useViewer } from "../../lib/viewer";
import { historyLines, NO_SETTINGS_UI, settingsValues, type HistoryRow, type SettingsActions, type SettingsLine, type SettingsPageData, type SettingsUi } from "./values";
import { useOnline } from "../../shell/hooks";
import { useOffice } from "../../shell/office-context";
import { PageAfter, Page } from "../../ui/generated/_pages/Settings";
import { Sheets } from "../../ui/generated/_shell/Sheets";

// Settings, part 1 (A49): the first live office page. It sits inside the office layout (routes/_office.tsx), reads the
// frame bag and the one popup manager through useOffice(), reads and writes through the same /api calls the shell uses
// (so authorize(), cookies and View as all apply), and fetches its own data again after each write. The values the design's
// board reads come from app/pages/settings/values.ts. The sample build draws the same board through the same values builder, on a fixture client (app/sample/settings-client.ts).

/** The company identity sheet (the design's P-60): the seven fields it draws, as typed, and the two booking contact fields (A22) the page adds for the Owner and Admin. */
const CO_KEYS = ["dname", "legal", "laddr", "phone", "email", "lic1", "lic2", "bkemail", "bkphone"] as const;
type CoKey = (typeof CO_KEYS)[number];
interface CoSheet {
  f: Record<CoKey, string>;
  err: string;
  msg: string;
  busy: boolean;
}

const EMPTY: SettingsPageData = { company: null, legal: null, settings: null, rates: null, backups: null, laborWarranty: null };

/** The sheet the page keeps while a setting is being set (PG-SET) or its detail is open (PG-119). */
interface Sheet {
  id: string;
  value: string;
  err: string;
  msg: string;
  busy: boolean;
}

async function read<T>(path: string): Promise<T | null> {
  try {
    return await api<T>("GET", path);
  } catch {
    return null;
  }
}

/** The booking contact: the engine says 409 booking_contact_missing when none is stored, which is a read that found nothing, not a failure. */
async function readBooking(): Promise<SettingsPageData["booking"]> {
  try {
    const b = await api<{ email: string | null; phone: string | null }>("GET", "/api/tools/booking-contact");
    return { email: b.email, phone: b.phone };
  } catch (e) {
    return e instanceof ApiError && e.status === 409 ? { email: null, phone: null } : undefined;
  }
}

async function loadPage(owner: boolean, touched: Set<string>): Promise<SettingsPageData> {
  const [company, legal, settings, rates, backups, laborWarranty, booking] = await Promise.all([
    read<Record<string, unknown>>("/api/company"),
    read<{ values: any; contacts: any }>("/api/company/legal"),
    read<{ settings: SettingsLine[] }>("/api/settings"),
    read<{ custom: string[] }>("/api/company/rates"),
    owner ? read<NonNullable<SettingsPageData["backups"]>>("/api/system/backups") : Promise.resolve(null),
    owner ? read<NonNullable<SettingsPageData["laborWarranty"]>>("/api/company/labor-warranty") : Promise.resolve(null),
    owner ? readBooking() : Promise.resolve(undefined),
  ]);
  const ids = new Set([...(rates?.custom ?? []), ...touched]);
  const history: Record<string, HistoryRow[]> = {};
  await Promise.all([...ids].map(async (id) => {
    const h = await read<{ history: HistoryRow[] }>(`/api/settings/${encodeURIComponent(id)}/history`);
    if (h) history[id] = h.history;
  }));
  return { failed: !settings, company: company as SettingsPageData["company"], legal, settings, rates, history, backups, laborWarranty, booking,
    unavailable: { company: !company, legal: !legal, ...(owner ? { backups: !backups, laborWarranty: !laborWarranty } : {}) } };
}

const FORMAT = (id: string) => (id === "LAB-2" ? "a rise per 12, such as 6.50" : "dollars, such as 385.00");

export function SettingsPage() {
  const { bag, m } = useOffice();
  const viewer = useViewer();
  const owner = viewer.seat === "owner";
  const online = useOnline();
  const params = useParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [data, setData] = useState<SettingsPageData>(EMPTY);
  const [tries, setTries] = useState(0);
  const touched = useRef(new Set<string>());
  const [ui, setUi] = useState<SettingsUi>(NO_SETTINGS_UI);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [co, setCo] = useState<CoSheet | null>(null);
  const [mounted, setMounted] = useState(false);
  // The booking contact's two fields (A22) are drawn inside the open company sheet, above its buttons, for the Owner and Admin
  // (data.booking is read only for them). The pinned sheet has no hole for them, so the page adds a host node by place.
  const [bkHost, setBkHost] = useState<HTMLElement | null>(null);
  useEffect(() => setMounted(true), []);

  const bkOpen = !!(bag.shp?.P60 && co && data.booking);
  useEffect(() => {
    if (!bkOpen) {
      if (bkHost) setBkHost(null);
      return;
    }
    const acts = document.querySelector<HTMLElement>("#kit-s-P-60 .sh-acts");
    if (!acts?.parentElement || (bkHost?.isConnected && bkHost.nextElementSibling === acts)) return;
    const host = document.createElement("div");
    acts.parentElement.insertBefore(host, acts);
    setBkHost(host);
  });

  const refresh = useCallback(async () => {
    setData(await loadPage(owner, touched.current));
  }, [owner]);
  useEffect(() => {
    let alive = true;
    void loadPage(owner, touched.current).then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [owner, tries]);

  // The server never sees the fragment, so the hash reads only after mount (no hydration mismatch). The Index's "#st-backup" link, and its address (/settings/st-backup), open the Data and backups section this page draws itself.
  const pane = params.pane === "st-backup" || (!params.pane && mounted && hash === "#st-backup") ? "st-backup" : params.pane;

  const lines = data.settings?.settings ?? [];
  const lineOf = (id: string) => lines.find((l) => l.id === id);
  const editable = (l: SettingsLine | undefined) => !!l && (l.id !== "LAB-4") && (l.customizable || l.typeable);
  const toast = (t: string) => m.toast.show(t);
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : "Could not save. Check the connection and try again.");

  const actions: SettingsActions = {
    go: (p) => navigate(`/settings/${p}`),
    retry: () => setTries((n) => n + 1),
    editCompany: (e) => {
      const c = data.company, ct = data.legal?.contacts;
      const trigger = ((e as { currentTarget?: Element | null } | undefined)?.currentTarget ?? null) as Element | null;
      setCo({ f: { dname: c?.name ?? "", legal: c?.legal_name ?? "", laddr: c?.legal_address ?? "", phone: ct?.companyPhone ?? "", email: ct?.companyEmail ?? "", lic1: c?.city_license_no ?? "", lic2: c?.excise_license_no ?? "", bkemail: data.booking?.email ?? "", bkphone: data.booking?.phone ?? "" }, err: "", msg: "", busy: false });
      m.open("P-60", trigger);
    },
    openSetting: (id, e) => {
      const l = lineOf(id);
      const trigger = ((e as { currentTarget?: Element | null } | undefined)?.currentTarget ?? null) as Element | null;
      if (editable(l)) {
        const now = l!.source === "custom" || l!.source === "typed" ? String(l!.value ?? "") : "";
        setSheet({ id, value: now, err: "", msg: "", busy: false });
        m.open("PG-SET", trigger);
      } else {
        setDetail(id);
        m.open("PG-119", trigger);
      }
    },
    restoreRate: (id) => {
      touched.current.add(id);
      api("POST", `/api/rates/${encodeURIComponent(id)}/restore`).then(refresh, fail);
    },
    setLaborWarranty: (years) => {
      const co = data.company as unknown as { name: string; revision: number } | null;
      if (!co) return;
      api("PATCH", "/api/company", { name: co.name, revision: co.revision, laborWarrantyYears: years }).then(refresh, fail);
    },
    exportRecords: () => {
      void (async () => {
        const x = await read<{ asOf: string; parts: number }>("/api/exports/parts");
        if (!x) return toast("The export could not be planned. Try again.");
        const form = document.createElement("form");
        form.method = "post";
        form.hidden = true;
        form.action = `/api/exports?${new URLSearchParams({ part: "1", asOf: x.asOf })}`;
        document.body.appendChild(form);
        form.submit();
        form.remove();
        if (x.parts > 1) toast(`The export comes in ${x.parts} parts; the next parts are in the sidebar's Export.`);
      })();
    },
  };

  const saveSheet = async () => {
    if (!sheet || sheet.busy || !online) return;
    const l = lineOf(sheet.id);
    const value = sheet.value.trim();
    if (!value) return setSheet({ ...sheet, err: "Enter a value.", msg: "Nothing was saved. Enter a value." });
    setSheet({ ...sheet, busy: true, err: "", msg: "" });
    try {
      if (l?.customizable) {
        touched.current.add(sheet.id);
        await api("PUT", `/api/rates/${encodeURIComponent(sheet.id)}`, { value });
      } else await api("PUT", `/api/settings/${encodeURIComponent(sheet.id)}`, { value });
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Could not save. Check the connection and try again.";
      return setSheet({ ...sheet, busy: false, err: message, msg: "Nothing was saved. " + message });
    }
    m.close();
    setSheet(null);
    await refresh();
    toast(`${l?.name ?? sheet.id} is saved. It applies to new versions.`);
  };

  // P-60 saves through the two company routes, only the fields that changed: PATCH /api/company (display name, legal name and
  // address, the two licence numbers) and PUT /api/company/legal (phone and email). A cleared field is sent as null. The
  // revision is read from the page's data at save time, and each step refetches, so a retry sends only what is left.
  const saveCo = async () => {
    if (!co || co.busy || !online) return;
    const c = data.company, ct = data.legal?.contacts;
    if (!c) return;
    const t = (k: CoKey) => co.f[k].trim();
    if (!t("dname")) return setCo({ ...co, err: "Enter the display name.", msg: "Nothing was saved. Enter the display name." });
    const was: Record<CoKey, string> = { dname: c.name, legal: c.legal_name ?? "", laddr: c.legal_address ?? "", phone: ct?.companyPhone ?? "", email: ct?.companyEmail ?? "", lic1: c.city_license_no ?? "", lic2: c.excise_license_no ?? "", bkemail: data.booking?.email ?? "", bkphone: data.booking?.phone ?? "" };
    const changed = (k: CoKey) => t(k) !== was[k];
    const nul = (k: CoKey) => t(k) || null;
    const patch: Record<string, unknown> = {};
    if (changed("dname")) patch.name = t("dname");
    if (changed("legal")) patch.legalName = nul("legal");
    if (changed("laddr")) patch.legalAddress = nul("laddr");
    if (changed("lic1")) patch.cityLicenseNo = nul("lic1");
    if (changed("lic2")) patch.exciseLicenseNo = nul("lic2");
    const put: Record<string, unknown> = {};
    if (changed("phone")) put.companyPhone = nul("phone");
    if (changed("email")) put.companyEmail = nul("email");
    const bk: Record<string, unknown> = {};
    if (data.booking && changed("bkemail")) bk.bookingEmail = nul("bkemail");
    if (data.booking && changed("bkphone")) bk.bookingPhone = nul("bkphone");
    setCo({ ...co, busy: true, err: "", msg: "" });
    let patched = false;
    try {
      if (Object.keys(patch).length) {
        await api("PATCH", "/api/company", { name: c.name, revision: (c as unknown as { revision: number }).revision, ...patch });
        patched = true;
      }
      if (Object.keys(put).length) await api("PUT", "/api/company/legal", put);
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Could not save. Check the connection and try again.";
      if (patched) await refresh();
      return setCo({ ...co, busy: false, err: "", msg: (patched ? "Part was saved; the phone and email were not. " : "Nothing was saved. ") + message });
    }
    if (Object.keys(bk).length) {
      // The booking contact is its own store (PUT /api/tools/booking-contact, Owner and Admin): saved last, and what is left is said.
      try {
        await api("PUT", "/api/tools/booking-contact", bk);
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "Could not save. Check the connection and try again.";
        await refresh();
        return setCo({ ...co, busy: false, err: "", msg: "The company identity was saved; the booking contact was not. " + message });
      }
    }
    m.close();
    setCo(null);
    await refresh();
    toast("Company identity saved. Documents made from now on use it.");
  };

  // The design's "Applies to" box (PG-SET) is a date the server has no place for: it reads, and does not change.
  useEffect(() => {
    const el = document.getElementById("pg-f-eff");
    el?.setAttribute("readonly", "");
    el?.setAttribute("aria-readonly", "true");
  });

  const values: Record<string, any> = (() => {
    const v: Record<string, any> = { ...settingsValues({
      viewer, pane, data, actions, bag, offline: !online, ui, onUi: (p) => setUi((u) => ({ ...u, ...p })),
    }) };
    const sl = sheet ? lineOf(sheet.id) : undefined;
    const dl = detail ? lineOf(detail) : undefined;
    const coBag = {
      kitSheetS: true, kitSheetId: "P-60", kitSheetTitle: "Company identity", kitSheetW: "width:480px", kitCloseAria: "Close company identity",
      kitOn: { P60: true }, kitMsg: co?.msg ?? "", kitF: co?.f ?? {}, kitBad: { dname: co?.err ? "true" : "false" }, kitErr: { dname: co?.err ?? "" },
      kitIn: Object.fromEntries(CO_KEYS.map((k) => [k, (e: { target?: { value?: string } }) => setCo((s) => (s ? { ...s, f: { ...s.f, [k]: e?.target?.value ?? "" }, err: "", msg: "" } : s))])),
      kitCo: { label: co?.busy ? "Saving…" : "Save" }, kitCoSave: () => void saveCo(), kitOffHold: !!co?.busy || !online,
    };
    return {
      ...bag,
      ...v,
      ...(v.pgIs?.company && bag.shp?.P60 ? coBag : {}),
      shPageOk: true,
      shPageDenied: false,
      pgS: { title: sl ? `${sl.customizable ? "Custom price" : "Set"}: ${sl.name}` : "", code: sl?.id ?? "", now: sl && sl.value !== undefined && sl.value !== null ? String(sl.value) : "Unknown", who: sl?.setters.join(" and ") ?? "", valLabel: sl?.customizable ? "Custom price" : "Value", format: sl ? FORMAT(sl.id) : "", effLabel: "Applies to", isSet: false, isAns: false, fileName: "", foot: "The signed value stays in the history, and Restore brings it back.", save: sheet?.busy ? "Saving…" : "Save" },
      pgF: { value: sheet?.value ?? "", eff: "New quotes and clocks", who: "", note: "" },
      pgBad: { value: sheet?.err ? "true" : "false" },
      pgErr: { value: sheet?.err ?? "" },
      pgIn: { value: (e: { target?: { value?: string } }) => setSheet((s) => (s ? { ...s, value: e?.target?.value ?? "", err: "", msg: "" } : s)), eff: () => {}, who: () => {}, note: () => {} },
      pgMsg: sheet?.msg ?? "",
      pgHold: !!sheet?.busy || !online,
      pgSetSave: () => void saveSheet(),
      pgStaleReload: () => {},
      pgD: { name: dl?.name ?? "", code: dl?.id ?? "", value: dl && dl.value !== undefined && dl.value !== null ? String(dl.value) : "Unknown", status: dl?.word ?? "", who: dl?.setters.join(" and ") ?? "", format: "", drives: [], holds: "", hist: [], hasAct: false, canSet: false, canAnswer: false, noneText: "", pb: false },
    };
  })();

  // The design's table draws no history or restore, so the page lists each custom price with both under the table.
  const customIds = [...new Set([...(data.rates?.custom ?? []), ...Object.keys(data.history ?? {})])].filter((id) => lineOf(id) && (data.history?.[id]?.length ?? 0) > 0);
  const showCustom = values.pgIs?.rates && customIds.length > 0;
  const showBackup = owner && values.pgBackup;
  return (
    // data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts).
    <>
    <div data-sh-words="" style={{ display: "contents" }}>
      {Page(values)}
      {showCustom ? (
        <section id="st-custom" data-testid="settings-custom" aria-label="Custom prices">
          <h3 className="kit-h3">Custom prices</h3>
          <ul className="pg-rows">
            {customIds.map((id) => (
              <li key={id} data-custom={id}>
                <p className="kit-p">
                  <b>{lineOf(id)!.name}</b> · {id}
                </p>
                {historyLines(data.history?.[id] ?? []).map((h, i) => (
                  <p key={i} className="kit-p kit-muted">
                    {h.t}
                  </p>
                ))}
                {data.rates?.custom.includes(id) ? (
                  <button type="button" className="kit-act sv-f" disabled={!online} onClick={() => actions.restoreRate(id)}>
                    Restore the signed value
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {showBackup ? (
        // The app's own section, not the design's Data block (A49: the design's sample lines never reach the page). A source that has not
        // arrived draws "unknown" and one that failed "unavailable" (values.pgCopies); the notice shows only once it has arrived.
        <section id="st-backup" data-testid="settings-backup" aria-label="Backup state">
          {data.backups ? (
            <p className="pg-warn" role="status" data-testid="settings-backup-note" data-level={data.backups.notice.level}>
              {data.backups.notice.message}
            </p>
          ) : null}
          <p className="kit-p">{values.pgBackupLine}</p>
          <h3 className="kit-h3">Backup copies</h3>
          <ul className="pg-rows" data-testid="settings-backup-copies">
            {(values.pgCopies as { name: string; state: string; last: string }[]).map((c) => (
              <li key={c.name}>
                <div className="pg-rl">
                  <span className="pg-rn"><b>{c.name}</b></span>
                  <span className="pg-rv"><span className="pg-ns">{c.state}</span></span>
                </div>
                <p className="kit-p kit-muted">{c.last}</p>
              </li>
            ))}
          </ul>
          <div className="kit-row">
            <button type="button" className="kit-act sv-f" data-testid="settings-export" aria-haspopup="dialog" onClick={values.pgExport}>
              Export records and photos…
            </button>
          </div>
        </section>
      ) : null}
    </div>
    {/* The sheets are drawn outside <main>, as the sample frame draws them (its `after`). */}
    {mounted ? createPortal(<div data-sh-words="" style={{ display: "contents" }}>{PageAfter(values)}{values.shp?.P60 ? Sheets(values) : null}</div>, document.body) : null}
    {bkHost && bkOpen && co
      ? createPortal(
          <>
            <div className="kit-grid">
              <label className="sv-lab">
                Booking email
                <input id="kit-f-bkemail" className="sv-fld sv-f" type="email" autoComplete="off" value={co.f.bkemail} onChange={(e) => setCo((x) => (x ? { ...x, f: { ...x.f, bkemail: e.target.value }, err: "", msg: "" } : x))} />
              </label>
              <label className="sv-lab">
                Booking phone
                <input id="kit-f-bkphone" className="sv-fld sv-f" type="tel" autoComplete="off" value={co.f.bkphone} onChange={(e) => setCo((x) => (x ? { ...x, f: { ...x.f, bkphone: e.target.value }, err: "", msg: "" } : x))} />
              </label>
            </div>
            <p className="kit-p kit-muted">The booking contact is what the office copies from Tools for a booking request. Clear both to remove it.</p>
          </>,
          bkHost,
        )
      : null}
    </>
  );
}
