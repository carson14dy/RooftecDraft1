import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CORS_ALLOWED_HEADERS, type FakeBucket, startFakeBucket } from "../support/fake-bucket";

// The stand-in's browser rule is A52's (PUT only, one origin, the listed headers); anything else is refused.
describe("the stand-in bucket's CORS answers", () => {
  let b: FakeBucket;
  beforeAll(async () => {
    b = await startFakeBucket({ allowedOrigin: "https://app.example.test" });
  });
  afterAll(async () => b.close());
  const preflight = (origin: string, method: string, headers: string) =>
    fetch(`${b.url}/${b.bucket}/k`, { method: "OPTIONS", headers: { origin, "access-control-request-method": method, "access-control-request-headers": headers } });

  it("allows a PUT from the one origin with the listed headers", async () => {
    const r = await preflight("https://app.example.test", "PUT", "content-type, if-none-match, x-amz-checksum-sha256");
    expect(r.status).toBe(200);
    expect(r.headers.get("access-control-allow-origin")).toBe("https://app.example.test");
    expect(r.headers.get("access-control-allow-methods")).toBe("PUT");
    expect(r.headers.get("access-control-allow-headers")).toBe(CORS_ALLOWED_HEADERS.join(", "));
  });

  it("refuses another origin, another method and an unlisted header, with no CORS headers", async () => {
    for (const [o, m, h] of [["https://evil.test", "PUT", "content-type"], ["https://app.example.test", "GET", "content-type"], ["https://app.example.test", "PUT", "x-evil"]] as const) {
      const r = await preflight(o, m, h);
      expect(r.status, `${o} ${m} ${h}`).toBe(403);
      expect(r.headers.get("access-control-allow-origin")).toBeNull();
    }
  });
});
