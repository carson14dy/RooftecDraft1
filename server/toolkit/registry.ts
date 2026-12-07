/**
 * The toolkit's runtime registry (TK0, 2026-11-25; docs/plan/toolkit.md). One list of the outside services the app
 * calls, kept in toolkit/sources.json, so every part of the app answers "which source, in what order, with what
 * credit, and what happens when it is down" from the same place.
 *
 * Pure: it reads the bundled JSON and nothing else. It never calls a service, never starts a refresh on its own, and
 * never stores anything (a person starts every import and refresh: CLAUDE.md, Public data). Health checks, when they
 * come (TK1), take a person's press, and their answers are passed in as plain data.
 */

import data from "../../toolkit/sources.json";

export const SOURCE_STATUSES = ["in_use", "planned"] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];
export const RUNS_IN = ["browser", "server"] as const;

export interface CodeRef {
  module: string;
  export?: string;
  json_path?: string;
  args?: unknown[];
}

export interface Source {
  id: string;
  name: string;
  kind: string;
  /** Lower runs first among a kind's sources. */
  order: number;
  status: SourceStatus;
  runs_in: (typeof RUNS_IN)[number];
  endpoint: string | null;
  code: CodeRef | null;
  fields: string[] | string | null;
  fields_code?: CodeRef;
  credit: string;
  credit_code?: CodeRef;
  licence: string;
  cost: string;
  account: string;
  refresh: string;
  stores: string;
  if_down: string;
  health: string | null;
  /** The DYT Brain tool note this source is written up in. */
  brain_note: string;
  used_by: string[];
}

export interface Registry {
  version: number;
  kinds: Record<string, string>;
  sources: Source[];
}

/** Every problem with a sources file, in words; empty when it is sound. */
export function validateSources(reg: Registry): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  const orders = new Map<string, Set<number>>();
  for (const s of reg.sources) {
    const at = `source ${s.id || "(no id)"}`;
    if (!/^[a-z0-9-]+$/.test(s.id)) problems.push(`${at}: the id is lower case letters, digits and dashes only`);
    if (ids.has(s.id)) problems.push(`${at}: the id is used twice`);
    ids.add(s.id);
    if (!(s.kind in reg.kinds)) problems.push(`${at}: kind "${s.kind}" is not one of the listed kinds`);
    if (!SOURCE_STATUSES.includes(s.status)) problems.push(`${at}: status is in_use or planned`);
    if (!RUNS_IN.includes(s.runs_in)) problems.push(`${at}: runs_in is browser or server`);
    if (!Number.isInteger(s.order) || s.order < 1) problems.push(`${at}: order is a whole number from 1`);
    const used = orders.get(s.kind) ?? new Set<number>();
    if (used.has(s.order)) problems.push(`${at}: another ${s.kind} source has order ${s.order}`);
    used.add(s.order);
    orders.set(s.kind, used);
    if (s.status === "in_use" && !s.endpoint) problems.push(`${at}: a source in use names its endpoint`);
    if (s.status === "in_use" && !s.code) problems.push(`${at}: a source in use names the code that calls it`);
    if (s.endpoint && !s.endpoint.startsWith("https://")) problems.push(`${at}: the endpoint is https`);
    if (!s.credit.trim()) problems.push(`${at}: every source carries its credit line`);
    if (!s.brain_note.trim()) problems.push(`${at}: every source links its DYT Brain note`);
    if (/\*/.test(String(s.fields))) problems.push(`${at}: named fields only, never * (CLAUDE.md, Public data)`);
    if (/timer|every \d+ ?(min|hour|day)/i.test(s.refresh) && !/never on a timer/i.test(s.refresh)) {
      problems.push(`${at}: a refresh is started by a person or by a view, never on a timer`);
    }
  }
  return problems;
}

export const REGISTRY: Registry = data as Registry;

/** The sources of one kind, in the order the app tries them. Planned sources only when asked. */
export function sourcesFor(kind: string, opts: { planned?: boolean; registry?: Registry } = {}): Source[] {
  const reg = opts.registry ?? REGISTRY;
  return reg.sources
    .filter((s) => s.kind === kind && (opts.planned || s.status === "in_use"))
    .sort((a, b) => a.order - b.order);
}

export function sourceById(id: string, registry: Registry = REGISTRY): Source | undefined {
  return registry.sources.find((s) => s.id === id);
}

/**
 * The first source of a kind that is up, given what is known about each (true up, false down, undefined not
 * checked). A source not checked counts as up, so the app tries it as it does today; null means none is left and the
 * screen falls back to its own manual path (a typed pin, the property list), as each source's if_down says.
 */
export function chooseSource(kind: string, up: Record<string, boolean | undefined> = {}, registry: Registry = REGISTRY): Source | null {
  return sourcesFor(kind, { registry }).find((s) => up[s.id] !== false) ?? null;
}

/** The credit lines for the sources shown, once each, in registry order: what the map's credits area lists. */
export function creditsFor(ids: readonly string[], registry: Registry = REGISTRY): string[] {
  const want = new Set(ids);
  const lines: string[] = [];
  for (const s of registry.sources) if (want.has(s.id) && !lines.includes(s.credit)) lines.push(s.credit);
  return lines;
}
