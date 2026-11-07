import type { AddressInfo } from "node:net";

import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, erecordsConsent, localDay, prepareAgreement, sendAgreementSms, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";
import { HttpError } from "../../server/authorize";
import type { RequestPool } from "../../server/db-logins";
import { registerPublicLinkRoutes } from "../../server/public-links";

// Review F46: the public link's two GETs open their transaction read only (a second layer behind refuse_link_writes),
// and the two POSTs stay read write. The seam: the real router, mounted on a small express app, over a pool whose
// connect() hands back the real client with query() recording each statement. Right after a BEGIN the wrapper also asks
// the database for transaction_read_only, so the mode is observed on the live transaction, not only in the text.

interface Seen {
  text: string;
  readOnly?: string;
}

describe.skipIf(!hasDatabase)("review F46: link GETs run read only", () => {
  let w: World;
  let server: ReturnType<ReturnType<typeof express>["listen"]>;
  let base = "";
  let log: Seen[] = [];
  let restore = () => {};

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13f46") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    // The signing key is looked up by the pool object itself (signLink), so the pool is wrapped in place: its connect()
    // is replaced for this world's lifetime and restored in afterAll.
    const pool = w.requests;
    const connect = pool.connect.bind(pool) as () => Promise<pg.PoolClient>;
    restore = () => {
      delete (pool as unknown as { connect?: unknown }).connect;
    };
    (pool as unknown as { connect: () => Promise<pg.PoolClient> }).connect = async () => {
      const client = await connect();
      const real = client.query.bind(client) as (...a: unknown[]) => Promise<pg.QueryResult>;
      return new Proxy(client, {
        get(c, p) {
          if (p === "query") {
            return async (...args: unknown[]) => {
              const text = typeof args[0] === "string" ? args[0] : String((args[0] as { text?: string })?.text ?? "");
              const seen: Seen = { text };
              log.push(seen);
              const out = await real(...args);
              if (/^\s*begin\b/i.test(text)) seen.readOnly = ((await real("select current_setting('transaction_read_only') as v")).rows[0] as { v: string }).v;
              return out;
            };
          }
          const v = Reflect.get(c, p, c);
          return typeof v === "function" ? v.bind(c) : v;
        },
      });
    };
    const wrapped: RequestPool = pool;
    const app = express();
    app.use("/api/public/link", registerPublicLinkRoutes(wrapped));
    app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (error instanceof HttpError) res.status(error.status).json({ error: error.code });
      else res.status(500).json({ error: "internal", message: String(error) });
    });
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
    restore();
    await w?.close();
  });

  const call = async (token: string, method: "GET" | "POST", path: string, body?: unknown) => {
    log = [];
    const res = await fetch(`${base}/api/public/link${path}`, {
      method,
      headers: { "x-rooftec-link": token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    return { status: res.status, text: bytes.toString("utf8").slice(0, 300), begins: log.filter((s) => /^\s*begin\b/i.test(s.text)) };
  };

  it("GET /, GET /files/:sha256 open read only; POST /consent and /sign open read write", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    await erecordsConsent(w, p.owner, p.projectId, "sms");
    const sent = await sendAgreementSms(w, { versionId: p.versionId, agreementId: agreement.id, contact: p.owner, linkExpiresOn: await localDay(w, 7) });
    const token = sent.token;
    const contract = agreement.hashes.contract;

    const page = await call(token, "GET", "");
    expect(page.status, page.text).toBe(200);
    expect(page.begins).toHaveLength(1);
    expect(page.begins[0]!.text).toMatch(/^begin .*read only$/i);
    expect(page.begins[0]!.text).not.toMatch(/read write/i);
    // A write inside this transaction would fail: the live transaction reports read only.
    expect(page.begins[0]!.readOnly).toBe("on");

    const consent = await call(token, "POST", "/consent", {});
    expect(consent.status).toBe(201);
    expect(consent.begins).toHaveLength(1);
    expect(consent.begins[0]!.text).toMatch(/read write$/i);
    expect(consent.begins[0]!.readOnly).toBe("off");

    const file = await call(token, "GET", `/files/${contract}`);
    expect(file.status).toBe(200);
    expect(file.begins).toHaveLength(1);
    expect(file.begins[0]!.text).toMatch(/^begin .*read only$/i);
    expect(file.begins[0]!.text).not.toMatch(/read write/i);
    expect(file.begins[0]!.readOnly).toBe("on");

    const sign = await call(token, "POST", "/sign", { typedName: "Pat Example", shownDocumentSha256: contract, idempotencyKey: key("f46") });
    expect(sign.status).toBe(201);
    expect(sign.begins).toHaveLength(1);
    expect(sign.begins[0]!.text).toMatch(/read write$/i);
    expect(sign.begins[0]!.readOnly).toBe("off");
  });
});
