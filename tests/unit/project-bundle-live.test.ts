import { describe, expect, it } from "vitest";

import { bundleAction } from "../../app/paper/project-bundle-live";

describe("bundleAction", () => {
  it("asks for the chosen scope, and the sample scope for anything unknown", () => {
    expect(bundleAction("all")).toBe("/api/bundles?scope=all");
    expect(bundleAction("sample")).toBe("/api/bundles?scope=sample");
    expect(bundleAction("x&scope=all")).toBe("/api/bundles?scope=sample");
  });
});
