import { projectSummary, quoteFromSnapshot, readinessFacts, snapshotFromCanonical, type SummaryFact } from "@rooftec/domain";
import type express from "express";

import { memberNames } from "./agreements";
import { type Action, can, HttpError } from "./authorize";
import { type Handler, idParam } from "./http";
import { changedSince, loadReadiness, loadSignoffs } from "./readiness";

/**
 * The project summary (T15, CG13): the accepted scope and version, readiness and money, each value linked to its source
 * record, and every exception naming a person and a next action. The route needs readiness.read, not project.read: project.read
 * is Owner/Admin only, and the PM (an Estimator with the readiness grant) must see the summary. Money needs payment.read: a PM
 * gets readiness only, with no amounts.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** Cents leave as text: JSON has no 64-bit integer. */
function plain(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(plain);
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  return value;
}

export function registerSummaryRoutes(api: express.Router, route: Route): void {
  api.get("/projects/:id/summary", route("readiness.read", async (req, actor, c) => {
    const projectId = idParam(req);
    const { rows: project } = await c.query<{ sample: boolean }>("select sample from project where id = $1", [projectId]);
    if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
    const loaded = await loadReadiness(c, projectId);

    // The accepted version: the executed agreement's contract version, else the latest accepted one.
    const { rows: version } = await c.query<{ id: string; number: number; snapshot_json: string }>(
      loaded.executed && loaded.contractVersionId
        ? "select id, number, snapshot_json from estimate_version where id = $1"
        : "select id, number, snapshot_json from estimate_version where project_id = $1 and state = 'accepted' order by created_at desc, id desc limit 1",
      [loaded.executed && loaded.contractVersionId ? loaded.contractVersionId : projectId],
    );
    const accepted = version[0];
    if (!accepted) throw new HttpError(409, "no_contract", "This Project has no accepted version yet.");
    const changes = (await c.query<{ number: number }>("select number from estimate_version where project_id = $1 and amends_id is not null and state = 'accepted' order by number", [projectId])).rows;
    const sections = quoteFromSnapshot(snapshotFromCanonical(accepted.snapshot_json)).draft.sections.filter((s) => s.scope.kind !== "excluded").map((s) => s.name);

    const facts = readinessFacts(loaded.input);
    const signoffs = await loadSignoffs(c, projectId);
    const latest = signoffs[0];
    const changed = changedSince(latest, facts);
    const names = await memberNames(c, latest ? [latest.signed_by] : []);
    const paymentRead = can(actor, "payment.read");
    const summaryFacts: SummaryFact[] = facts.map((f) => ({
      line: f.line,
      status: f.status,
      code: f.code,
      ...(f.constantId === undefined ? {} : { constantId: f.constantId }),
      nextAction: f.nextAction,
      source: f.source === null ? null : { table: f.source.table, id: f.source.id },
    }));
    const out = projectSummary({
      viewer: { paymentRead },
      scope: { versionId: accepted.id, number: accepted.number, changeOrderNumbers: changes.map((x) => x.number), sections },
      readiness: {
        facts: summaryFacts,
        signoff: latest ? { id: latest.id, at: latest.signed_at.toISOString(), by: names.get(latest.signed_by) ?? latest.signed_by, versionNumber: latest.contract_version_number } : null,
        staleLines: changed.map((x) => x.line),
      },
      money: paymentRead && loaded.executed && loaded.ledger ? { agreementId: loaded.executed.id, scheduleId: loaded.ledger.schedule?.id ?? null, summary: loaded.ledger.summary } : null,
    });
    return { body: { summary: plain(out), sample: project[0].sample } };
  }));
}
