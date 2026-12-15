import { createStaticHandler } from "react-router";
import { describe, expect, it } from "vitest";

import routes from "../../app/routes";
import * as old from "../../app/routes/old-measurements-redirect";

// Owner 11 (2026-12-15): the old Measurements address, retired in A30 T5, sends an old bookmark to the job's Measure tab.

type Node = { path?: string; file: string; children?: Node[] };
const flat = (nodes: Node[]): Node[] => nodes.flatMap((n) => [n, ...flat(n.children ?? [])]);

async function locationOf(address: string) {
  const handler = createStaticHandler([{ path: "projects/:id/measurements", loader: old.loader as never, Component: old.default as never }]);
  const result = await handler.query(new Request(`http://localhost${address}`));
  if (!(result instanceof Response)) throw new Error(`${address} did not redirect`);
  return { status: result.status, location: result.headers.get("Location") };
}

describe("the old /projects/:id/measurements address (owner 11)", () => {
  it("is a route inside the office layout, so the visitor is signed in first", () => {
    const office = (routes as Node[]).find((r) => r.file === "routes/_office.tsx");
    const hit = flat(office?.children ?? []).find((r) => r.path === "projects/:id/measurements");
    expect(hit?.file).toBe("routes/old-measurements-redirect.tsx");
  });

  it("redirects to the job's Measure tab", async () => {
    expect(await locationOf("/projects/0b6f1d2e-1111-4a2b-9c3d-123456789abc/measurements")).toEqual({ status: 302, location: "/projects/0b6f1d2e-1111-4a2b-9c3d-123456789abc/measure" });
  });

  it("keeps the query and encodes the job id", async () => {
    expect((await locationOf("/projects/abc/measurements?section=2")).location).toBe("/projects/abc/measure?section=2");
    expect((await locationOf("/projects/a%20b/measurements")).location).toBe("/projects/a%20b/measure");
  });
});
