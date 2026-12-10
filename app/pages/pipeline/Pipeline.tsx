// The Pipeline page (A27a): the generated page's Page and PageAfter (app/ui/generated/_pages/Pipeline.tsx) drawn from the page bag
// (./bag.ts) on the data of ./list.ts. The shell's own values come from the office layout's bag (app/routes/_office.tsx, Outlet context).
import { useCallback, useEffect, useMemo, useState } from "react";
import { STEP_GROUPS, STEPS } from "@rooftec/domain";

import { focusMenu, menuKey } from "../../kit/Menu";
import { Page, PageAfter } from "../../ui/generated/_pages/Pipeline";
import type { Bag } from "../../ui/runtime";
import { pipelineBag, type Chip, type Sort } from "./bag";
import { usePipelineList } from "./list";

interface Who {
  userId: string;
  companyId: string;
  role: string;
  initials: string;
  timeZone?: string;
}

/** The design's fragments: #stage-<group> emphasizes a group, #step=<step> and #archive show a step's jobs. A fragment that names nothing real is ignored. */
export function readHash(hash: string): { step?: string; hl?: string } {
  const o = new Map<string, string>();
  for (const kv of hash.replace(/^#/, "").split("&")) {
    const at = kv.indexOf("=");
    if (at > 0) o.set(kv.slice(0, at), kv.slice(at + 1));
    else if (kv) o.set(kv, "");
  }
  const g = [...o.keys()].find((k) => k.startsWith("stage-"));
  const group = g?.slice(6) ?? "";
  const step = o.has("archive") ? "lost-dead" : o.get("step") ?? "";
  if (step && (STEPS as readonly string[]).includes(step)) return { step, hl: STEP_GROUPS.find((x) => (x.steps as readonly string[]).includes(step))?.key };
  if (group && STEP_GROUPS.some((x) => x.key === group)) return { step: "", hl: group };
  return {};
}

export function Pipeline({ office, who }: { office: Bag; who: Who }) {
  // Sales open on their own jobs, as the design does; everyone else on all open jobs.
  const [chip, setChip] = useState<Chip>(who.role === "estimator" ? "mine" : "all");
  const [sort, setSort] = useState<Sort>("last");
  const [step, setStep] = useState("");
  const [hl, setHl] = useState("");
  const [message, say] = useState("");
  const [menu, setMenu] = useState<{ right: number; top: number } | null>(null);
  const list = usePipelineList(who, { chip, sort, step });
  // The clock is read only after mount: the server and the first client render have none, so a minute rolling over between them cannot break hydration.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  // Offline is read after mount too (navigator does not exist on the server): the "As of" line shows only while offline.
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const read = () => setOffline(navigator.onLine === false);
    read();
    window.addEventListener("online", read);
    window.addEventListener("offline", read);
    return () => { window.removeEventListener("online", read); window.removeEventListener("offline", read); };
  }, []);
  // The fragment is read after mount and when it changes (the Dashboard's strip links here with #stage-<group>).
  useEffect(() => {
    const read = () => {
      const h = readHash(window.location.hash);
      if (h.step !== undefined) setStep(h.step);
      if (h.hl !== undefined) setHl(h.hl);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  // The sort menu is this page's own (the office frame's popups do not know it): it closes on Escape, on a press outside it and on a pick.
  useEffect(() => {
    if (!menu) return;
    const el = document.getElementById("pg-sort-menu");
    if (el) focusMenu(el);
    const close = (back: boolean) => { setMenu(null); if (back) document.getElementById("pg-sort-b")?.focus(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(true); };
    const press = (e: Event) => { const t = e.target as Element | null; if (!t?.closest?.("#pg-sort-menu, #pg-sort-b")) close(false); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press, true);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", press, true); };
  }, [menu]);

  const toggleSort = useCallback((e: { currentTarget: EventTarget | null }) => {
    const r = (e.currentTarget as Element | null)?.getBoundingClientRect?.();
    setMenu((m) => (m || !r ? null : { right: r.right + window.scrollX, top: r.bottom + window.scrollY + 6 }));
  }, []);
  const v = useMemo(
    () =>
      pipelineBag({
        data: list.data, fetchedAt: list.fetchedAt, offline, chip, sort, step, hl, now, timeZone: who.timeZone, me: { userId: who.userId, initials: who.initials }, roles: list.roles, message,
        sortOpen: !!menu, sortAnchor: menu ?? undefined,
        // The sort menu's keys: arrows move between its items, Tab closes it.
        office: { ...office, shMenuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => menuKey(e, () => setMenu(null)) },
        act: {
          chip: setChip,
          sort: (s) => { setSort(s); setMenu(null); },
          toggleSort,
          step: (s) => { setStep(s); setHl(s ? STEP_GROUPS.find((g) => (g.steps as readonly string[]).includes(s))?.key ?? "" : ""); },
          group: (g) => { setHl(g); setStep(""); },
          // K2 (open items, fixed by A27a): the Retry button goes when the list reloads, so focus moves to the jobs panel, not the page body.
          retry: () => {
            list.retry();
            const panel = document.getElementById("pg-jobs");
            if (panel) { panel.setAttribute("tabindex", "-1"); panel.focus({ preventScroll: true }); }
          },
          say,
        },
      }),
    [list.data, list.fetchedAt, list.roles, list.retry, offline, chip, sort, step, hl, now, who.timeZone, who.userId, who.initials, message, menu, office, toggleSort],
  );
  return (
    <>
      {Page(v)}
      {PageAfter(v)}
    </>
  );
}
