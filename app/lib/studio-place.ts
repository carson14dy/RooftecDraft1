// The Roof Layer Studio import page's place hint (app/routes/project-studio-import.tsx), kept apart so it can be tested without the page.

/** A structure on the job as the measurements read lists it, with its sections. */
export interface PlaceStructure {
  id: string;
  name: string;
  sections: { id: string; name: string }[];
}

/**
 * What the confirm form says when the job has nowhere to put the lines yet (sample 4 walk, 2026-12-15: a first import on a job with no
 * structure answered "Choose the structure these lines belong to first." over an empty list, with no way on). `null`: the structures
 * could not be read, so nothing is claimed.
 */
export function placeHint(structures: PlaceStructure[] | null, structureId: string, needsSection: boolean): string | null {
  if (structures === null) return null;
  if (structures.length === 0) return "This job has no structure yet. Add a structure and its section on the Measure tab, then confirm these lines here.";
  const chosen = structures.find((s) => s.id === structureId);
  if (chosen && chosen.sections.length === 0 && needsSection) return "This structure has no section yet. Add the section for the roof area on the Measure tab.";
  return null;
}

