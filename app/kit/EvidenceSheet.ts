// K7, the evidence sheet (A6): recording that a signed copy came back. The person chooses the signed file (a PDF,
// JPEG or PNG of 50 MB or less, of the same version when its name says one), how it came back and when; Save records
// it once. Nothing is recorded without all three. Ported from the shell template's kit (kitEvOpen, kitEvFile and
// kitEvSave) as behaviour only; the markup is the kit block's (`#kit-k-K7`).
import { useState } from "react";

import { useOncePerTap } from "./OncePerTap";
import { firstBad } from "./ReasonDialog";

/** What the opener names: what came back, the version it must match (null when none), the choices and the button. */
export interface EvidenceAsk {
  what: string;
  version?: number | null;
  came?: string[];
  confirm?: string;
}

/** How a signed copy can come back, when the opener names none. */
export const CAME_BACK = ["Signed PDF returned", "Photo of the signed form", "Paper signed in person"];

/** The largest file accepted, in MB. */
export const EVIDENCE_MAX_MB = 50;

/** The chosen file as the sheet shows it. */
export interface EvidenceFile {
  name: string;
  sizeText: string;
}

/** A chosen file: its meta, or the reason it is refused (wrong type, too large, another version's file). */
export function evidenceFile(f: { name: string; type: string; size: number }, version?: number | null): { file: EvidenceFile | null; error: string } {
  const okType = /^(application\/pdf|image\/jpeg|image\/png)$/.test(f.type) || /\.(pdf|jpe?g|png)$/i.test(f.name);
  const vm = /\bv(\d+)\b/i.exec(f.name);
  const mb = f.size / 1048576;
  let error = "";
  if (!okType) error = "This file type is not accepted.";
  else if (mb > EVIDENCE_MAX_MB) error = "This file is larger than 50 MB.";
  else if (version && vm && Number(vm[1]) !== Number(version)) error = "This file does not match this version.";
  const meta = { name: f.name, sizeText: mb >= 1 ? mb.toFixed(1) + " MB" : Math.max(1, Math.round(f.size / 1024)) + " KB" };
  return { file: error ? null : meta, error };
}

/** The fields Save reads. */
export interface EvidenceFields {
  file?: EvidenceFile | null;
  came?: string;
  when?: string;
}

/** The errors that stop Save: no accepted file, no way it came back, no date and time. Empty when it may be recorded. */
export function evidenceErrors(f: EvidenceFields, fileError?: string): { file?: string; came?: string; when?: string } {
  const errs: { file?: string; came?: string; when?: string } = {};
  if (!f.file) errs.file = fileError || "Choose the signed file first.";
  if (!f.came) errs.came = "Choose how it came back.";
  if (!/\d/.test(String(f.when || ""))) errs.when = "Enter the date and time, like Nov 14, 10:12 am.";
  return errs;
}

/** The sheet's values (`kitEvW`). */
export function evidenceView(ask: EvidenceAsk | null, f: EvidenceFields, askOpen: boolean) {
  const ev = ask ?? { what: "", version: null, confirm: "Save" };
  const file = f.file || null;
  return {
    what: ev.what,
    confirm: ev.confirm || "Save",
    fileName: file ? file.name + " · " + file.sizeText : "No file chosen",
    hasFile: !!file,
    ask: askOpen,
    came: (ev.came || CAME_BACK).map((v) => ({ v })),
  };
}

/**
 * The sheet for a React screen: choose a file, set how and when, and save() records it once when nothing stops it. As
 * in the design, a refused file says why at once (the file's error is in `errors` from choose(), which also returns
 * it), and setting a field clears that field's error. `focus` names the first bad field in the sheet's order ("file",
 * "came", "when"), or null: the screen moves focus there after a refused Save.
 */
export function useEvidence(ask: EvidenceAsk, done: (r: Required<Pick<EvidenceFields, "came" | "when">> & { file: EvidenceFile }) => unknown) {
  const [f, setF] = useState<EvidenceFields>({ file: null, came: "", when: "" });
  const [errs, setErrs] = useState<ReturnType<typeof evidenceErrors>>({});
  const [busy, press] = useOncePerTap();
  const drop = (k: "file" | "came" | "when") =>
    setErrs((e) => {
      const { [k]: _gone, ...rest } = e;
      return rest;
    });
  return {
    fields: f,
    errors: errs,
    focus: firstBad(errs, ["file", "came", "when"]),
    busy,
    choose: (file: { name: string; type: string; size: number }): string => {
      const r = evidenceFile(file, ask.version);
      setF((o) => ({ ...o, file: r.file }));
      if (r.error) setErrs((e) => ({ ...e, file: r.error }));
      else drop("file");
      return r.error;
    },
    set: (k: "came" | "when", v: string) => {
      setF((o) => ({ ...o, [k]: v }));
      drop(k);
    },
    save: () => {
      const e = evidenceErrors(f, errs.file);
      setErrs(e);
      if (Object.keys(e).length || !f.file) return false;
      const rec = { file: f.file, came: f.came || "", when: f.when || "" };
      return press(() => done(rec));
    },
  };
}
