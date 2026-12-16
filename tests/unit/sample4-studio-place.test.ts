import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { placeHint } from "../../app/lib/studio-place";

// Sample 4 walk (2026-12-15): the first Roof Layer Studio import on a job with no structure answered "Choose the structure these
// lines belong to first." over an empty Structure list, with no way on. The form now says where to add one and links there.
const house = { id: "s1", name: "House", sections: [{ id: "c1", name: "Main roof" }] };
const garage = { id: "s2", name: "Garage", sections: [] };

describe("the studio import's place hint", () => {
  it("says to add a structure on the Measure tab when the job has none", () => {
    expect(placeHint([], "", true)).toBe("This job has no structure yet. Add a structure and its section on the Measure tab, then confirm these lines here.");
    expect(placeHint([], "", false)).toContain("no structure yet");
  });

  it("says to add a section when the chosen structure has none and the roof area needs one", () => {
    expect(placeHint([house, garage], "s2", true)).toBe("This structure has no section yet. Add the section for the roof area on the Measure tab.");
    expect(placeHint([house, garage], "s2", false)).toBeNull();
  });

  it("claims nothing when the structures could not be read, or when there is a place", () => {
    expect(placeHint(null, "", true)).toBeNull();
    expect(placeHint([house], "", true)).toBeNull();
    expect(placeHint([house], "s1", true)).toBeNull();
  });

  it("is drawn with a link to the Measure tab", () => {
    const src = readFileSync(new URL("../../app/routes/project-studio-import.tsx", import.meta.url), "utf8");
    expect(src).toContain('data-testid="studio-place-hint"');
    expect(src).toMatch(/\{hint\} <Link to=\{`\/projects\/\$\{projectId\}\/measure`\}>Open the Measure tab<\/Link>/);
    expect(src).toContain(".catch(() => setStructures(null));");
  });
});
