// A21: a note save as the page goes uses fetch keepalive only while its body fits the browser's 64 KB keepalive limit.
import { describe, expect, it } from "vitest";

import { KEEPALIVE_MAX_BYTES, keepaliveFits } from "../../app/pages/tools/values";

describe("keepaliveFits", () => {
  it("is never used for a save that is not the page-going kind", () => {
    expect(keepaliveFits(false, { body: "x", revision: 1 })).toBe(false);
  });
  it("is used for a small body", () => {
    expect(keepaliveFits(true, { body: "short note", revision: 3 })).toBe(true);
  });
  it("is not used once the JSON body reaches the limit", () => {
    const under = KEEPALIVE_MAX_BYTES - JSON.stringify({ body: "", revision: 1 }).length - 1;
    expect(keepaliveFits(true, { body: "a".repeat(under), revision: 1 })).toBe(true);
    expect(keepaliveFits(true, { body: "a".repeat(under + 1), revision: 1 })).toBe(false);
  });
  it("counts UTF-8 bytes, not characters", () => {
    // 25,000 characters, 75,000 bytes
    expect(keepaliveFits(true, { body: "€".repeat(25_000), revision: 1 })).toBe(false);
    expect(keepaliveFits(true, { body: "€".repeat(15_000), revision: 1 })).toBe(true);
  });
});
