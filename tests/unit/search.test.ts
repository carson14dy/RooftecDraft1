import { describe, expect, it } from "vitest";

import { parseGroups, parseQuery, SEARCH_KEYS } from "../../server/search";

describe("A20b: search query parsing", () => {
  it("reads P-number forms as a job number", () => {
    for (const q of ["P-1045", "p1045", "p-1045", "P 1045", "1045", " 1045 "]) expect(parseQuery(q).jobNumber, q).toBe(1045);
  });
  it("leaves other text without a job number", () => {
    for (const q of ["Lindell", "12 Main St", "P-", "p1045x"]) expect(parseQuery(q).jobNumber, q).toBeNull();
  });
  it("answers nothing under two characters after trimming", () => {
    for (const q of ["", " ", "a", "  a  ", undefined, 5, ["ab"]]) expect(parseQuery(q).text, String(q)).toBe("");
    expect(parseQuery(" ab ").text).toBe("ab");
  });
  it("normalizes addresses like the property match", () => {
    expect(parseQuery("123 main street").normalized).toBe("123 MAIN ST");
    expect(parseQuery("123 Main St.").normalized).toBe(parseQuery("123 MAIN STREET").normalized);
  });
  it("keeps the fixed group order and honours in=", () => {
    expect(parseGroups(undefined)).toEqual([...SEARCH_KEYS]);
    expect(parseGroups("documents,jobs")).toEqual(["jobs", "documents"]);
    expect(parseGroups("nonsense")).toEqual([]);
  });
});
