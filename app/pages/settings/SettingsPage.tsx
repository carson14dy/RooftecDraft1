import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams } from "react-router";

import { ExportParts } from "../../components/ExportParts";
import { acknowledgeRequired, withAcknowledged, type WarningView } from "../../lib/acknowledge";
import { api, ApiError, newKey } from "../../lib/api";
import { AcknowledgeWarnings } from "../../kit/AcknowledgeWarnings";
import { exportPartAction, type ExportPlan } from "../../lib/export-parts";
import { useViewer } from "../../lib/viewer";
import { NOTICE_LABELS } from "../../shell/notice-labels";
import { companyErrorField, companyErrorText, companySheetShown, formatHint, historyLines, lineValueText, NO_SETTINGS_UI, PANES, settingsValues, type CityStatus, type HistoryRow, type LeadSourceRow, type NoticeChoices, type SettingsActions, type SettingsLayout, type SettingsLine, type SettingsPageData, type SettingsUi, type WordsData } from "./values";
import { currentAreaId, useCurrentArea } from "../../shell/current-area";
import { useOnline } from "../../shell/hooks";
import { usePeopleActions } from "../../shell/people";
import { useOffice } from "../../shell/office-context";
import { AreaSourcesPane } from "./AreaSourcesPane";
import { AreasPane } from "./AreasPane";
import { PageAfter, Page } from "../../ui/generated/_pages/Settings";
import { Sheets } from "../../ui/generated/_shell/Sheets";
import { ProfileBlock } from "./ProfileBlock";

// Settings, part 1 (A49): the first live office page. It sits inside the office layout (routes/_office.tsx), reads the
// frame bag and the one popup manager through useOffice(), reads and writes through the same /api calls the shell uses
// (so authorize(), cookies and View as all apply), and fetches its own data again after each write. The values the design's
// board reads come from app/pages/settings/values.ts. The sample build draws the same board through the same values builder, on a fixture client (app/sample/settings-client.ts).
//
// A50a (T3): LAYOUT below lists every pane the page draws: A49's six, then Getting ready, Lists, Notifications, Storm and map data, Data sources,
// Words and Your profile, and the app's own Data and backups section (the design's Data block stays off). The panes with no source
// (the peddler licence, the retire reasons, the storm alert settings, the device-alerts switch, the role notice) are wrapped by the
// port gate and left off by values.ts. The Owner/Admin routes (City, Words, backups, storm) are read for the Owner/Admin only; every write
// refetches the reads it changes.

/** The company identity sheet (the design's P-60): the seven fields it draws, as typed, and the two booking contact fields (A22) the page adds for the Owner and Admin. */
const CO_KEYS = ["dname", "legal", "laddr", "phone", "email", "lic1", "lic2", "bkemail", "bkphone"] as const;
type CoKey = (typeof CO_KEYS)[number];
interface CoSheet {
  f: Record<CoKey, string>;
  err: string;
  /** A refusal that names a field, shown under that field (the sheet draws a message line for no other). */
  ferr: Partial<Record<CoKey, string>>;
  msg: string;
  busy: boolean;
}

/**
 * What this page draws: A49's six panes, then Getting ready, Lists, Notifications, Storm and map data, Data sources, Words and Your profile, and the app's own Data and backups section.
 * The design's Data block is never listed (its sample figures stay off the page); a viewer who is not the Owner/Admin gets Company
 * and Your profile (values.ts drops the Owner/Admin-only panes whatever is listed here). The board's fixed parts with no source (the
 * device-alerts switch, the role notice, the storm alert settings, the Applies to date) are wrapped by the port gate and left off by values.ts.
 */
const LAYOUT: SettingsLayout = { panes: [...PANES.map((p) => p[0]), "sources", "ready", "lists", "notices", "storm", "areas", "words", "profile"], mine: ["company", "profile"] };

/** The one line every write says when the connection is down (values.ts draws the same words under a sheet's Save). */
const OFFLINE_SAVE = "Saving needs a connection. Nothing was saved.";

const EMPTY: SettingsPageData = { company: null, legal: null, settings: null, rates: null, backups: null, laborWarranty: null };

/** The sheet the page keeps while a setting is being set (PG-SET) or its detail is open (PG-119). */
interface Sheet {
  id: string;
  value: string;
  err: string;
  msg: string;
  busy: boolean;
}

