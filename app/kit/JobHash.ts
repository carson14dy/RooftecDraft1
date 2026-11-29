// K12, the job address (A6): a page about one job names it in its address, `#job=P-1036`, then `&tab=`, `&open=` (a
// popup to open) and `&s=` (a section to scroll to and focus). A job the company has no record of falls back to the
// page's default job; nothing is made up for it. Ported from the shell template's kit (kitHashRead and kitHashGo) as
// behaviour only; which jobs exist is data (the job list, A27a).
import { useSyncExternalStore } from "react";

export interface JobHash {
  job: string;
  tab: string;
  open: string;
  s: string;
  raw: string;
}

/** The hash's pairs, decoded; a pair that does not decode is left out. */
export function hashPairs(hash: string): Record<string, string> {
  const raw = String(hash || "").replace(/^#/, "");
  const o: Record<string, string> = {};
  for (const kv of raw.split("&")) {
    const i = kv.indexOf("=");
    if (i <= 0) continue;
    try {
      o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1));
    } catch {
      // a malformed pair is skipped
    }
  }
  return o;
}

/**
 * The job address of `hash`: the named job when `known(job)`, else `fallback`. `known` must be an own-key or server
 * check (a `Map`, `Object.hasOwn`, the job list): a lookup on a plain object (`JOBS[id]`) takes `constructor`,
 * `__proto__` or `toString` for a job. The sample build's is the design's `kitJobOf`, which does that and blanks a
 * project page addressed so; that stays until A27a's job list.
 */
export function readJobHash(hash: string, known: (id: string) => boolean, fallback: string): JobHash {
  const o = hashPairs(hash);
  const job = o.job && known(o.job) ? o.job : fallback;
  return { job, tab: o.tab || "", open: o.open || "", s: o.s || "", raw: String(hash || "").replace(/^#/, "") };
}

/** The hash for a job, in the same order the template writes it. */
export function jobHash(h: { job: string; tab?: string; open?: string; s?: string }): string {
  return "#job=" + encodeURIComponent(h.job) + (h.tab ? "&tab=" + encodeURIComponent(h.tab) : "") + (h.open ? "&open=" + encodeURIComponent(h.open) : "") + (h.s ? "&s=" + encodeURIComponent(h.s) : "");
}

/** `&s=`: the section marked `data-s` scrolls to the top and its heading takes focus (a section without one is focused itself). */
export function goToSection(s: string): void {
  try {
    const box = document.querySelector<HTMLElement>('[data-s="' + s.replace(/["\\]/g, "") + '"]');
    if (!box) return;
    box.scrollIntoView({ block: "start" });
    const hd = box.querySelector<HTMLElement>("h2,h3") ?? box;
    if (!hd.hasAttribute("tabindex")) hd.setAttribute("tabindex", "-1");
    hd.focus({ preventScroll: true });
  } catch {
    // no layout in this environment
  }
}

function subscribeHash(fn: () => void): () => void {
  window.addEventListener("hashchange", fn);
  return () => window.removeEventListener("hashchange", fn);
}

/** The job address the page shows now, read again on each hash change. */
export function useJobHash(known: (id: string) => boolean, fallback: string): JobHash {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  return readJobHash(hash, known, fallback);
}
