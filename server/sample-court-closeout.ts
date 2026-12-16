import { createHash } from "node:crypto";

import { UPLOAD_STAGES, type UploadStage } from "@rooftec/domain";

import { culdesacPhasePhoto, culdesacPhases, type PhotoPhase } from "./sample-culdesac-files";
import { photoIdFor } from "./sample-culdesac-layout";
import type { Reply, Requester, StepResult } from "./sample-job";

/**
 * Sample Court past the quote (docs/briefs/sample2-court-closeout.md, PR B): lots 9, 10 and 12 walked through the app's own routes, as the Owner, from an
 * approved quote to signed (9), in production (10) and closed out (12). One pipeline; each lot is a prefix of it. Every step reads first and acts only when the
 * lot is behind (the bodies carry revisions and expected heads), so a second Add changes nothing and a lot that stopped picks up where it stopped.
 *
 * Never written here: the company's legal details, the labor warranty years, any Montana value, a real brand name. A step the app refuses is held with the
 * app's own code. A warning is acknowledged only when its key is in the step's allow-list; any other key holds the step under that key.
 * Nothing sends: the hand-over is in person and manual, the only delivery the no-send guard lets a sample job make.
 */

/** The step machinery of sample-job.ts, passed in (this module is called from there, so it does not import it as a value). */
export interface Tools {
  attemptTo(steps: StepResult[], step: string, run: () => Promise<StepResult["result"] | null>): Promise<boolean>;
  Held: new (result: string, reason: string) => Error & { result: string; reason: string };
  heldUnless(r: Reply, ok: readonly number[]): Reply;
  /** One photo through the real photo routes; `fresh` is false when it was already synced. */
  sendPhoto(request: Requester, projectId: string, sectionId: string | null, file: string, bytes: Buffer, stage: UploadStage, capturedAt: Date, id: string): Promise<{ id: string; fresh: boolean }>;
  firstVisit: string;
}

/** Holds the Owner can lift (the company's legal details, the labor warranty years): a lot held by one gets no closing marker, so the next Add resumes it. */
export const LIFTABLE_HOLDS: readonly string[] = ["required_fields", "labor_years_not_set"];

/** The warning keys each step may acknowledge, as dated choices (docs/changes/2026-12-16-sample2-court-closeout.md). Every other key holds the step. */
export const ACKNOWLEDGE_ALLOW: Readonly<Record<string, readonly string[]>> = {
  agreement: ["legal.rule_set_unknown"],
};

export type CloseoutTarget = "signed" | "in_production" | "completed";
const LEVEL: Readonly<Record<CloseoutTarget, number>> = { signed: 1, in_production: 2, completed: 3 };

export interface CloseoutInput {
  request: Requester;
  tools: Tools;
  steps: StepResult[];
  projectId: string;
  keyBase: string;
  lot: number;
  target: CloseoutTarget;
  /** The approved quote version the agreement is made on. */
  quoteId: string;
  sectionId: string | null;
}

export interface CloseoutOutcome {
  /** The target stage was reached (the last step ran or was already there). */
  reached: boolean;
  /** Something new was written this run. */
  fresh: boolean;
  /** A hold the Owner can lift is on a step: the lot gets no closing marker. */
  open: boolean;
  /** Why the stage was not reached, when it was not. */
  reason: string | null;
}

const sha256Of = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const toCents = (dollars: string): number => {
  const [whole, frac = ""] = dollars.replace(/,/g, "").split(".");
  return Number(whole) * 100 + Number(`${frac}00`.slice(0, 2));
};
const toDollars = (cents: number): string => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;

/** The agreement's deposit, progress and final as whole dollars: about a third each, the final the remainder (in cents, so they sum to the contract). */
export function installmentSplit(contractCents: number): { deposit: string; progress: string; final: string } {
  const third = Math.floor(Math.floor(contractCents / 100) / 3) * 100;
  return { deposit: toDollars(third), progress: toDollars(third), final: toDollars(contractCents - 2 * third) };
}

