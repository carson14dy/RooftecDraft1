import { COUNT_KINDS, type CountKind, EDGE_KINDS, type EdgeKind, ordinaryMethodFor, parsePitchText, ROOF_SYSTEMS, type RoofSystem } from "@rooftec/domain";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

import { api, newKey } from "../../lib/api";
import { FormError, useFormKey, useSubmit } from "./bits";
import {
  type ChainView,
  COUNT_LABELS,
  EDGE_LABELS,
  type MeasuredSection,
  type MeasuredStructure,
  type MeasurementView,
  pitchLabelText,
  pitchText,
  sqFt,
  SYSTEM_LABELS,
  when,
} from "./view";

/**
 * Entry on the Measurements screen (T11, D1–D4). Every value is typed as text and sent as text, so nothing is
 * rounded on the way: the server refuses extra precision instead (QTY-4). A measured value is never overwritten:
 * Correct sends a new row naming the one it supersedes, Retract leaves the value unknown, and both need a reason.
 * Areas sit on a section; edges and counts on the structure, where a measured 0 is a value and a gap is unknown.
 */

const field = (form: HTMLFormElement, name: string): string => String(new FormData(form).get(name) ?? "").trim();
const checked = (form: HTMLFormElement, name: string): boolean => new FormData(form).get(name) === "on";

/**
 * Focus follows an inline form (review F28): into its first field when it opens, and back to the button that opened
 * it (data-opens) when it closes, instead of falling to the page when that button unmounts.
 */
function useInlineFocus(open: string | null) {
  const form = useRef<HTMLFormElement>(null);
  const trigger = useRef<HTMLDivElement>(null);
  const last = useRef(open);
  useEffect(() => {
    const previous = last.current;
    last.current = open;
    if (open !== null && open !== previous) {
      (form.current?.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea") ?? form.current?.querySelector<HTMLElement>("button"))?.focus();
    } else if (open === null && previous !== null) {
      const back = trigger.current?.querySelector<HTMLElement>(`[data-opens="${previous}"]`) ?? trigger.current?.querySelector<HTMLElement>("button");
      back?.focus();
    }
  }, [open]);
  return { form, trigger };
}

const STORIES = [1, 2, 3, 4, 5, 6] as const;
const LAYERS = [0, 1, 2, 3, 4, 5] as const;
/** A whole number from a fixed list of choices: a lookup, not a conversion. */
const pick = <T extends number>(list: readonly T[], value: string): T | null => list.find((n) => String(n) === value) ?? null;

// ---------- structures and sections ----------

export function AddStructureForm({ propertyId, onDone }: { propertyId: string; onDone: () => void }) {
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone);
  return (
    <form
      className="form"
      aria-label="Add a structure"
      onSubmit={run((f) => api("POST", `/api/properties/${propertyId}/structures`, { key, name: field(f, "name"), kind: field(f, "kind") }), renew)}
    >
      <div className="row2">
        <div className="field">
          <label htmlFor="new-structure-name">Structure name</label>
          <input className="input" id="new-structure-name" name="name" placeholder="e.g. House, Detached garage" required />
        </div>
        <div className="field">
          <label htmlFor="new-structure-kind">Kind</label>
          <select className="input" id="new-structure-kind" name="kind" defaultValue="house">
            <option value="house">House</option>
            <option value="detached_garage">Detached garage</option>
            <option value="other">Other</option>
          </select>
        </div>
      </div>
      <FormError error={error} />
      <div>
        <button className="btn primary" type="submit" disabled={busy}>
          Add structure
        </button>
      </div>
    </form>
  );
}

interface PitchDefaults {
  name?: string;
  exact?: string | null;
  low?: string | null;
  high?: string | null;
  highInclusive?: boolean | null;
  label?: "measured" | "entered" | null;
  stories?: number | null;
  layers?: number | null;
  system?: RoofSystem | null;
}

