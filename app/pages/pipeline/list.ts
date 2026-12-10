// The Pipeline's data (A27a): GET /api/pipeline for the chip, sort and step on screen, and GET /api/members (Owner/Admin only) for the
// accountable person's role, on the client as the Dashboard's cards are, so the loading and unavailable states can be reached. A change of
// chip, sort or step asks again and keeps the last answer on screen until the new one arrives (the chips do not vanish on a press). A 403 is
// "denied"; any other failure is "unavailable", which is not the same as none.
// A27b: three more reads, each asked for only when the page needs it: the retired jobs (?archive=1: the Follow Up and Lost & Dead steps and the
// board), every open job (the board) and the open inquiries (the Opportunity Leads step and the board; a 403 is "denied": the role has no
// lead.create). `reload` asks every read again and keeps what is on screen until the answers arrive (after a move, a retire, a restore, a file).
import { useEffect, useRef, useState } from "react";

import { api } from "../../lib/api";
import type { PipelineListBody } from "../../../server/pipeline";
import { cardFrom } from "../dashboard/cards";
import { queryOf, type Chip, type InquiryIn, type ListData, type Part, type Sort, type View } from "./bag";

/** The member roles as the old Pipeline worded them (and the people list does). */
const ROLE: Record<string, string> = { owner_admin: "Owner/Admin", project_manager: "Project manager", estimator: "Estimator", general_contractor: "General contractor", crew: "Crew" };

/** One read, from a path (null: not needed, nothing is asked). The last answer stays while a newer one is on its way; another person or company starts from "loading". */
function usePart<T>(path: string | null, who: { userId: string; companyId: string }, tries: number, stamp: number): Part<T> {
  const [d, setD] = useState<Part<T>>("loading");
  const seen = useRef("");
  const { userId, companyId } = who;
  useEffect(() => {
    if (!path) return;
    const ctl = new AbortController();
    const key = `${userId} ${companyId} ${tries} ${path}`;
    const same = seen.current === key;
    seen.current = key;
    setD((x) => (same && typeof x === "object" ? x : "loading"));
    void cardFrom(api<T>("GET", path, undefined, ctl.signal)).then((r) => !ctl.signal.aborted && setD(r as Part<T>));
    return () => ctl.abort();
  }, [path, userId, companyId, tries, stamp]);
  return d;
}

export function usePipelineList(who: { userId: string; companyId: string; role: string }, q: { chip: Chip; sort: Sort; step: string; view?: View }) {
  const [data, setData] = useState<ListData>("loading");
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [tries, setTries] = useState(0);
  const [stamp, setStamp] = useState(0);
  const [roles, setRoles] = useState<ReadonlyMap<string, string>>(new Map());
  const seen = useRef("");
  const { userId, companyId, role } = who;
  const query = queryOf(q.chip, q.sort, q.step);
  useEffect(() => {
    const ctl = new AbortController();
    const key = `${userId} ${companyId} ${tries}`;
    // Another person or company, or a retry, starts from "loading"; a change of chip, sort or step keeps the last list until the new one is in.
    const same = seen.current === key;
    seen.current = key;
    setData((d) => (same && typeof d === "object" ? d : "loading"));
    void cardFrom(api<PipelineListBody>("GET", `/api/pipeline?${query}`, undefined, ctl.signal)).then((d) => {
      if (ctl.signal.aborted) return;
      setData(d);
      setFetchedAt(typeof d === "object" ? new Date() : null);
    });
    return () => ctl.abort();
  }, [userId, companyId, tries, query, stamp]);
  const board = q.view === "board";
  const retiredStep = q.step === "follow-up" || q.step === "lost-dead";
  const archive = usePart<PipelineListBody>(board || retiredStep ? "/api/pipeline?archive=1&chip=all&sort=due" : null, who, tries, stamp);
  const openAll = usePart<PipelineListBody>(board ? "/api/pipeline?chip=all&sort=due" : null, who, tries, stamp);
  const inquiries = usePart<InquiryIn[]>(board || q.step === "opportunity-leads" ? "/api/inquiries" : null, who, tries, stamp);
  useEffect(() => {
    if (role !== "owner_admin") return;
    const ctl = new AbortController();
    api<Array<{ user_id: string; role: string; revoked_at: string | null }>>("GET", "/api/members", undefined, ctl.signal)
      .then((m) => !ctl.signal.aborted && setRoles(new Map(m.filter((x) => !x.revoked_at).map((x) => [x.user_id, ROLE[x.role] ?? "Assigned"]))))
      .catch(() => undefined);
    return () => ctl.abort();
  }, [userId, companyId, role]);
  return { data, fetchedAt, roles, archive, board: openAll, inquiries, retry: () => setTries((n) => n + 1), reload: () => setStamp((n) => n + 1) };
}