/** A lot's phase photos for one phase through the real photo routes. Returns the count written; a manifest that is missing or names an unknown stage or a missing file is held. */
export async function uploadPhasePhotos(input: { request: Requester; tools: Tools; projectId: string; sectionId: string | null; lot: number }, phase: PhotoPhase): Promise<string> {
  const { request, tools, projectId, sectionId, lot } = input;
  const manifest = await culdesacPhases(lot);
  if (!manifest) throw new tools.Held("held", "no_phase_manifest");
  const list = manifest.photos.filter((p) => p.phase === phase);
  if (list.length === 0) throw new tools.Held("held", `no_${phase}_photos`);
  let added = 0;
  const held: string[] = [];
  for (const p of list) {
    if (!Object.hasOwn(UPLOAD_STAGES, p.stage)) {
      held.push(`${p.shot || p.file}_unknown_stage`);
      continue;
    }
    const bytes = await culdesacPhasePhoto(lot, p.file);
    if (bytes === null) {
      held.push(`${p.shot || p.file}_file_missing`);
      continue;
    }
    const capturedAt = new Date(Date.parse(tools.firstVisit) + (p.captureDay ?? 0) * 86_400_000);
    const sent = await tools.sendPhoto(request, projectId, sectionId, p.file, bytes, p.stage as UploadStage, capturedAt, photoIdFor(projectId, `lot-${lot}/phase/${p.file}`));
    if (sent.fresh) added++;
  }
  if (held.length > 0) throw new tools.Held("held", `${held.join(",")}${added > 0 ? `; added ${added}` : ""}`);
  return added > 0 ? `added ${added}` : "present";
}

