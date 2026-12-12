import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// T14 review F23 (phone table labels, css part), kept in A34d2 ticket 2: app/styles/old/payments.css is not on the retire list. Synthetic values only.
// The payments rules live in their own file since the stylesheet was split by area (design draft 1, stage 0).
const css = readFileSync("app/styles/old/payments.css", "utf8");
const media = (() => {
  const start = css.lastIndexOf("@media (max-width: 860px)", css.indexOf(".ledger-table thead"));
  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
  }
  throw new Error("no 860px block");
})();

describe("F23 css", () => {
  it("hides the thead visually, not from assistive tech, and labels cells", () => {
    expect(media).not.toMatch(/thead\s*\{\s*display:\s*none/);
    const thead = media.match(/\.ledger-table thead\s*\{[^}]*\}/)?.[0] ?? "";
    expect(thead).toContain("clip");
    expect(media).toMatch(/\.ledger-table td\[data-label\]::before\s*\{[^}]*attr\(data-label\)/);
    expect(css).toMatch(/\.ledger-table td\.amount\s*\{[^}]*white-space:\s*nowrap/);
  });
});
