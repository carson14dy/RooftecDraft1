import { describe, expect, it } from "vitest";

import { checkHealth } from "../../server/health";

describe("checkHealth", () => {
  it("reports a missing database without failing", async () => {
    expect(await checkHealth(null)).toEqual({ status: "ok", db: "not configured", postgis: null });
  });

  it("reports the PostGIS version when the database answers", async () => {
    const db = { query: async () => ({ rows: [{ postgis: "3.6.1" }] }) };
    expect(await checkHealth(db)).toEqual({ status: "ok", db: "ok", postgis: "3.6.1" });
  });

  it("reports an unreachable database as unavailable", async () => {
    const db = {
      query: async () => {
        throw new Error("connection refused");
      },
    };
    expect(await checkHealth(db)).toEqual({ status: "ok", db: "unavailable", postgis: null });
  });
});
