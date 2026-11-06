// Test helper: reads golden fixtures and turns their synthetic sections and structures into engine input.
import { existsSync, readFileSync } from "node:fs";

import {
  COUNT_KINDS,
  type CountKind,
  type DraftSectionInput,
  type DraftStructureInput,
  EDGE_KINDS,
  type EdgeKind,
  type FootprintEdge,
  type Pitch,
  type RoofSystem,
  type StructureKind,
  entered,
  measured,
  parseAreaSqFt,
  parseCount,
} from "../src";

const url = (name: string) => new URL(`../../../fixtures/golden/${name}`, import.meta.url);

export function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(url(name), "utf8")) as T;
}

export const fixtureExists = (name: string): boolean => existsSync(url(name));

export type FixturePitch = string | { low: string; high: string; highInclusive: boolean } | null;

export interface FixtureSection {
  id: string;
  structureId: string;
  name: string;
  system: RoofSystem | null;
  stories: number | null;
  layers: number | null;
  pitch: FixturePitch;
  roofSqFt?: string;
  roofLabel?: "measured" | "entered";
  roofIncludesWaste?: boolean;
  plan?: { sqFt: string; edge?: FootprintEdge };
  excluded?: string;
}

export interface FixtureStructure {
  id: string;
  name: string;
  kind: StructureKind;
  edges?: Partial<Record<EdgeKind, string>>;
  counts?: Partial<Record<CountKind, string>>;
}

export const AT = "2026-11-06T15:00:00Z";

export function toPitch(p: FixturePitch): Pitch | null {
  if (p === null) return null;
  return typeof p === "string" ? { kind: "exact", rise: p } : { kind: "range", ...p };
}

export function sectionInput(f: FixtureSection): DraftSectionInput {
  const pitch = toPitch(f.pitch);
  const roofSqFt = f.roofSqFt === undefined ? null : parseAreaSqFt(f.roofSqFt, { whole: true }) / 100n;
  const roof =
    roofSqFt === null
      ? null
      : f.roofLabel === "entered"
        ? entered(roofSqFt, "synthetic report total", AT)
        : measured(roofSqFt, "synthetic tape on the roof", AT);
  const ids = [...(f.roofSqFt === undefined ? [] : [`${f.id}:roof_area`]), ...(f.plan === undefined ? [] : [`${f.id}:plan_area`])];
  return {
    id: f.id,
    structureId: f.structureId,
    name: f.name,
    excluded: f.excluded === undefined ? null : { reason: f.excluded },
    system: f.system,
    stories: f.stories,
    layers: f.layers,
    pitch: pitch === null ? null : measured(pitch, "synthetic pitch gauge", AT),
    roof,
    plan: f.plan === undefined ? null : measured({ kind: "plan" as const, sqFt: f.plan.sqFt, ...(f.plan.edge ? { edge: f.plan.edge } : {}) }, "synthetic footprint", AT),
    draft: null,
    measurementIds: ids,
    ...(f.roofIncludesWaste ? { roofIncludesWaste: true } : {}),
  };
}

export function structureInput(f: FixtureStructure): DraftStructureInput {
  const edges = Object.fromEntries(
    EDGE_KINDS.map((k) => [k, f.edges?.[k] === undefined ? null : measured(parseCount(f.edges[k]), "synthetic tape", AT)]),
  ) as DraftStructureInput["edges"];
  const counts = Object.fromEntries(
    COUNT_KINDS.map((k) => [k, f.counts?.[k] === undefined ? null : measured(parseCount(f.counts[k]), "synthetic count", AT)]),
  ) as DraftStructureInput["counts"];
  const measurementIds: Partial<Record<EdgeKind | CountKind, string>> = {};
  for (const k of [...EDGE_KINDS, ...COUNT_KINDS]) {
    const present = (EDGE_KINDS as readonly string[]).includes(k) ? f.edges?.[k as EdgeKind] : f.counts?.[k as CountKind];
    if (present !== undefined) measurementIds[k] = `${f.id}:${k}`;
  }
  return { id: f.id, name: f.name, kind: f.kind, edges, counts, measurementIds };
}