/** Runs the pipeline up to the lot's target. Never throws for the app's own refusals: they are held steps. */
export async function runCourtCloseout(input: CloseoutInput): Promise<CloseoutOutcome> {
  const { request, tools, steps, projectId, keyBase, lot, target } = input;
  const { Held, heldUnless } = tools;
  const level = LEVEL[target];
  let fresh = false;
  let stopped: { step: string; reason: string } | null = null;
  const why = (): string | null => (stopped as { reason: string } | null)?.reason ?? null;

  /** Runs one step; its result words are "added" (something new was written) or "present". A hold is recorded and returned as false. */
  const step = async (name: string, run: () => Promise<StepResult["result"]>): Promise<boolean> => {
    const before = steps.length;
    const ok = await tools.attemptTo(steps, name, run);
    const result = steps[before];
    if (result && result.result.startsWith("added")) fresh = true;
    // The order hold is lasting and never stops the lot; any other hold means the stage was not reached.
    if (!ok && result && name !== "material_purchase" && !stopped) stopped = { step: name, reason: result.reason ?? "held" };
    return ok;
  };
  /** A request that may ask to acknowledge: only the step's listed keys are acknowledged; any other holds the step under that key. */
  const send = async (stepKey: string, method: string, path: string, body: Record<string, unknown>): Promise<Reply> => {
    const allow = ACKNOWLEDGE_ALLOW[stepKey] ?? [];
    let r = await request(method, path, body);
    if (r.status === 409 && r.body?.error === "acknowledge_required") {
      const open = ((r.body.warnings ?? []) as Array<{ key: string; fingerprint: string; acknowledged: unknown }>).filter((w) => !w.acknowledged);
      const bad = open.find((w) => !allow.includes(w.key));
      if (bad) throw new Held("held", bad.key);
      r = await request(method, path, { ...body, acknowledge: open.map((w) => w.fingerprint) });
    }
    return r;
  };
  /** A keyed write: 201 is new, 200 or a key already used is what was there. */
  const wrote = (r: Reply): string => {
    if (r.status === 409 && r.body?.error === "key_reused") return "present";
    heldUnless(r, [200, 201]);
    return r.status === 201 ? "added" : "present";
  };
  const get = async (path: string): Promise<any> => heldUnless(await request("GET", path), [200]).body;
  const page = () => get(`/api/projects/${projectId}/agreement`);
  const payments = async (): Promise<any> => {
    const p = await get(`/api/projects/${projectId}/payments`);
    if (!p.summary) throw new Held("held", "contract_total_unknown");
    return p;
  };
  const closeout = () => get(`/api/projects/${projectId}/closeout`);
  const agreementOf = async (): Promise<any> => {
    const a = (await page()).agreement;
    if (!a) throw new Held("held", "agreement_not_executed");
    return a;
  };
  const todayOf = async (): Promise<string> => String((await page()).today);

  // ---------- level 1: signed, with a deposit ----------
  const drafted = await step("agreement", async () => {
    const p = await page();
    if (p.agreement) return "present";
    const signer = (p.contacts as Array<{ projectContactId: string }> | undefined)?.[0];
    if (!signer) throw new Held("held", "no_signer_on_file");
    const r = await send("agreement", "POST", `/api/quote-versions/${input.quoteId}/agreements`, {
      idempotencyKey: `${keyBase}-agreement`,
      signers: [{ projectContactId: signer.projectContactId, relationship: "owner" }],
      paperOfRecord: "rooftec_pdf",
      ownerCheck: { source: "county_record", on: tools.firstVisit.slice(0, 10) },
    });
    if (r.status === 409 && r.body?.error === "key_reused") return "present";
    heldUnless(r, [200, 201]);
    return r.status === 201 ? "drafted" : "present";
  });
  if (!drafted) return outcome(false, "agreement_not_executed");

  const chain = async (name: string, run: () => Promise<string>): Promise<boolean> => step(name, run);

  if (
    !(await chain("hand_over", async () => {
      const a = await agreementOf();
      if (a.state !== "approved" || a.signers[0]?.delivered) return "present";
      const queued = heldUnless(
        await request("POST", "/api/deliveries", {
          idempotencyKey: `${keyBase}-hand-over`,
          mode: "manual",
          purpose: "agreement",
          versionId: a.versionId,
          agreementId: a.id,
          recipients: [{ projectContactId: a.signers[0].projectContactId, channel: "in_person" }],
        }),
        [200, 201],
      ).body;
      heldUnless(await request("POST", `/api/deliveries/${queued.deliveries[0].id}/handoff`, {}), [200]);
      return "added";
    }))
  )
    return outcome(false, (why() ?? "held"));

  if (
    !(await chain("signature", async () => {
      const a = await agreementOf();
      if (a.state !== "approved" || a.signers[0]?.signed) return "present";
      // A made-up scan of the signed paper: a PDF by its first bytes, the same for the same lot (a second run finds it by its hash).
      const bytes = Buffer.from(`%PDF-1.4\n% synthetic signed paper ${keyBase}\n`);
      const file = heldUnless(
        await request("POST", `/api/agreements/${a.id}/returns?purpose=signature`, bytes, { "content-type": "application/pdf", "x-rooftec-sha256": sha256Of(bytes) }),
        [200, 201],
      ).body.file as { id: string };
      const now = new Date().toISOString();
      const r = await request("POST", `/api/agreements/${a.id}/signatures`, {
        idempotencyKey: `${keyBase}-signature`,
        projectContactId: a.signers[0].projectContactId,
        method: "paper_in_person",
        returnedFileId: file.id,
        signedAtStated: now,
        noticeAcknowledgedAt: now,
        contractSha256: a.hashes.contract,
        noticeSha256: a.hashes.notice,
      });
      return wrote(r);
    }))
  )
    return outcome(false, (why() ?? "held"));

  if (
    !(await chain("oral_notice", async () => {
      const a = await agreementOf();
      if (a.oralNotice !== null) return "present";
      const me = (await get("/api/me")) as { userId: string };
      const r = await request("POST", `/api/agreements/${a.id}/oral-notice`, { givenAt: new Date(Date.now() - 2000).toISOString(), givenBy: me.userId, revision: a.revision });
      if (r.status === 409 && r.body?.error === "already_recorded") return "present";
      heldUnless(r, [200]);
      return "added";
    }))
  )
    return outcome(false, (why() ?? "held"));

  if (
    !(await chain("execute", async () => {
      const a = await agreementOf();
      if (a.state === "executed") return "present";
      const r = await send("execute", "POST", `/api/agreements/${a.id}/execute`, {
        idempotencyKey: `${keyBase}-execute`,
        revision: a.revision,
        executedCopyTo: [{ projectContactId: a.signers[0].projectContactId, channel: "in_person" }],
      });
      heldUnless(r, [200]);
      return "added";
    }))
  )
    return outcome(false, (why() ?? "held"));

  // The money: the contract total is what the app answers, never a figure typed here.
  await step("payment_schedule", async () => {
    const a = await agreementOf();
    const p = await payments();
    if (p.schedule?.known === true) return "present";
    const split = installmentSplit(toCents(String(p.summary.contract)));
    const r = await request("POST", `/api/agreements/${a.id}/payment-schedules`, {
      idempotencyKey: `${keyBase}-schedule`,
      ...split,
      dueUpon: { deposit: "At signing", progress: "At material delivery", final: "At completion" },
    });
    return wrote(r);
  });
  await step("deposit_invoice", async () => {
    const a = await agreementOf();
    return wrote(await request("POST", `/api/agreements/${a.id}/invoices`, { idempotencyKey: `${keyBase}-invoice-deposit`, installment: "deposit" }));
  });
  const payInstallment = async (kind: "deposit" | "progress" | "final"): Promise<string> => {
    const a = await agreementOf();
    const p = await payments();
    const row = (p.schedule?.installments as Array<{ kind: string; amount: string; isPaid: { known: boolean; value?: boolean } }> | undefined)?.find((i) => i.kind === kind);
    if (!row) throw new Held("held", "payment_schedule_not_set");
    if (row.isPaid.known && row.isPaid.value === true) return "present";
    const r = await request("POST", `/api/agreements/${a.id}/payments`, {
      idempotencyKey: `${keyBase}-pay-${kind}`,
      kind: "settled",
      amount: row.amount,
      installment: kind,
      payerType: "homeowner",
      occurredOn: await todayOf(),
      tender: "Sample check 1042",
    });
    return wrote(r);
  };
  await step("deposit_payment", () => payInstallment("deposit"));
  await step("deposit_receipt", async () => {
    const p = await payments();
    const has = (p.documents as Array<{ kind: string }> | undefined)?.some((d) => d.kind === "receipt");
    if (!has) throw new Held("held", "no_receipt");
    return "present";
  });
  if (level === 1) return outcome(why() === null, why());

  // ---------- level 2: in production, mid tear-off ----------
  const permitStatuses = ["drafted", "pulled", "inspection_scheduled", "completed"] as const;
  const permitTo = async (goal: (typeof permitStatuses)[number]): Promise<string> => {
    let wroteAny = false;
    const todayDay = await todayOf();
    for (;;) {
      const head = (await get(`/api/projects/${projectId}/permit`)).permit as { id: string; status: string | null } | null;
      const at = head?.status ? permitStatuses.indexOf(head.status as (typeof permitStatuses)[number]) : -1;
      if (at >= permitStatuses.indexOf(goal)) return wroteAny ? "added" : "present";
      const next = permitStatuses[at + 1]!;
      heldUnless(
        await request("POST", `/api/projects/${projectId}/permits`, {
          idempotencyKey: `${keyBase}-permit-${next}`,
          expectedCurrentPermitId: head?.id ?? null,
          permitRequired: "yes",
          status: next,
          authority: "City of Missoula (sample)",
          permitNumber: `SAMPLE-01${String(lot).padStart(2, "0")}`,
          ...(next === "completed" ? { finaledOn: todayDay, inspections: [{ name: "Final", on: todayDay, result: "passed", note: "Sample: made up. No City record." }] } : {}),
        }),
        [200, 201],
      );
      wroteAny = true;
    }
  };
  await step("permit", () => permitTo("pulled"));
  await step("schedule", async () => {
    const heads = (await get(`/api/projects/${projectId}/schedule-entries`)).heads as { install: string | null };
    if (heads.install !== null) return "present";
    const day = await todayOf();
    return wrote(await request("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: `${keyBase}-install`, kind: "install", expectedHeadEntryId: null, startsOn: day, endsOn: day, status: "tentative" }));
  });
  await step("work_order", async () => {
    const head = (await get(`/api/projects/${projectId}/work-orders`)).headId as string | null;
    if (head !== null) return "present";
    return wrote(await request("POST", `/api/projects/${projectId}/work-orders`, { idempotencyKey: `${keyBase}-work-order`, expectedHeadWorkOrderId: null, notes: ["Sample work order: made up. Nothing is sent to anyone."] }));
  });
  await step("work_day", async () => {
    const a = await agreementOf();
    return wrote(await request("POST", `/api/agreements/${a.id}/work-days`, { idempotencyKey: `${keyBase}-work-day`, day: await todayOf() }));
  });

  // The decking change order: prepared, approved, its signed copy filed, accepted. Everything after it reads the new total, so a hold here stops the lot.
  const changeOk = await step("change_order", async () => {
    const quote = await get(`/api/projects/${projectId}/quote`);
    let change = (quote.versions as Array<{ id: string; amendsId: string | null }>).find((v) => v.amendsId !== null);
    let did = false;
    if (!change) {
      const contract = toCents(String((await payments()).summary.contract));
      const r = heldUnless(
        await request("POST", `/api/projects/${projectId}/quote-versions`, {
          idempotencyKey: `${keyBase}-change`,
          pricing: { mode: "final-entered", total: toDollars(contract + 60_000) },
          expectedHeadVersionId: input.quoteId,
          changeOrder: { kind: "price", reason: "Sample: rotted decking found at tear-off.", midInstall: false, lines: [{ text: "Replace rotted decking, 4 sheets", amount: "600.00" }] },
        }),
        [200, 201],
      );
      change = { id: r.body.version.id, amendsId: input.quoteId };
      did = r.status === 201;
    }
    const read = async () => get(`/api/quote-versions/${change!.id}`);
    let v = await read();
    if (v.version.state === "accepted") return did ? "added" : "present";
    if (v.version.state === "draft") {
      heldUnless(await send("change_order", "POST", `/api/quote-versions/${change.id}/approve`, { revision: v.version.revision, snapshotSha256: v.hashes.snapshotSha256 }), [200]);
      did = true;
      v = await read();
    }
    const bytes = Buffer.from(`%PDF-1.4\n% synthetic signed change order ${keyBase}\n`);
    const file = heldUnless(
      await request("POST", `/api/quote-versions/${change.id}/change-return-files`, bytes, {
        "content-type": "application/pdf",
        "x-rooftec-sha256": sha256Of(bytes),
        "x-rooftec-idempotency-key": `${keyBase}-change-return`,
        "x-rooftec-method": "pdf_returned",
      }),
      [200, 201],
    ).body.file as { id: string };
    heldUnless(
      await send("change_order", "POST", `/api/quote-versions/${change.id}/accept`, {
        revision: v.version.revision,
        idempotencyKey: `${keyBase}-change-accept`,
        returnFileId: file.id,
        note: "Sample: the customer signed the printed change order at the kitchen table.",
      }),
      [200],
    );
    return "added";
  });
  if (!changeOk) return outcome(false, (why() ?? "held"));

  const photoInput = { request, tools, projectId, sectionId: input.sectionId, lot };
  await step("photos_during", () => uploadPhasePhotos(photoInput, "during"));
  // The order hold (the open cancellation window and Montana's unset mail days) is lasting: the purchase is tried and the app's answer is the result.
  await step("material_purchase", async () => {
    const orders = (await get(`/api/projects/${projectId}/materials`)).orders as Array<{ id: string; lines: Array<{ id: string }> }>;
    const order = orders[0];
    if (!order || order.lines.length === 0) throw new Held("held", "no_material_order");
    return wrote(await request("POST", `/api/material-orders/${order.id}/purchase`, { idempotencyKey: `${keyBase}-purchase`, fulfilment: "pickup", occurredOn: await todayOf(), lines: [{ lineId: order.lines[0]!.id }] }));
  });
  if (level === 2) return outcome(why() === null, why());

  // ---------- level 3: closed out ----------
  await step("permit_final", () => permitTo("completed"));
  await step("photos_after", () => uploadPhasePhotos(photoInput, "after"));
  await step("closeout_checks", async () => {
    const have = new Set(((await closeout()).checks as Array<{ lineKey: string; done: boolean }>).filter((c) => c.done).map((c) => c.lineKey));
    let n = 0;
    for (const line of ["stage_photos", "punch_list", "cleanup", "inspection_documents", "warranty_packet", "customer_walkthrough"]) {
      if (have.has(line)) continue;
      heldUnless(await request("POST", `/api/projects/${projectId}/closeout-checks`, { idempotencyKey: `${keyBase}-check-${line}`, lineKey: line, done: true }), [200, 201]);
      n++;
    }
    return n > 0 ? "added" : "present";
  });
  await step("physical_completion", async () => {
    if ((await closeout()).records.physical) return "present";
    heldUnless(await send("physical_completion", "POST", `/api/projects/${projectId}/completion`, { idempotencyKey: `${keyBase}-physical`, kind: "physical", completedOn: await todayOf() }), [200, 201]);
    return "added";
  });
  const hasDocument = async (kind: string) => ((await closeout()).documents as Array<{ kind: string }>).some((d) => d.kind === kind);
  await step("completion_certificate", async () => {
    if (await hasDocument("completion_certificate")) return "present";
    heldUnless(await request("POST", `/api/projects/${projectId}/closeout-documents`, { idempotencyKey: `${keyBase}-certificate`, kind: "completion_certificate" }), [200, 201]);
    return "added";
  });
  // The warranty needs the company's labor years, which Add never writes: with none set the record and the document are held and the Owner can lift it.
  const yearsSet = async () => {
    const years = (await closeout()).laborWarranty?.years;
    return typeof years === "number" && years >= 1;
  };
  await step("warranty_record", async () => {
    const c = await closeout();
    if (c.warranty) return "present";
    if (!(await yearsSet())) throw new Held("held", "labor_years_not_set");
    const manifest = await culdesacPhases(lot);
    if (!manifest || manifest.afterColour === "") throw new Held("held", "no_phase_manifest");
    heldUnless(await request("POST", `/api/projects/${projectId}/warranty-records`, { idempotencyKey: `${keyBase}-warranty`, product: "Sample architectural shingle", color: manifest.afterColour, startsOn: await todayOf() }), [200, 201]);
    return "added";
  });
  await step("warranty_document", async () => {
    if (await hasDocument("warranty")) return "present";
    if (!(await yearsSet())) throw new Held("held", "labor_years_not_set");
    heldUnless(await request("POST", `/api/projects/${projectId}/closeout-documents`, { idempotencyKey: `${keyBase}-warranty-document`, kind: "warranty" }), [200, 201]);
    return "added";
  });
  await step("paperwork", async () => {
    if ((await closeout()).records.paperwork) return "present";
    heldUnless(await request("POST", `/api/projects/${projectId}/completion`, { idempotencyKey: `${keyBase}-paperwork`, kind: "paperwork" }), [200, 201]);
    return "added";
  });
  await step("installments_paid", async () => {
    const p = await payments();
    const installments = p.schedule?.installments as Array<{ kind: string; isPaid: { known: boolean; value?: boolean } }> | undefined;
    if (!Array.isArray(installments)) throw new Held("held", "payment_schedule_not_set");
    let n = 0;
    for (const kind of ["progress", "final"] as const) {
      const row = installments.find((i) => i.kind === kind);
      if (row && row.isPaid.known && row.isPaid.value === true) continue;
      if ((await payInstallment(kind)) === "added") n++;
    }
    return n > 0 ? "added" : "present";
  });
  const closed = await step("closed", async () => {
    if ((await closeout()).records.closed) return "present";
    heldUnless(await request("POST", `/api/projects/${projectId}/completion`, { idempotencyKey: `${keyBase}-closed`, kind: "closed" }), [200, 201]);
    return "added";
  });
  return outcome(closed, why());

  function outcome(reached: boolean, reason: string | null): CloseoutOutcome {
    const reasons = steps.flatMap((s) => (s.result === "held" && s.reason ? [s.reason] : []));
    return { reached, fresh, open: reasons.some((r) => LIFTABLE_HOLDS.includes(r)), reason };
  }
}
