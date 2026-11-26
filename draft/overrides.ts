// Draft settings shared by the index page and every board (SPEC 6.3). Stored in this browser only, under
// rooftec.draft.v1; every read and write sits in try/catch, and blocked storage falls back to the board defaults.
export const DRAFT_KEY = "rooftec.draft.v1";

export type Overrides = Record<string, string | boolean>;

export function readOverrides(): Overrides {
  try {
    const raw = window.localStorage.getItem(DRAFT_KEY);
    const v: unknown = raw ? JSON.parse(raw) : {};
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Overrides = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === "string" || typeof x === "boolean") out[k] = x;
    return out;
  } catch {
    return {};
  }
}

export function writeOverrides(o: Overrides): void {
  try {
    if (Object.keys(o).length) window.localStorage.setItem(DRAFT_KEY, JSON.stringify(o));
    else window.localStorage.removeItem(DRAFT_KEY);
  } catch {
    // storage blocked: the boards use their defaults
  }
}

export function storeGet(k: string): string | null {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null;
  }
}

export function storeSet(k: string, v: string | null): void {
  try {
    if (v === null) window.localStorage.removeItem(k);
    else window.localStorage.setItem(k, v);
  } catch {
    // storage blocked
  }
}

/** Removes every key that starts with "rooftec." (the click-through memory and the draft settings). */
export function clearSampleMemory(): number {
  let n = 0;
  try {
    const ls = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.startsWith("rooftec.")) keys.push(k);
    }
    for (const k of keys) ls.removeItem(k);
    n = keys.length;
  } catch {
    // storage blocked
  }
  return n;
}
