import { RULES_PACK, refundDueDay } from "@rooftec/domain/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { computeRefundClock } from "../../server/clocks";
import { withTenant } from "../../server/db";
import { backdateExecution, execute, prepareAgreement, readyToExecute, setS49, sha256, signedPaper, uploadReturn } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, key, syntheticFull } from "./quote-helpers";

// T13 review F43 and F48 (tests only): cancellation timeliness after a window ended and at its boundary, the refund
// clock's local day in the evening, and route-level authorization proved to come from authorize(), not the database.

describe.skipIf(!hasDatabase)("T13 review F43/F48: timeliness, refund local day and route authorization", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t13r") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  interface ClockRow { sd: string; ftc: string; now: string }
  const clockTimes = async (agreementId: string): Promise<ClockRow> => {
    const iso = (e: string) => `to_char(${e} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
    const { rows } = await w.pool.query<ClockRow>(
      `select ${iso("(select due_at from deadline_clock where agreement_id = $1 and kind = 'sd_signing')")} as sd,
              ${iso("(select due_at from deadline_clock where agreement_id = $1 and kind = 'ftc')")} as ftc,
              ${iso("now()")} as now`,
      [agreementId],
    );
    return rows[0]!;
  };
  const cancel = (agreementId: string, revision: number, sentAt: string, receivedAt: string) =>
    w.request(w.ownerA, "POST", `/api/agreements/${agreementId}/cancellation`, { customerSentAt: sentAt, receivedAt, method: "mail", revision });
  const timeliness = (body: any) => body.agreement.cancellation.timeliness.map((t: { window: string; withinWindow: boolean }) => [t.window, t.withinWindow]);
  const executed = async () => {
    const r = await readyToExecute(w);
    const ran = await execute(w, r.agreement, r.owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    return { r, revision: ran.body.agreement.revision as number };
  };
  const shiftSdEarlier = async (agreementId: string, hours: number) => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query("update deadline_clock set due_at = due_at - make_interval(hours => $2) where agreement_id = $1 and kind = 'sd_signing'", [agreementId, hours]);
      await c.query("commit");
    } finally {
      c.release();
    }
  };

  describe("F43: cancellation timeliness", () => {
    it("mailed after SD's 72 hours but inside FTC's window: SD late, FTC timely (mailbox rule)", async () => {
      const { r, revision } = await executed();
      // Three days back puts the FTC end (at least 3 business days on, at local midnight) still ahead; SD's end is then
      // moved a further two hours into the past, so there is room between it and now.
      await backdateExecution(w, r.agreement.id, 3);
      await shiftSdEarlier(r.agreement.id, 2);
      const k = await clockTimes(r.agreement.id);
      expect(Date.parse(k.sd), "SD has ended").toBeLessThan(Date.parse(k.now));
      expect(Date.parse(k.ftc), "FTC is still open").toBeGreaterThan(Date.parse(k.now));
      const sentAt = new Date(Date.parse(k.sd) + 30 * 60_000).toISOString();
      const receivedAt = new Date(Date.parse(k.now) - 1000).toISOString();
      expect(Date.parse(sentAt)).toBeLessThanOrEqual(Date.parse(receivedAt));
      const c = await cancel(r.agreement.id, revision, sentAt, receivedAt);
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      expect(timeliness(c.body)).toEqual([["sd_signing", false], ["ftc", true]]);
    });

    it("sent exactly at the FTC due_at is timely for FTC (and late for SD); one second later is late for both", async () => {
      for (const offsetMs of [0, 1000]) {
        const { r, revision } = await executed();
        await backdateExecution(w, r.agreement.id, 10);
        const k = await clockTimes(r.agreement.id);
        expect(Date.parse(k.ftc), "FTC has ended").toBeLessThan(Date.parse(k.now));
        const sentAt = new Date(Date.parse(k.ftc) + offsetMs).toISOString();
        const c = await cancel(r.agreement.id, revision, sentAt, sentAt);
        // If the route refused a cancellation after the window, pin what it says instead (reported to the lead).
        expect(c.status, JSON.stringify(c.body)).toBe(200);
        expect(timeliness(c.body), `offset ${offsetMs} ms`).toEqual([["sd_signing", false], ["ftc", offsetMs === 0]]);
      }
    });
  });

  describe("F43: the refund clock's local day", () => {
    const onRequests = <T>(fn: Parameters<typeof withTenant<T>>[2]) => withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, fn);

    it("2027-06-01 23:30 CDT (UTC day 06-02) starts on local day 06-01 and is due on the domain's refund day", async () => {
      const refund = await onRequests((c) => computeRefundClock(c, { receivedAt: "2027-06-01T23:30:00-05:00", timeZone: "America/Chicago", pack: RULES_PACK }));
      expect(refund.row.startsAt).toBe("2027-06-02T04:30:00.000000Z");
      expect(refund.row.startLocalDay).toBe("2027-06-01");
      expect(refund.due).toEqual(refundDueDay("2027-06-01", RULES_PACK));
      expect(refund.due).toEqual({ known: true, value: "2027-06-12" });
    });

    it("2027-01-15 23:30 CST (UTC day 01-16) starts on local day 01-15", async () => {
      const refund = await onRequests((c) => computeRefundClock(c, { receivedAt: "2027-01-15T23:30:00-06:00", timeZone: "America/Chicago", pack: RULES_PACK }));
      expect(refund.row.startsAt).toBe("2027-01-16T05:30:00.000000Z");
      expect(refund.row.startLocalDay).toBe("2027-01-15");
      expect(refund.due).toEqual(refundDueDay("2027-01-15", RULES_PACK));
    });
  });

  describe("F48: roles are refused by authorize(), not by the database", () => {
    const AUTHORIZE_MESSAGE = "Your role does not allow this.";

    it("Crew and Estimators get 403 'Your role does not allow this.' on every agreement and delivery POST route, and on a returned paper", async () => {
      const r = await readyToExecute(w);
      const a = r.agreement;
      const ids = (
        await w.pool.query<{ delivery: string; link: string; file: string; signature: string; revision: number }>(
          `select d.id as delivery, d.link_id as link, g.returned_file_id as file, g.id as signature, d.revision
             from delivery d join agreement_signature g on g.agreement_id = d.agreement_id where d.agreement_id = $1 and d.link_id is not null`,
          [a.id],
        )
      ).rows[0]!;
      const v = (await w.request(w.ownerA, "GET", `/api/quote-versions/${r.versionId}`)).body.version;
      const now = new Date(Date.now() - 60_000).toISOString();
      const posts: Array<[string, Record<string, unknown>]> = [
        [`/api/quote-versions/${r.versionId}/agreements/preview`, { signers: [{ projectContactId: r.owner.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf" }],
        [`/api/quote-versions/${r.versionId}/agreements`, { idempotencyKey: key("x"), signers: [{ projectContactId: r.owner.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf" }],
        [`/api/agreements/${a.id}/void`, { reason: "Synthetic", revision: a.revision }],
        [`/api/agreements/${a.id}/oral-notice`, { givenAt: now, givenBy: w.ownerA.userId, revision: a.revision }],
        [
          `/api/agreements/${a.id}/signatures`,
          {
            idempotencyKey: key("x"),
            projectContactId: r.owner.projectContactId,
            method: "pdf_returned",
            returnedFileId: ids.file,
            signedAtStated: now,
            noticeAcknowledgedAt: now,
            contractSha256: a.hashes.contract,
            noticeSha256: a.hashes.notice,
          },
        ],
        [`/api/agreements/${a.id}/signatures/${ids.signature}/acknowledgment`, { acknowledgedAt: now }],
        [`/api/contacts/${r.owner.contactId}/erecords-consent`, { idempotencyKey: key("consent"), projectId: r.projectId, channel: "sms", consentedAt: now, method: "in_writing" }],
        [`/api/agreements/${a.id}/execute`, { idempotencyKey: key("x"), revision: a.revision, executedCopyTo: [{ projectContactId: r.owner.projectContactId, channel: "in_person" }] }],
        [`/api/agreements/${a.id}/release-hold`, { revision: a.revision }],
        [`/api/agreements/${a.id}/cancellation`, { customerSentAt: now, receivedAt: now, method: "mail", revision: a.revision }],
        [`/api/quote-versions/${r.versionId}/decline`, { reason: "Synthetic", revision: v.revision }],
        [
          "/api/deliveries",
          {
            idempotencyKey: key("x"),
            mode: "manual",
            purpose: "agreement",
            versionId: r.versionId,
            agreementId: a.id,
            recipients: [{ projectContactId: r.owner.projectContactId, channel: "in_person" }],
          },
        ],
        [`/api/deliveries/${ids.delivery}/approve`, {}],
        [`/api/deliveries/${ids.delivery}/handoff`, {}],
        [`/api/deliveries/${ids.delivery}/outcome`, { outcome: "sent", sentAt: now, revision: ids.revision }],
        [`/api/links/${ids.link}/revoke`, { reason: "Synthetic" }],
      ];
      for (const [path, body] of posts) {
        for (const [who, m] of [["crew", w.crewA], ["estimator", w.estimatorA]] as const) {
          // Queuing a delivery of an approved agreement is the hand-over Sales may do since A14 (a14-roles.test.ts).
          if (who === "estimator" && path === "/api/deliveries") continue;
          const res = await w.request(m, "POST", path, body);
          expect(res.status, `${who} POST ${path}: ${JSON.stringify(res.body)}`).toBe(403);
          expect(res.body.message, `${who} POST ${path}`).toBe(AUTHORIZE_MESSAGE);
          expect(res.body.error ?? res.body.code, `${who} POST ${path}`).toBe("forbidden");
        }
      }
      // The raw-bytes return upload, too. Crew is refused by authorize(). Sales may attach a signed copy on a job he sold, while the agreement
      // is approved (A33a, migration 110; a33a-agreement-rules.test.ts); a Sales member who did not sell this job is refused with the job's reason.
      const paper = signedPaper();
      const up0 = await w.send(w.crewA, "POST", `/api/agreements/${a.id}/returns?purpose=signature`, paper, { "content-type": "application/pdf", "x-rooftec-sha256": sha256(paper) });
      expect(up0.status).toBe(403);
      expect(up0.body.message).toBe(AUTHORIZE_MESSAGE);
      const stranger = await w.addMember(w.companyA, "estimator", "sales-stranger@f48.test");
      const up1 = await w.send(stranger, "POST", `/api/agreements/${a.id}/returns?purpose=signature`, paper, { "content-type": "application/pdf", "x-rooftec-sha256": sha256(paper) });
      expect([up1.status, up1.body.error]).toEqual([403, "not_your_job"]);

      // A returned signed paper: the owner reads it; an Estimator and Crew member are refused by authorize().
      const up = await uploadReturn(w, a.id, signedPaper("download"));
      expect([200, 201], JSON.stringify(up.body)).toContain(up.status);
      const fileId = up.body.file.id as string;
      const path = `/api/agreements/${a.id}/returns/${fileId}`;
      const own = await w.fetchBytes(w.ownerA, path);
      expect(own.status).toBe(200);
      expect(own.bytes.length).toBeGreaterThan(0);
      for (const m of [w.estimatorA, w.crewA]) {
        const res = await w.fetchBytes(m, path);
        expect(res.status).toBe(403);
        const body = JSON.parse(res.bytes.toString("utf8"));
        expect(body.message).toBe(AUTHORIZE_MESSAGE);
        expect(body.error ?? body.code).toBe("forbidden");
      }
    });
  });
});