/** The section's name, pitch (exact or a range) with how it was taken, and its conditions (S30). */
function SectionFields({ idPrefix, defaults = {} }: { idPrefix: string; defaults?: PitchDefaults }) {
  const [ranged, setRanged] = useState(defaults.low != null);
  const id = (n: string) => `${idPrefix}-${n}`;
  return (
    <>
      <div className="field">
        <label htmlFor={id("name")}>Section name</label>
        <input className="input" id={id("name")} name="name" defaultValue={defaults.name ?? ""} placeholder="e.g. A · Main house, rear" required />
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor={id("pitch-kind")}>Pitch</label>
          <select className="input" id={id("pitch-kind")} value={ranged ? "range" : "exact"} onChange={(e) => setRanged(e.target.value === "range")}>
            <option value="exact">One pitch</option>
            <option value="range">A range</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={id("pitch-label")}>How it was taken</label>
          <select className="input" id={id("pitch-label")} name="pitchLabel" defaultValue={defaults.label ?? "measured"}>
            <option value="measured">Gauge on the roof (measured)</option>
            <option value="entered">Typed from a report (entered)</option>
          </select>
        </div>
      </div>
      {ranged ? (
        <div className="row2">
          <div className="field">
            <label htmlFor={id("low")}>From, rise per 12</label>
            <input className="input" id={id("low")} name="pitchLow" inputMode="decimal" defaultValue={defaults.low ?? ""} placeholder="e.g. 6.50" />
          </div>
          <div className="field">
            <label htmlFor={id("high")}>To, rise per 12</label>
            <input className="input" id={id("high")} name="pitchHigh" inputMode="decimal" defaultValue={defaults.high ?? ""} placeholder="e.g. 7.50" />
          </div>
          <label className="check">
            <input type="checkbox" name="pitchHighInclusive" defaultChecked={defaults.highInclusive ?? true} />
            Top of the range included
          </label>
        </div>
      ) : (
        <div className="field">
          <label htmlFor={id("pitch")}>Pitch, rise per 12</label>
          <input className="input" id={id("pitch")} name="pitch" inputMode="decimal" defaultValue={defaults.exact ?? ""} placeholder="e.g. 6.00 (blank if not known)" />
          <span className="hint">Up to 2 decimals; never rounded. Leave blank if not known: the pitch then stays unknown.</span>
        </div>
      )}
      <div className="row3">
        <div className="field">
          <label htmlFor={id("stories")}>Stories</label>
          <select className="input" id={id("stories")} name="stories" defaultValue={defaults.stories == null ? "" : String(defaults.stories)}>
            <option value="">Not recorded</option>
            {STORIES.map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={id("layers")}>Layers to tear off</label>
          <select className="input" id={id("layers")} name="layers" defaultValue={defaults.layers == null ? "" : String(defaults.layers)}>
            <option value="">Not recorded</option>
            {LAYERS.map((n) => (
              <option key={n} value={String(n)}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={id("system")}>Roof system</label>
          <select className="input" id={id("system")} name="system" defaultValue={defaults.system === undefined ? "asphalt_shingle" : (defaults.system ?? "")}>
            <option value="">Not recorded</option>
            {ROOF_SYSTEMS.map((s) => (
              <option key={s} value={s}>
                {SYSTEM_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}

/** The pitch part of a section body: an exact pitch or a range, its label and source; or no pitch at all. */
function pitchBody(f: HTMLFormElement): Record<string, unknown> {
  const label = field(f, "pitchLabel") === "entered" ? "entered" : "measured";
  const source = label === "measured" ? "gauge" : "report";
  if (f.elements.namedItem("pitchLow")) {
    const low = field(f, "pitchLow");
    const high = field(f, "pitchHigh");
    if (!low && !high) return { pitch: null };
    return { pitchLow: low, pitchHigh: high, pitchHighInclusive: checked(f, "pitchHighInclusive"), pitchLabel: label, pitchSource: source };
  }
  const pitch = field(f, "pitch");
  return pitch ? { pitch, pitchLabel: label, pitchSource: source } : { pitch: null };
}

function conditionsBody(f: HTMLFormElement) {
  const system = field(f, "system");
  return {
    stories: pick(STORIES, field(f, "stories")),
    layers: pick(LAYERS, field(f, "layers")),
    system: (ROOF_SYSTEMS as readonly string[]).includes(system) ? system : null,
  };
}

/** A new section on a structure; also on the property page, so it needs only the structure's id and name. */
export function AddSectionForm({ structure, onDone }: { structure: { id: string; name: string }; onDone: () => void }) {
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone);
  return (
    <form
      className="form"
      aria-label={`Add a section to ${structure.name}`}
      onSubmit={run((f) => {
        const pitch = pitchBody(f);
        return api("POST", `/api/structures/${structure.id}/sections`, {
          key,
          name: field(f, "name"),
          ...(pitch.pitch === null ? {} : pitch),
          ...conditionsBody(f),
        });
      }, renew)}
    >
      <SectionFields idPrefix={`add-${structure.id}`} />
      <FormError error={error} />
      <div>
        <button className="btn primary" type="submit" disabled={busy}>
          Add section
        </button>
      </div>
    </form>
  );
}

/** Whether the pitch inputs say something other than the section's pitch; "6" and "6.00" are the same rise. */
function pitchChanged(was: MeasuredSection, body: Record<string, unknown>): boolean {
  const same = (typed: unknown, stored: string) => {
    try {
      return parsePitchText(typed) === parsePitchText(stored);
    } catch {
      return false; // not a pitch: sent, so the server says why
    }
  };
  if (body.pitch === null) return was.pitch.kind !== "unknown";
  if (body.pitchLabel !== was.pitchLabel) return true;
  if ("pitch" in body) return !(was.pitch.kind === "exact" && same(body.pitch, was.pitch.rise));
  return !(
    was.pitch.kind === "range" &&
    same(body.pitchLow, was.pitch.low) &&
    same(body.pitchHigh, was.pitch.high) &&
    body.pitchHighInclusive === was.pitch.highInclusive
  );
}

/**
 * Only what the user changed from the values the form opened with. An unchanged pitch is not resent, so a rename
 * or a layers change keeps the pitch's source and time (review F6); and a save repeated after a conflict sends only
 * this user's changes against the current revision, keeping what another device changed (review F9).
 */
function sectionChanges(was: MeasuredSection, f: HTMLFormElement): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const name = field(f, "name");
  if (name !== was.name) out.name = name;
  const pitch = pitchBody(f);
  if (pitchChanged(was, pitch)) Object.assign(out, pitch);
  const c = conditionsBody(f);
  if (c.stories !== was.stories) out.stories = c.stories;
  if (c.layers !== was.layers) out.layers = c.layers;
  if (c.system !== was.system) out.system = c.system;
  return out;
}

function EditSectionForm({
  section,
  onDone,
  onCancel,
  onConflict,
  formRef,
}: {
  section: MeasuredSection;
  onDone: () => void;
  onCancel: () => void;
  onConflict: () => void;
  formRef: RefObject<HTMLFormElement | null>;
}) {
  const { error, busy, run } = useSubmit(onDone, onConflict);
  const [opened] = useState(section);
  return (
    <form
      ref={formRef}
      className="form inset"
      aria-label={`Edit ${section.name}`}
      onSubmit={run(async (f) => {
        const changes = sectionChanges(opened, f);
        if (Object.keys(changes).length) await api("PATCH", `/api/sections/${section.id}`, { revision: section.revision, ...changes });
      })}
    >
      <SectionFields
        idPrefix={`edit-${section.id}`}
        defaults={{
          name: section.name,
          exact: section.pitch.kind === "exact" ? section.pitch.rise : null,
          low: section.pitch.kind === "range" ? section.pitch.low : null,
          high: section.pitch.kind === "range" ? section.pitch.high : null,
          highInclusive: section.pitch.kind === "range" ? section.pitch.highInclusive : null,
          label: section.pitchLabel,
          stories: section.stories,
          layers: section.layers,
          system: section.system,
        }}
      />
      <FormError error={error} />
      <div className="actions-left">
        <button className="btn primary" type="submit" disabled={busy}>
          Save section
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ScopeForm({
  section,
  onDone,
  onCancel,
  onConflict,
  formRef,
}: {
  section: MeasuredSection;
  onDone: () => void;
  onCancel: () => void;
  onConflict: () => void;
  formRef: RefObject<HTMLFormElement | null>;
}) {
  const { error, busy, run } = useSubmit(onDone, onConflict);
  const leaving = !section.excluded;
  return (
    <form
      ref={formRef}
      className="form inset"
      aria-label={leaving ? `Leave ${section.name} out of scope` : `Bring ${section.name} back into scope`}
      onSubmit={run((f) =>
        api("PATCH", `/api/sections/${section.id}`, leaving ? { revision: section.revision, excluded: true, exclusionReason: field(f, "reason") } : { revision: section.revision, excluded: false }),
      )}
    >
      {leaving ? (
        <div className="field">
          <label htmlFor={`scope-${section.id}`}>Why it is not in this scope</label>
          <input className="input" id={`scope-${section.id}`} name="reason" required placeholder="e.g. Low-slope porch: membrane, not in this scope" />
          <span className="hint">Prints under Work not included.</span>
        </div>
      ) : (
        <p>It returns to the quote and the takeoff.</p>
      )}
      <FormError error={error} />
      <div className="actions-left">
        <button className="btn primary" type="submit" disabled={busy}>
          {leaving ? "Leave out of scope" : "Bring back into scope"}
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------- one measurement: its current value, Correct and Retract, or the first entry ----------

type Slot =
  | { kind: "roof_area"; sectionId: string }
  | { kind: "plan_area"; sectionId: string }
  | { kind: EdgeKind; structureId: string }
  | { kind: CountKind; structureId: string };

const isEdge = (k: string): k is EdgeKind => (EDGE_KINDS as readonly string[]).includes(k);

function slotTarget(slot: Slot): Record<string, string> {
  return "sectionId" in slot ? { sectionId: slot.sectionId } : { structureId: slot.structureId };
}

/** The value inputs for one kind. `prefix` keeps the ids apart; the roof area's method is the editor's state. */
function ValueInputs({ slot, prefix, head, method, onMethod }: { slot: Slot; prefix: string; head: MeasurementView | null; method: string; onMethod: (m: string) => void }) {
  const id = (n: string) => `${prefix}-${n}`;
  if (slot.kind === "roof_area") {
    return (
      <>
        <div className="row2">
          <div className="field">
            <label htmlFor={id("method")}>How</label>
            <select className="input" id={id("method")} name="method" value={method} onChange={(e) => onMethod(e.target.value)}>
              <option value="sloped_area_on_roof">Sloped area on the roof (measured)</option>
              <option value="typed_report_total">Typed report total (entered)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor={id("value")}>Roof area, sq ft</label>
            <input className="input" id={id("value")} name="value" inputMode="decimal" required placeholder="whole sq ft, e.g. 2500" />
          </div>
        </div>
        {method === "typed_report_total" ? (
          <label className="check">
            {/* A correction starts from the head's flag: unticked, a waste-inclusive total would price as net (review F2). */}
            <input type="checkbox" name="includesWaste" defaultChecked={head?.method === "typed_report_total" && head.includesWaste === true} />
            This total already includes waste
          </label>
        ) : null}
      </>
    );
  }
  if (slot.kind === "plan_area") {
    return (
      <div className="row2">
        <div className="field">
          <label htmlFor={id("value")}>Footprint, sq ft</label>
          <input className="input" id={id("value")} name="value" inputMode="decimal" required placeholder="up to 2 decimals, e.g. 1920.00" />
        </div>
        <div className="field">
          <label htmlFor={id("edge")}>Traced at</label>
          <select className="input" id={id("edge")} name="footprintEdge" defaultValue={head?.footprintEdge ?? "walls"}>
            <option value="walls">The walls (overhang left out)</option>
            <option value="drip_line">The drip line</option>
          </select>
        </div>
      </div>
    );
  }
  if (isEdge(slot.kind)) {
    return (
      <div className="row2">
        <div className="field">
          <label htmlFor={id("feet")}>{EDGE_LABELS[slot.kind]}, feet</label>
          <input className="input" id={id("feet")} name="feet" inputMode="numeric" required placeholder="feet" />
        </div>
        <div className="field">
          <label htmlFor={id("inches")}>Inches</label>
          <input className="input" id={id("inches")} name="inches" inputMode="numeric" placeholder="0 to 11" />
        </div>
      </div>
    );
  }
  return (
    <div className="field">
      <label htmlFor={id("count")}>{COUNT_LABELS[slot.kind as CountKind]}, count</label>
      <input className="input" id={id("count")} name="count" inputMode="numeric" required placeholder="whole number" />
    </div>
  );
}

/** The body's value for one kind, read from the form as text. */
function valueBody(slot: Slot, f: HTMLFormElement, fallbackMethod: string | null): Record<string, unknown> {
  if (slot.kind === "roof_area") {
    const method = field(f, "method") || "sloped_area_on_roof";
    return { value: field(f, "value"), method, ...(method === "typed_report_total" && checked(f, "includesWaste") ? { includesWaste: true } : {}) };
  }
  if (slot.kind === "plan_area") return { value: field(f, "value"), method: "footprint", footprintEdge: field(f, "footprintEdge") };
  if (isEdge(slot.kind)) {
    const inches = field(f, "inches");
    return { edge: { feet: field(f, "feet"), ...(inches ? { inches } : {}) }, method: fallbackMethod ?? "tape" };
  }
  return { count: field(f, "count"), method: fallbackMethod ?? "count" };
}

/** A stored value as text: areas grouped ("2,500 sq ft"), edges in feet and inches, counts as typed. */
function shown(h: MeasurementView): string {
  if ((h.kind === "roof_area" || h.kind === "plan_area") && h.value !== null) return sqFt(h.value);
  return h.display;
}

function headLine(h: MeasurementView): string {
  const how =
    h.method === "typed_report_total"
      ? `typed report total (entered)${h.includesWaste ? ", includes waste" : ""}`
      : h.method === "studio_model_total"
        ? "studio model total (measured)"
        : h.method === "footprint"
          ? `footprint at the ${h.footprintEdge === "drip_line" ? "drip line" : "walls"} (measured)`
          : h.method === "sloped_area_on_roof"
            ? "sloped on the roof (measured)"
            : `${h.method} (measured)`;
  return `${how} · ${h.source} · ${when(h.measuredAt)}${h.recordedByName ? ` by ${h.recordedByName}` : ""}`;
}

function SlotEditor({
  projectId,
  slot,
  chain,
  title,
  subject,
  defaultSource,
  onDone,
}: {
  projectId: string;
  slot: Slot;
  chain: ChainView;
  title: string;
  /** The section or structure it belongs to, so each button's name is unique on the page (review F28). */
  subject: string;
  defaultSource: string;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"view" | "correct" | "retract" | "add">("view");
  const [key, renew] = useFormKey();
  // A 409 reloads the screen with the form left open: the next save supersedes the current head (review F9).
  const { error, busy, run } = useSubmit(onDone, onDone);
  const head = chain.current.known ? chain.current.value : null;
  // A confirmed studio line is corrected or retracted as the kind's ordinary measured method: the route takes no other (studio_model_total is written only by the studio's confirm).
  const sendMethod = ordinaryMethodFor(slot.kind, head?.method ?? null);
  const firstMethod = () => (head ? sendMethod : slot.kind === "roof_area" ? "sloped_area_on_roof" : "footprint");
  const [method, setMethod] = useState<string>(firstMethod);
  const focus = useInlineFocus(mode === "view" ? null : mode);
  const prefix = `${"sectionId" in slot ? slot.sectionId : slot.structureId}-${slot.kind}`;
  const open = (next: "correct" | "retract" | "add") => {
    setMethod(firstMethod());
    setMode(next);
  };
  const close = () => {
    renew();
    setMode("view");
  };
  // A typed report total comes from a report, so its source is typed, never "Measured on the roof" (review F22).
  const sourceFor = (m: string) => (head && head.method === m ? head.source : m === "typed_report_total" ? "" : defaultSource);
  const on = `${title} on ${subject}`;

  const sendCorrect = run(
    (f) =>
      api("POST", `/api/projects/${projectId}/measurements`, {
        key,
        kind: slot.kind,
        ...slotTarget(slot),
        ...valueBody(slot, f, head ? sendMethod : null),
        source: field(f, "source"),
        ...(chain.headId ? { supersedes: chain.headId, reason: field(f, "reason") } : {}),
      }),
    close,
  );
  const sendRetract = run(
    (f) =>
      api("POST", `/api/projects/${projectId}/measurements`, {
        key,
        kind: slot.kind,
        ...slotTarget(slot),
        method: ordinaryMethodFor(slot.kind, head?.method ?? null),
        source: head?.source ?? defaultSource,
        retract: true,
        supersedes: chain.headId,
        reason: field(f, "reason"),
      }),
    close,
  );

  return (
    <div className="slot" data-slot={slot.kind}>
      <div className="slot-head">
        <div>
          <b>{title}</b>
          {head ? (
            <>
              <span className="slot-value">{shown(head)}</span>
              <span className="sub">
                {headLine(head)}
                {chain.versions > 1 ? ` · version ${chain.versions}` : ""}
              </span>
            </>
          ) : (
            <>
              <span className="unknown">unknown</span>
              <span className="why">{chain.current.known ? "" : chain.current.reason}</span>
            </>
          )}
        </div>
        {mode === "view" ? (
          // The first button stays one element as it turns from Enter into Correct, so focus survives the reload.
          <div className="actions-left" ref={focus.trigger}>
            {chain.headId === null || !head ? (
              <button key="primary" className="btn" type="button" data-opens={chain.headId ? "correct" : "add"} onClick={() => open(chain.headId ? "correct" : "add")} aria-label={`${chain.headId ? "Enter again" : "Enter"} ${on}`}>
                {chain.headId ? "Enter again" : "Enter"}
              </button>
            ) : (
              <button key="primary" className="btn" type="button" data-opens="correct" onClick={() => open("correct")} aria-label={`Correct ${on}`}>
                Correct
              </button>
            )}
            {chain.headId !== null && head ? (
              <button key="retract" className="btn" type="button" data-opens="retract" onClick={() => open("retract")} aria-label={`Retract ${on}`}>
                Retract
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {mode === "add" || mode === "correct" ? (
        <form ref={focus.form} className="form inset" aria-label={`${mode === "add" ? "Enter" : "Correct"} ${on}`} onSubmit={sendCorrect}>
          {mode === "correct" && head ? <p className="muted">Was {shown(head)}. The earlier value stays on file.</p> : null}
          <ValueInputs slot={slot} prefix={`${prefix}-v`} head={head} method={method} onMethod={setMethod} />
          <div className={chain.headId ? "row2" : undefined}>
            <div className="field">
              <label htmlFor={`${prefix}-source`}>Source</label>
              <input
                key={`source-${method}`}
                className="input"
                id={`${prefix}-source`}
                name="source"
                defaultValue={sourceFor(method)}
                placeholder={method === "typed_report_total" ? "e.g. Hover report, page 2" : undefined}
                required
              />
            </div>
            {chain.headId ? (
              <div className="field">
                <label htmlFor={`${prefix}-reason`}>Why it changes</label>
                <input className="input" id={`${prefix}-reason`} name="reason" required placeholder="e.g. re-measured the rake" />
              </div>
            ) : null}
          </div>
          <FormError error={error} />
          <div className="actions-left">
            <button className="btn primary" type="submit" disabled={busy}>
              {mode === "add" ? "Save" : "Save correction"}
            </button>
            <button className="btn" type="button" onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      {mode === "retract" ? (
        <form ref={focus.form} className="form inset" aria-label={`Retract ${on}`} onSubmit={sendRetract}>
          <p className="muted">The value becomes unknown, not 0. The earlier value stays on file.</p>
          <div className="field">
            <label htmlFor={`${prefix}-retract-reason`}>Why it is retracted</label>
            <input className="input" id={`${prefix}-retract-reason`} name="reason" required />
          </div>
          <FormError error={error} />
          <div className="actions-left">
            <button className="btn primary" type="submit" disabled={busy}>
              Retract
            </button>
            <button className="btn" type="button" onClick={close}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

// ---------- edges and counts for a structure, entered together ----------

function EdgesAndCounts({ projectId, structure, onDone }: { projectId: string; structure: MeasuredStructure; onDone: () => void }) {
  // One key per edge or count, kept until the whole batch saves: a retry replays a kind that already saved (200,
  // the same row) instead of making a duplicate or failing as already measured (review F8).
  const [keys] = useState(() => new Map<string, string>());
  const { error, busy, run } = useSubmit(onDone, onDone);
  const missing = [...EDGE_KINDS, ...COUNT_KINDS].filter((k) => {
    const chain = isEdge(k) ? structure.edges[k] : structure.counts[k as CountKind];
    return chain.headId === null;
  });
  const keyFor = (kind: string) => {
    if (!keys.has(kind)) keys.set(kind, newKey());
    return keys.get(kind)!;
  };
  const prefix = `ec-${structure.id}`;
  return (
    <div className="stack tight">
      <h3 className="sub-head">Edges and counts on {structure.name}</h3>
      <p className="hint">Whole structure, in feet and inches. Enter 0 where there is none: a blank stays unknown.</p>
      <div className="slots">
        {EDGE_KINDS.map((k) =>
          structure.edges[k].headId ? (
            <SlotEditor key={k} projectId={projectId} slot={{ kind: k, structureId: structure.id }} chain={structure.edges[k]} title={EDGE_LABELS[k]} subject={structure.name} defaultSource="Tape on the roof" onDone={onDone} />
          ) : null,
        )}
        {COUNT_KINDS.map((k) =>
          structure.counts[k].headId ? (
            <SlotEditor key={k} projectId={projectId} slot={{ kind: k, structureId: structure.id }} chain={structure.counts[k]} title={COUNT_LABELS[k]} subject={structure.name} defaultSource="Counted on the roof" onDone={onDone} />
          ) : null,
        )}
      </div>
      {missing.length ? (
        <form
          className="form inset"
          aria-label={`Edges and counts on ${structure.name}`}
          onSubmit={run(async (f) => {
            const typed = field(f, "how") === "typed";
            const source = field(f, "source");
            let sent = 0;
            try {
              for (const k of missing) {
                const body: Record<string, unknown> = { kind: k, structureId: structure.id, source, key: keyFor(k) };
                if (isEdge(k)) {
                  const feet = field(f, `${k}-feet`);
                  const inches = field(f, `${k}-inches`);
                  if (!feet && !inches) continue;
                  body.edge = { feet: feet || "0", ...(inches ? { inches } : {}) };
                  body.method = typed ? "typed_report_total" : "tape";
                } else {
                  const count = field(f, k);
                  if (!count) continue;
                  body.count = count;
                  body.method = typed ? "typed_report_total" : "count";
                }
                await api("POST", `/api/projects/${projectId}/measurements`, body);
                sent += 1;
              }
            } catch (err) {
              // The kinds that saved leave this form on the reload; the one that failed keeps what was typed.
              if (sent > 0) onDone();
              throw err;
            }
            if (sent === 0) throw new Error("Type at least one edge or count, or 0 where there is none.");
            keys.clear();
          })}
        >
          <div className="row2">
            <div className="field">
              <label htmlFor={`${prefix}-how`}>How</label>
              <select className="input" id={`${prefix}-how`} name="how" defaultValue="roof">
                <option value="roof">Tape and count on the roof (measured)</option>
                <option value="typed">Typed from a report (entered)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${prefix}-source`}>Source</label>
              <input className="input" id={`${prefix}-source`} name="source" defaultValue="Tape and count on the roof" required />
            </div>
          </div>
          <div className="edge-grid">
            {missing.map((k) =>
              isEdge(k) ? (
                <fieldset key={k} className="edge-row">
                  <legend>{EDGE_LABELS[k]}</legend>
                  <input className="input" name={`${k}-feet`} inputMode="numeric" aria-label={`${EDGE_LABELS[k]}, feet`} placeholder="ft" />
                  <input className="input" name={`${k}-inches`} inputMode="numeric" aria-label={`${EDGE_LABELS[k]}, inches`} placeholder="in" />
                </fieldset>
              ) : (
                <fieldset key={k} className="edge-row">
                  <legend>{COUNT_LABELS[k as CountKind]}</legend>
                  <input className="input" name={k} inputMode="numeric" aria-label={`${COUNT_LABELS[k as CountKind]}, count`} placeholder="count" />
                </fieldset>
              ),
            )}
          </div>
          <FormError error={error} />
          <div>
            <button className="btn primary" type="submit" disabled={busy}>
              Save edges and counts
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

// ---------- one structure: its sections' areas, its edges and counts, and a new section ----------

function SectionCard({ projectId, section, onDone }: { projectId: string; section: MeasuredSection; onDone: () => void }) {
  const [open, setOpen] = useState<"edit" | "scope" | null>(null);
  const focus = useInlineFocus(open);
  const done = () => {
    setOpen(null);
    onDone();
  };
  const conditions = [
    section.stories === null ? "stories not recorded" : `${section.stories} ${section.stories === 1 ? "story" : "stories"}`,
    section.layers === null ? "layers not recorded" : `${section.layers} ${section.layers === 1 ? "layer" : "layers"}`,
    section.system === null ? "system not recorded" : SYSTEM_LABELS[section.system],
  ].join(" · ");
  return (
    <article className={`section-card${section.excluded ? " excluded" : ""}`} data-section={section.name}>
      <header className="slot-head">
        <div>
          <h3 className="sub-head">{section.name}</h3>
          <span className="sub">
            {pitchText(section.pitch)}
            {section.pitchLabel ? `, ${pitchLabelText(section.pitchLabel, section.pitchSource)}` : ""} · {conditions}
          </span>
          {section.excluded ? <span className="sub">Not in this scope: {section.exclusionReason}</span> : null}
        </div>
        {open === null ? (
          <div className="actions-left" ref={focus.trigger}>
            <button className="btn" type="button" data-opens="edit" onClick={() => setOpen("edit")} aria-label={`Edit ${section.name}`}>
              Edit
            </button>
            <button
              className="btn"
              type="button"
              data-opens="scope"
              onClick={() => setOpen("scope")}
              aria-label={section.excluded ? `Bring ${section.name} back into scope` : `Leave ${section.name} out of scope`}
            >
              {section.excluded ? "Bring back into scope" : "Leave out of scope"}
            </button>
          </div>
        ) : null}
      </header>
      {open === "edit" ? <EditSectionForm section={section} onDone={done} onCancel={() => setOpen(null)} onConflict={onDone} formRef={focus.form} /> : null}
      {open === "scope" ? <ScopeForm section={section} onDone={done} onCancel={() => setOpen(null)} onConflict={onDone} formRef={focus.form} /> : null}
      <div className="slots">
        <SlotEditor projectId={projectId} slot={{ kind: "roof_area", sectionId: section.id }} chain={section.roofArea} title="Roof area (sloped)" subject={section.name} defaultSource="Measured on the roof" onDone={onDone} />
        <SlotEditor projectId={projectId} slot={{ kind: "plan_area", sectionId: section.id }} chain={section.planArea} title="Footprint" subject={section.name} defaultSource="Tape around the footprint" onDone={onDone} />
      </div>
    </article>
  );
}

export function StructureEntry({ projectId, structure, onDone, children }: { projectId: string; structure: MeasuredStructure; onDone: () => void; children?: ReactNode }) {
  return (
    <section className="panel" aria-labelledby={`structure-${structure.id}`} data-structure={structure.name}>
      <header>
        <div>
          <h2 id={`structure-${structure.id}`}>{structure.name}</h2>
          <p>
            {structure.kind === "detached_garage" ? "Detached garage" : structure.kind === "house" ? "House" : "Other structure"} · {structure.sections.length}{" "}
            {structure.sections.length === 1 ? "section" : "sections"}
          </p>
        </div>
      </header>
      <div className="stack">
        {structure.sections.map((s) => (
          <SectionCard key={s.id} projectId={projectId} section={s} onDone={onDone} />
        ))}
        <details className="fold add-fold">
          <summary>
            <span className="btn-like">+ Add a section to {structure.name}</span>
          </summary>
          <AddSectionForm structure={structure} onDone={onDone} />
        </details>
        <EdgesAndCounts projectId={projectId} structure={structure} onDone={onDone} />
        {children}
      </div>
    </section>
  );
}