/** The sheet the Words pane keeps while a word is edited (PG-WORD): both texts as typed and as they were, and one idempotency key for the intent. */
interface WordSheet {
  key: string;
  en: string;
  es: string;
  was: { en: string; es: string };
  note: string;
  err: { en: string; es: string };
  msg: string;
  busy: boolean;
  intent: string;
}
/** The sheet the Lists pane keeps while a lead source is added (key null) or renamed: the name as typed, and the revision it was read at. */
interface ListSheet {
  key: string | null;
  name: string;
  revision: number;
  err: string;
  msg: string;
  busy: boolean;
  /** One key for the add: a press repeated after a lost answer makes one source. */
  newKey: string;
}
/** One stored change of a word (GET /api/words/history). */
interface WordRow { id: string; text: string; note: string | null; createdAt: string; language: "en" | "es" }
/** The history sheet (PG-WHIST): every stored change of the word, in both languages, newest first. */
interface WordHist { key: string; title: string; now: string; rows: (WordRow & { language: "en" | "es" })[] }
/** The City export upload on the Data sources pane: only what the person just did; the last upload comes from /city/status. */
interface Upload { busy: boolean; name: string; res: string; err: string }
const NO_UPLOAD: Upload = { busy: false, name: "", res: "", err: "" };
const LANG_NAME = { en: "English", es: "Español" } as const;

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
  const [company, legal, settings, rates, backups, laborWarranty, me, city, notices, wordFileEn, wordFileEs, storm, booking, leadSources] = await Promise.all([
    read<Record<string, unknown>>("/api/company"),
    read<{ values: any; contacts: any }>("/api/company/legal"),
    read<{ settings: SettingsLine[] }>("/api/settings"),
    // The rates route answers the Owner/Admin (and a cost grant); a role without it is not asked, so no 403 reaches the console.
    read<{ custom: string[] }>("/api/company/rates"),
    owner ? read<NonNullable<SettingsPageData["backups"]>>("/api/system/backups") : Promise.resolve(null),
    owner ? read<NonNullable<SettingsPageData["laborWarranty"]>>("/api/company/labor-warranty") : Promise.resolve(null),
    // GET /api/words answers for every member: their own language, and the company's changed words (the Words pane's, for the Owner/Admin).
    read<{ language: "en" | "es"; changes: WordsData["changes"] }>("/api/words"),
    // The Owner/Admin-only reads are never asked for another role (the routes refuse them).
    owner ? read<CityStatus>("/api/city/status") : Promise.resolve(null),
    read<NoticeChoices>("/api/notifications/choices"),
    owner ? read<Record<string, string>>("/words/en.json") : Promise.resolve(null),
    owner ? read<Record<string, string>>("/words/es.json") : Promise.resolve(null),
    owner ? read<NonNullable<SettingsPageData["storm"]>>(`/api/storms/sources${currentAreaId() ? `?area=${encodeURIComponent(currentAreaId()!)}` : ""}`) : Promise.resolve(null),
    owner ? readBooking() : Promise.resolve(undefined),
    // The lead sources, with the retired ones (Lists pane): read for the Owner/Admin, who changes them.
    owner ? read<{ sources: LeadSourceRow[] }>("/api/lead-sources") : Promise.resolve(null),
  ]);
  // Not asked: the lines the settings answer itself marks custom (it hides a price the role may not see).
  // A role without rates.read gets a 403 (a Project manager or Sales member with the internal-cost grant reads it, and the page cannot tell
  // that grant from the viewer): the custom lines then come from the settings answer itself, which hides a price the role may not see.
  const ratesRead = rates ?? { custom: (settings?.settings ?? []).filter((l) => l.source === "custom").map((l) => l.id) };
  const ids = new Set([...(ratesRead?.custom ?? []), ...touched]);
  const history: Record<string, HistoryRow[]> = {};
  await Promise.all([...ids].map(async (id) => {
    const h = await read<{ history: HistoryRow[] }>(`/api/settings/${encodeURIComponent(id)}/history`);
    if (h) history[id] = h.history;
  }));
  const words = me && wordFileEn && wordFileEs ? { files: { en: wordFileEn, es: wordFileEs }, changes: me.changes } : null;
  return { failed: !settings, company: company as SettingsPageData["company"], legal, settings, rates: ratesRead, history, backups, laborWarranty, booking, leadSourceList: leadSources?.sources ?? null,
    city, notices, storm, noticeLabels: NOTICE_LABELS, me: me ? { language: me.language } : null, words: owner ? words : null,
    unavailable: { company: !company, legal: !legal, notices: !notices, me: !me, ...(owner ? { leadSourceList: !leadSources, backups: !backups, laborWarranty: !laborWarranty, city: !city, words: !words, storm: !storm } : {}) } };
}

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
  // The records export's plan, kept when it has more than one part: part 1 downloads at once, the others from the buttons below.
  const [exportPlan, setExportPlan] = useState<ExportPlan | null>(null);
  const touched = useRef(new Set<string>());
  const [ui, setUi] = useState<SettingsUi>(NO_SETTINGS_UI);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [co, setCo] = useState<CoSheet | null>(null);
  const [wordSheet, setWordSheet] = useState<WordSheet | null>(null);
  const [hist, setHist] = useState<WordHist | null>(null);
  const [listSheet, setListSheet] = useState<ListSheet | null>(null);
  const [up, setUp] = useState<Upload>(NO_UPLOAD);
  const [srcErr, setSrcErr] = useState("");
  const [mounted, setMounted] = useState(false);
  // The booking contact's two fields (A22) are drawn inside the open company sheet, above its buttons, for the Owner and Admin
  // (data.booking is read only for them). The pinned sheet has no hole for them, so the page adds a host node by place.
  const [bkHost, setBkHost] = useState<HTMLElement | null>(null);
  const people = usePeopleActions(viewer);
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

  // The storm sources follow the area in use (A60b): the page's load read the area that was current then; when another is picked, or /api/areas answers after the
  // load, only that one read is asked again.
  const areaId = useCurrentArea().area?.id;
  const stormArea = useRef(areaId);
  useEffect(() => {
    if (!owner || stormArea.current === areaId) return;
    stormArea.current = areaId;
    let alive = true;
    void read<NonNullable<SettingsPageData["storm"]>>(`/api/storms/sources${areaId ? `?area=${encodeURIComponent(areaId)}` : ""}`).then((storm) => {
      if (alive) setData((d) => ({ ...d, storm, unavailable: d.unavailable ? { ...d.unavailable, storm: !storm } : d.unavailable }));
    });
    return () => {
      alive = false;
    };
  }, [owner, areaId]);

  // A City refresh the server is still driving: read its state again until it finishes. A read only; nothing here starts a run.
  // The tick reads only /api/city/status. A failed read keeps what is drawn and tries again on the next tick; after a press whose first read
  // failed there is nothing drawn yet, so `watch` keeps the ticks going until one read arrives.
  const [watch, setWatch] = useState(false);
  const [pollN, setPollN] = useState(0);
  const running = owner && ((["permits", "parcels"] as const).some((k) => data.city?.[k]?.lastRun?.state === "running") || (watch && !data.city));
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => {
      void read<CityStatus>("/api/city/status").then((city) => {
        if (city) setData((d) => ({ ...d, city, unavailable: { ...d.unavailable, city: false } }));
        setPollN((n) => n + 1);
      });
    }, 2500);
    return () => clearTimeout(t);
  }, [running, pollN]);

  // The server never sees the fragment, so the hash reads only after mount (no hydration mismatch). The Index's "#st-backup" link, and its address (/settings/st-backup), open the Data and backups section this page draws itself.
  const pane = params.pane === "st-backup" || (!params.pane && mounted && hash === "#st-backup") ? "st-backup" : params.pane;

  const lines = data.settings?.settings ?? [];
  const lineOf = (id: string) => lines.find((l) => l.id === id);
  const editable = (l: SettingsLine | undefined) => !!l && (l.id !== "LAB-4") && (l.customizable || l.typeable);
  const toast = (t: string) => m.toast.show(t);
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : "Could not save. Check the connection and try again.");

  const message = (e: unknown) => (e instanceof ApiError ? e.message : "Could not save. Check the connection and try again.");
  const triggerOf = (e: unknown) => ((e as { currentTarget?: Element | null } | undefined)?.currentTarget ?? null) as Element | null;
  const wordsData = data.words;
  const current = (key: string, lang: "en" | "es") => wordsData?.changes[lang][key] ?? wordsData?.files[lang][key] ?? "";

  // Data sources: a press starts a refresh; the route's own refusal is shown as it came. The reads are fetched again at once and while it runs.
  const refreshCity = (layer: "permits" | "parcels") => {
    setSrcErr("");
    api("POST", "/api/city/refresh", { layer }).then(async () => {
      setWatch(true);
      await refresh();
    }, async (e) => {
      setSrcErr(message(e));
      await refresh();
    });
  };
  const uploadCityExport = (e: unknown) => {
    const input = (e as { target?: HTMLInputElement } | undefined)?.target;
    const file = input?.files?.[0];
    if (!file) return;
    if (input) input.value = "";
    setSrcErr("");
    if (!/\.csv$/i.test(file.name)) return setUp({ busy: false, name: file.name, res: "", err: "The export is read as a .csv file. Save it as CSV and choose it again." });
    setUp({ busy: true, name: file.name, res: "", err: "" });
    void (async () => {
      try {
        const res = await fetch("/api/city/export-uploads", {
          method: "POST",
          credentials: "same-origin",
          headers: { accept: "application/json", "content-type": "text/csv", "x-rooftec-file-name": file.name.replace(/[^\x20-\x7e]/g, "?").slice(0, 200) },
          body: file,
        });
        const body = (await res.json().catch(() => null)) as { summary?: string; message?: string } | null;
        if (!res.ok) throw new ApiError(res.status, "error", body?.message ?? `The upload was refused (${res.status}).`);
        setUp({ busy: false, name: file.name, res: body?.summary ?? "", err: "" });
      } catch (x) {
        return setUp({ busy: false, name: file.name, res: "", err: message(x) });
      }
      await refresh();
    })();
  };

  // Notifications and Your profile: each write is fetched again, and a language change reads the shell's viewer again too.
  const setNotice = (kind: string, on: boolean) => {
    api("PUT", "/api/notifications/choices", { kind, on }).then(refresh, fail);
  };
  const setLanguage = (language: "en" | "es") => {
    // The shell's own action (app/shell/people.ts): the same write, then the layout reads the viewer again, so the whole frame changes language.
    void people.setLanguage(language).then(async (r) => {
      if (!r.ok) return toast(r.message);
      await refresh();
    });
  };

  // Words: edit (one write for each language that changed, with the person's note), history, restore, back to the built-in word.
  const editWord = (key: string, e?: unknown) => {
    if (!wordsData) return;
    const was = { en: current(key, "en"), es: current(key, "es") };
    setWordSheet({ key, en: was.en, es: was.es, was, note: "", err: { en: "", es: "" }, msg: "", busy: false, intent: newKey() });
    m.open("PG-WORD", triggerOf(e));
  };
  const saveWord = async () => {
    if (!wordSheet || wordSheet.busy || !online) return;
    const w = wordSheet;
    const todo = (["en", "es"] as const).filter((l) => w[l].trim() !== w.was[l].trim());
    if (!todo.length) return setWordSheet({ ...w, msg: "Nothing was saved. Change a word first." });
    setWordSheet({ ...w, busy: true, err: { en: "", es: "" }, msg: "" });
    const was = { ...w.was };
    for (const l of todo) {
      try {
        await api("POST", "/api/words", { idempotencyKey: `${w.intent}:${l}`, key: w.key, language: l, text: w[l], ...(w.note.trim() ? { note: w.note.trim() } : {}) });
        was[l] = w[l].trim();
      } catch (x) {
        if (was.en !== w.was.en || was.es !== w.was.es) await refresh();
        const saved = todo.filter((t) => was[t] === w[t].trim());
        return setWordSheet({ ...w, was, busy: false, err: { en: "", es: "", [l]: message(x) }, msg: (saved.length ? `${LANG_NAME[saved[0]!]} was saved; ${LANG_NAME[l]} was not. ` : "Nothing was saved. ") + message(x) });
      }
    }
    m.close();
    setWordSheet(null);
    await refresh();
    toast("The word is saved. It shows at once wherever it is used.");
  };
  // Lists: add and rename open the design's sheet (PG-LIST); retire and restore are one press. Every write is fetched again after.
  const addLeadSource = (e?: unknown) => {
    setListSheet({ key: null, name: "", revision: 0, err: "", msg: "", busy: false, newKey: `custom_${[...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("")}` });
    m.open("PG-LIST", triggerOf(e));
  };
  const renameLeadSource = (key: string, e?: unknown) => {
    const s = data.leadSourceList?.find((x) => x.key === key);
    if (!s) return;
    setListSheet({ key, name: s.label, revision: s.revision, err: "", msg: "", busy: false, newKey: "" });
    m.open("PG-LIST", triggerOf(e));
  };
  const saveListSheet = async () => {
    const ls = listSheet;
    if (!ls || ls.busy || !online) return;
    const name = ls.name.trim();
    if (!name) return setListSheet({ ...ls, err: "Enter a name.", msg: "Not saved. Enter a name." });
    setListSheet({ ...ls, busy: true, err: "", msg: "" });
    try {
      if (ls.key === null) await api("POST", "/api/lead-sources", { label: name, key: ls.newKey });
      else await api("PATCH", `/api/lead-sources/${encodeURIComponent(ls.key)}`, { label: name, revision: ls.revision });
    } catch (x) {
      return setListSheet({ ...ls, busy: false, err: message(x), msg: "Not saved. " + message(x) });
    }
    m.close();
    setListSheet(null);
    await refresh();
    toast(ls.key === null ? "The lead source is added." : "The lead source is renamed.");
  };
  /** A retire the server asked to acknowledge (Other): its warnings show under the lists until the person presses Acknowledge. */
  const [leadWarn, setLeadWarn] = useState<{ key: string; revision: number; warnings: WarningView[] } | null>(null);
  const sendLeadSourceRetired = (key: string, retired: boolean, revision: number, fingerprints: readonly string[] = []) => {
    api("PATCH", `/api/lead-sources/${encodeURIComponent(key)}`, withAcknowledged({ retired, revision }, fingerprints)).then(async () => {
      setLeadWarn(null);
      await refresh();
      toast(retired ? "The lead source is retired. Records that use it keep it." : "The lead source is back in use.");
    }, async (x) => {
      const warnings = acknowledgeRequired(x);
      if (warnings) return setLeadWarn({ key, revision, warnings });
      setLeadWarn(null);
      toast(message(x));
      await refresh();
    });
  };
  const setLeadSourceRetired = (key: string, retired: boolean) => {
    if (!online) return toast(OFFLINE_SAVE);
    const s = data.leadSourceList?.find((x) => x.key === key);
    if (!s) return;
    sendLeadSourceRetired(key, retired, s.revision);
  };
  const wordBack = (key: string) => {
    if (!online) return toast(OFFLINE_SAVE);
    void (async () => {
      try {
        for (const l of ["en", "es"] as const) {
          if (wordsData && key in wordsData.changes[l] && current(key, l) !== wordsData.files[l][key]) await api("POST", "/api/words/restore", { idempotencyKey: newKey(), key, language: l });
        }
      } catch (x) {
        toast(message(x));
      }
      await refresh();
    })();
  };
  const loadHist = async (key: string): Promise<WordHist | null> => {
    const both = await Promise.all((["en", "es"] as const).map((l) => read<{ file: string; history: Omit<WordRow, "language">[] }>(`/api/words/history?key=${encodeURIComponent(key)}&language=${l}`)));
    if (!both[0] || !both[1]) return null;
    const rows = both.flatMap((b, i) => b!.history.map((r) => ({ ...r, language: (["en", "es"] as const)[i]! })));
    rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return { key, title: `History · ${both[0].file}`, now: `Now: English: ${both[0].history[0]?.text ?? both[0].file} · Español: ${both[1].history[0]?.text ?? both[1].file}`, rows };
  };
  const openHistory = (key: string, e?: unknown) => {
    const trigger = triggerOf(e);
    void loadHist(key).then((h) => {
      if (!h) return toast("The history could not be read. Try again.");
      setHist(h);
      m.open("PG-WHIST", trigger);
    });
  };
  const restoreWord = (row: WordRow, key: string) => {
    if (!online) return toast(OFFLINE_SAVE);
    api("POST", "/api/words/restore", { idempotencyKey: newKey(), key, language: row.language, restoresId: row.id }).then(async () => {
      await refresh();
      // The restore is done; if the history cannot be read again the open sheet says so, never an empty list.
      const h = await loadHist(key);
      setHist((cur) => h ?? { key, title: cur?.title ?? "History", now: "The history is unavailable. Close it and open it again.", rows: [] });
      toast("The earlier text is back.");
    }, fail);
  };

  const actions: SettingsActions = {
    refreshCity, uploadCityExport, setNotice, setLanguage, editWord, wordBack, addLeadSource, renameLeadSource, setLeadSourceRetired,
    go: (p) => navigate(`/settings/${p}`),
    notice: toast,
    retry: () => setTries((n) => n + 1),
    editCompany: (e) => {
      const c = data.company, ct = data.legal?.contacts;
      const trigger = ((e as { currentTarget?: Element | null } | undefined)?.currentTarget ?? null) as Element | null;
      setCo({ f: { dname: c?.name ?? "", legal: c?.legal_name ?? "", laddr: c?.legal_address ?? "", phone: ct?.companyPhone ?? "", email: ct?.companyEmail ?? "", lic1: c?.city_license_no ?? "", lic2: c?.excise_license_no ?? "", bkemail: data.booking?.email ?? "", bkphone: data.booking?.phone ?? "" }, err: "", ferr: {}, msg: "", busy: false });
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
        setExportPlan(null); // a new export clears the last one's part buttons, even if this one cannot be planned
        const x = await read<{ asOf: string; parts: number }>("/api/exports/parts");
        if (!x) return toast("The export could not be planned. Try again.");
        const form = document.createElement("form");
        form.method = "post";
        form.hidden = true;
        form.action = exportPartAction(1, x.asOf);
        document.body.appendChild(form);
        form.submit();
        form.remove();
        if (x.parts > 1) {
          setExportPlan(x);
          toast(`The export comes in ${x.parts} parts; part 1 is downloading.`);
        }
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
    if (!t("dname")) return setCo({ ...co, err: "Enter the display name.", ferr: {}, msg: "Nothing was saved. Enter the display name." });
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
      const message = e instanceof ApiError ? companyErrorText(e.message) : "Could not save. Check the connection and try again.";
      if (patched) await refresh();
      // The sheet draws a message under a field only: the server's reason goes under the field it names, and the toast says what was and was not saved.
      const field = e instanceof ApiError ? companyErrorField(e.message) : "dname";
      toast((patched ? "Part was saved; the phone and email were not. " : "Nothing was saved. ") + message);
      return setCo({ ...co, busy: false, err: "", ferr: { [field]: message }, msg: (patched ? "Part was saved; the phone and email were not. " : "Nothing was saved. ") + message });
    }
    if (Object.keys(bk).length) {
      // The booking contact is its own store (PUT /api/tools/booking-contact, Owner and Admin): saved last, and what is left is said.
      try {
        await api("PUT", "/api/tools/booking-contact", bk);
      } catch (e) {
        const message = e instanceof ApiError ? e.message : "Could not save. Check the connection and try again.";
        await refresh();
        toast("The company identity was saved; the booking contact was not. " + message);
        return setCo({ ...co, busy: false, err: "", ferr: {}, msg: "The company identity was saved; the booking contact was not. " + message });
      }
    }
    m.close();
    setCo(null);
    await refresh();
    toast("Company identity saved. Documents made from now on use it.");
  };

  const values: Record<string, any> = (() => {
    const v: Record<string, any> = { ...settingsValues({
      viewer, pane, data, actions, bag, offline: !online, ui, onUi: (p) => setUi((u) => ({ ...u, ...p })), layout: LAYOUT,
    }) };
    const sl = sheet ? lineOf(sheet.id) : undefined;
    const dl = detail ? lineOf(detail) : undefined;
    const coBag = {
      kitSheetS: true, kitSheetId: "P-60", kitSheetTitle: "Company identity", kitSheetW: "width:480px", kitCloseAria: "Close company identity",
      kitOn: { P60: true }, kitMsg: co?.msg ?? "", kitF: co?.f ?? {}, kitBad: Object.fromEntries(CO_KEYS.map((k) => [k, (k === "dname" ? co?.err || co?.ferr[k] : co?.ferr[k]) ? "true" : "false"])), kitErr: Object.fromEntries(CO_KEYS.map((k) => [k, (k === "dname" ? co?.err || co?.ferr[k] : co?.ferr[k]) || ""])),
      kitIn: Object.fromEntries(CO_KEYS.map((k) => [k, (e: { target?: { value?: string } }) => setCo((s) => (s ? { ...s, f: { ...s.f, [k]: e?.target?.value ?? "" }, err: "", ferr: {}, msg: "" } : s))])),
      kitCo: { label: co?.busy ? "Saving…" : "Save" }, kitCoSave: () => void saveCo(), kitOffHold: !!co?.busy || !online,
    };
    // Words (A50a): the design's board has no hook for these, so the page supplies them. A button the values builder leaves without an
    // action (History on a row, the sheet's Save) is wired here; the sheets read the same keys as the design's.
    const wordOpen = !!bag.shp?.PGWORD;
    const ws = wordSheet;
    const wk = ws?.key ?? "";
    const marks = (wordsData?.files.en[wk] ?? "").match(/\{\d#?\}/g);
    const fieldIn = (f: "en" | "es" | "note") => (e: { target?: { value?: string } }) => setWordSheet((x) => (x ? { ...x, [f]: e?.target?.value ?? "", ...(f === "note" ? {} : { err: { ...x.err, [f]: "" } }), msg: "" } : x));
    const wordBag = {
      // A word put back to the built-in text keeps its rows (the history is append-only), so "Changed" is read against the built-in text.
      pgWrows: (v.pgWrows as Record<string, any>[]).map((r) => {
        const f = wordsData?.files, differs = f ? r.en !== f.en[r.key] || r.es !== (f.es[r.key] ?? "") : r.changed;
        // Each side-by-side text is its own data-sh-nw span, so the page's translation leaves it alone and the pane's own words still translate.
        return { ...r, en: <span data-sh-nw="">{r.en}</span>, es: <span data-sh-nw="">{r.es}</span>, changed: differs, chLine: differs ? "Changed" : "", histGo: (e: unknown) => openHistory(r.key, e) };
      }),
      pgWS: { btn: ws?.busy ? "Saving…" : "Save", title: ws ? "Edit a word" : "", where: ws ? "Used in: " + wk.split(".")[0] : "", built: ws ? `Built in: ${wordsData?.files.en[wk] ?? ""} · ${wordsData?.files.es[wk] ?? ""}` : "", marks: marks ? `Keep ${[...new Set(marks)].join(" and ")} in both texts. It stands for a value.` : "" },
      pgFld: { en: fieldIn("en"), es: fieldIn("es"), note: fieldIn("note") },
      pgFbad: { en: ws?.err.en ? "true" : "false", es: ws?.err.es ? "true" : "false", note: "false" },
      pgFerr: { en: ws?.err.en ?? "", es: ws?.err.es ?? "", note: "" },
      pgWordSave: () => void saveWord(),
      pgWH: { title: hist?.title ?? "", now: hist?.now ?? "", rows: (hist?.rows ?? []).map((r) => ({ t: `${r.createdAt.slice(0, 10)} · ${LANG_NAME[r.language]}: ${r.text}${r.note ? ` · Note: ${r.note}` : ""}`, restore: () => restoreWord(r, hist!.key) })) },
    };
    // Lists: the add and rename sheet (PG-LIST) reads the same name field keys as the other sheets (pgF, pgFld, pgFerr, pgFbad).
    const listOpen = !!bag.shp?.PGLIST;
    const lsh = listSheet;
    const listBag = {
      pgLsS: { title: lsh ? (lsh.key === null ? "Add a value · Lead sources" : "Rename a value · Lead sources") : "", btn: lsh?.busy ? "Saving…" : lsh?.key === null ? "Add" : "Rename" },
      pgListSave: () => void saveListSheet(),
      pgFld: { name: (e: { target?: { value?: string } }) => setListSheet((x) => (x ? { ...x, name: e?.target?.value ?? "", err: "", msg: "" } : x)) },
      pgFbad: { name: lsh?.err ? "true" : "false" },
      pgFerr: { name: lsh?.err ?? "" },
    };
    // Data sources: the upload's own state (a refusal, the name chosen, the result) over what the last upload on record says.
    const srcU = v.pgSrcU as Record<string, unknown>;
    const city = owner && v.pgIs?.sources ? {
      pgSrcErr: up.err || srcErr,
      pgSrcU: { ...srcU, busy: up.busy, dis: !!srcU.dis || up.busy, ...(up.name ? { name: up.name } : {}), ...(up.res ? { res: up.res, hasRes: true } : {}) },
    } : {};
    return {
      ...bag,
      ...v,
      ...(v.pgIs?.words || bag.shp?.PGWORD || bag.shp?.PGWHIST ? wordBag : {}),
      ...city,
      ...(v.pgIs?.lists || listOpen ? listBag : {}),
      // Notifications: the one column is the viewer's own choices, so it carries the viewer's role, not the design's Owner column.
      ...(v.pgIs?.notices ? { pgMxCols: [{ name: viewer.roleName, who: "" }] } : {}),
      // Drawn on any pane that opened it (a licence row on Getting ready too), and only while its draft exists.
      ...(companySheetShown(bag.shp, !!co) ? coBag : {}),
      shPageOk: true,
      shPageDenied: false,
      pgS: { title: sl ? `${sl.customizable ? "Custom price" : "Set"}: ${sl.name}` : "", code: sl?.id ?? "", now: sl && sl.value !== undefined && sl.value !== null ? lineValueText(sl) : "Unknown", who: sl?.setters.join(" and ") ?? "", valLabel: sl?.customizable ? "Custom price" : "Value", format: sl ? formatHint(sl) : "", effLabel: "Applies to", isSet: false, isAns: false, fileName: "", foot: "The signed value stays in the history, and Restore brings it back.", save: sheet?.busy ? "Saving…" : "Save" },
      pgF: { name: lsh?.name ?? "", value: sheet?.value ?? "", eff: "New quotes and clocks", who: "", note: wordSheet?.note ?? "", en: wordSheet?.en ?? "", es: wordSheet?.es ?? "" },
      pgBad: { value: sheet?.err ? "true" : "false" },
      pgErr: { value: sheet?.err ?? "" },
      pgIn: { value: (e: { target?: { value?: string } }) => setSheet((s) => (s ? { ...s, value: e?.target?.value ?? "", err: "", msg: "" } : s)), eff: () => {}, who: () => {}, note: () => {} },
      pgMsg: listOpen ? lsh?.msg ?? "" : wordOpen ? wordSheet?.msg ?? "" : sheet?.msg ?? "",
      pgHold: listOpen ? !!lsh?.busy || !online : wordOpen ? !!wordSheet?.busy || !online : !!sheet?.busy || !online,
      pgSetSave: () => void saveSheet(),
      pgStaleReload: () => {},
      pgD: { name: dl?.name ?? "", code: dl?.id ?? "", value: dl && dl.value !== undefined && dl.value !== null ? lineValueText(dl) : "Unknown", status: dl?.word ?? "", who: dl?.setters.join(" and ") ?? "", format: "", drives: [], holds: "", hist: [], hasAct: false, canSet: false, canAnswer: false, noneText: "", pb: false },
    };
  })();

  // The design's table draws no history or restore, so the page lists each custom price with both under the table.
  const customIds = [...new Set([...(data.rates?.custom ?? []), ...Object.keys(data.history ?? {})])].filter((id) => lineOf(id) && (data.history?.[id]?.length ?? 0) > 0);
  const showCustom = values.pgIs?.rates && customIds.length > 0;
  const showBackup = owner && values.pgBackup;
  const wordsRead = { "data-sh-words": "" };
  return (
    // data-sh-words: the page reads in the person's language through the word files (app/shell/words.ts).
    <>
    <div {...wordsRead} style={{ display: "contents" }}>
      {Page(values)}
      {values.pgIs?.profile ? <ProfileBlock key={viewer.userId} name={viewer.name} online={online} previewing={!!viewer.viewingAs} /> : null}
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
      {leadWarn ? (
        <section data-testid="settings-lead-source-warning" aria-label="Lead source warning">
          <AcknowledgeWarnings warnings={leadWarn.warnings} busy={!online} onAcknowledge={(fp) => sendLeadSourceRetired(leadWarn.key, true, leadWarn.revision, [fp])} />
        </section>
      ) : null}
      {owner && values.pgIs?.areas ? <><AreasPane online={online} toast={toast} /><AreaSourcesPane online={online} /></> : null}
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
          {/* The backups disk and the restore drill's record, from GET /system/backups. Unknown reads unknown, never a figure or a zero. */}
          <h3 className="kit-h3">Backup disk</h3>
          <p className="kit-p" data-testid="settings-backup-disk">{values.pgDiskLine}</p>
          <h3 className="kit-h3">Restore checks</h3>
          {values.pgRestoreLine ? <p className="kit-p kit-muted" data-testid="settings-restore-line">{values.pgRestoreLine}</p> : null}
          <ul className="pg-rows" data-testid="settings-restore-checks">
            {(values.pgRestoreChecks as { t: string }[]).map((r, i) => {
              // "<date> · <result>[ · <detail>]": the result is its own word, so it reads in the person's language; the detail stays as recorded.
              const [day, result, ...detail] = r.t.split(" · ");
              return (
                <li key={i}>
                  <p className="kit-p">
                    {day} · <span>{result}</span>
                    {detail.length ? ` · ${detail.join(" · ")}` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
          <div className="kit-row">
            <button type="button" className="kit-act sv-f" data-testid="settings-export" aria-haspopup="dialog" onClick={values.pgExport}>
              Export records and photos…
            </button>
          </div>
        </section>
      ) : null}
      <ExportParts plan={exportPlan} />
    </div>
    {/* The sheets are drawn outside <main>, as the sample frame draws them (its `after`). */}
    {mounted ? createPortal(<div {...wordsRead} style={{ display: "contents" }}>{PageAfter(values)}{values.shp?.P60 ? Sheets(values) : null}</div>, document.body) : null}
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
