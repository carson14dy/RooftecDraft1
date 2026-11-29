// K1, the setting chip (A6): the chip a screen draws where a value waits on a setting, its popover (what the setting
// is, who sets it, what it holds back here) and the price-hold banner's chip. Ported from the shell template's kit
// (kitChip, kitSetOpen and the kitK1 values) as behaviour only: which settings exist and whether each is set is data,
// read from the settings list (A18); the words, the classes and the popover's fields are here.
//
// Unknown is not zero (invariant 6): a setting that is not set reads "unknown" (or "provisional" while a default is
// only proposed). The chip never prints a number in place of a missing value; knownOr() below is the one way a kit
// piece prints a value that may be missing.

import { useState } from "react";

/** A row of the settings list: its code (CLK-9) when it has one, its name, who sets it and its signed status. */
export interface SettingRow {
  id?: string | null;
  name: string;
  /** "carson", "the Owner or an Admin", …: the design writes it lower-case and capitalizes it in the popover. */
  who: string;
  /** The signed list's status: "Set", "Off", "Provisional", "Unset". */
  status: string;
  /** What the setting holds back while it is unset ("nothing" when it holds nothing back). */
  holds?: string;
}

export type SettingWord = "set" | "provisional" | "unknown";

/** The chip's word: set; provisional while a default is only proposed; unknown otherwise. Never a number. */
export function settingWord(s: Pick<SettingRow, "status">, isSet: boolean): SettingWord {
  if (isSet) return "set";
  return s.status === "Provisional" ? "provisional" : "unknown";
}

const cap = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

export interface Chip {
  word: SettingWord;
  name: string;
  id: string;
  hasId: boolean;
  who: string;
  label: string;
  cls: string;
  aria: string;
  open: (e?: unknown) => void;
}

/** One chip's values for the markup (`kitChips.<key>.label`, `.cls`, `.aria`, `.open`), as the template draws them. */
export function settingChip(s: SettingRow, isSet: boolean, open: (e?: unknown) => void): Chip {
  const word = settingWord(s, isSet);
  const id = s.id || "";
  return {
    word,
    name: s.name,
    id,
    hasId: !!id,
    who: s.who,
    label: word + " · " + s.name + (id ? " · " + id : "") + " · " + s.who,
    cls: "kit-chip sv-f" + (word === "provisional" ? " is-prov" : word === "set" ? " is-set" : ""),
    aria: s.name + (id ? ", " + id : "") + ", " + word + ". " + cap(s.who) + " sets it. Open the setting",
    open,
  };
}

export interface Popover {
  name: string;
  id: string;
  status: string;
  who: string;
  holds: string;
  href: string;
  owner: boolean;
}

/**
 * The popover's fields (`kitK1`): the setting's name, its code ("no code" without one), its status (Set, Provisional or
 * Unset), who sets it, what it holds back here (`here`, the page's own sentence, when given) and the link to it in
 * Settings, which only the Owner follows (the others read "Carson sets this."). `link` makes the app address.
 */
export function settingPopover(s: SettingRow | null, isSet: boolean, here: string, owner: boolean, link: (file: string, hash: string) => string): Popover {
  if (!s) return { name: "", id: "", status: "", who: "", holds: "", href: link("Settings", ""), owner };
  return {
    name: s.name,
    id: s.id || "no code",
    status: isSet ? "Set" : s.status === "Provisional" ? "Provisional" : "Unset",
    who: cap(s.who),
    holds: here || (isSet || s.holds === "nothing" ? "Nothing here. This setting holds nothing back." : s.holds || ""),
    href: s.id ? link("Settings", "#set-" + s.id) : link("Settings", "#paperwork"),
    owner,
  };
}

/**
 * A value that may be missing, as a kit piece prints it: the formatted value, or "unknown". A missing value (null,
 * undefined, an empty string or not a number) is never printed as 0 or $0 (invariant 6).
 */
export function knownOr<T>(v: T | null | undefined, fmt: (v: T) => string = String): string {
  if (v === null || v === undefined || (typeof v === "string" && v.trim() === "") || (typeof v === "number" && !Number.isFinite(v))) return "unknown";
  return fmt(v);
}

/** The chips of a screen, keyed as the markup reads them (`kitChips.CLK10`), and the popover's open setting. */
export function useSettingChips(rows: SettingRow[], key: (s: SettingRow) => string, isSet: (s: SettingRow) => boolean) {
  const [open, setOpen] = useState<{ key: string; here: string } | null>(null);
  const chips: Record<string, Chip> = {};
  for (const s of rows) chips[key(s)] = settingChip(s, isSet(s), () => setOpen({ key: key(s), here: "" }));
  return { chips, open, close: () => setOpen(null), openFor: (k: string, here = "") => setOpen({ key: k, here }) };
}
