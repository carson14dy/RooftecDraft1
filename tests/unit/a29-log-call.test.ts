import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { blankCall, callErrors, callValues, noteOf, OUTCOMES, saveCall } from "../../app/shell/lead-sheets/log-call";
import { Sheets } from "../../app/ui/generated/_shell/Sheets";
import type { Gate } from "../../app/pages/project/lead/writes";

// A29 T5: Log a call (P-17): Call only (G8 held), the server's five outcomes, one note. Calls are an injected fetch; synthetic values only.

const gate = (over: Partial<Gate> = {}): Gate => ({ may: { logCall: true } as never, viewing: false, role: "owner_admin", ...over });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Log a call", () => {
  it("posts the outcome and one note to the job's calls, with their own words folded into the note", async () => {
    const f = vi.fn(async () => json(201, { id: "c1" }));
    const r = await saveCall(f as unknown as typeof fetch, gate(), { job: "job-1", outcome: "left_message", note: " Left a voicemail ", words: "call me Friday" });
    expect(r).toEqual({ ok: true });
    const [url, init] = f.mock.calls[0] as unknown as [string, { method: string; body: string }];
    expect(url).toBe("/api/projects/job-1/calls");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ outcome: "left_message", note: "Left a voicemail — call me Friday" });
    expect(noteOf(blankCall("j"))).toBe("");
  });

  it("asks for the job and the outcome before sending, and sends nothing while viewing as someone else or without the server's yes", async () => {
    const f = vi.fn(async () => json(201, {}));
    expect(callErrors(blankCall())).toEqual({ job: "Choose the job.", outcome: "Choose how it went." });
    expect(await saveCall(f as unknown as typeof fetch, gate(), blankCall("job-1"))).toEqual({ ok: false, message: "Choose how it went." });
    const full = { job: "job-1", outcome: "answered", note: "", words: "" };
    expect(await saveCall(f as unknown as typeof fetch, gate({ viewing: true }), full)).toMatchObject({ ok: false });
    expect(await saveCall(f as unknown as typeof fetch, gate({ may: undefined }), full)).toMatchObject({ ok: false });
    expect(f).not.toHaveBeenCalled();
  });

  it("says why when the server refuses or there is no connection, and keeps nothing as saved", async () => {
    const no = await saveCall((async () => json(403, { message: "Not allowed." })) as unknown as typeof fetch, gate(), { job: "job-1", outcome: "answered", note: "", words: "" });
    expect(no).toEqual({ ok: false, message: "Not allowed." });
    const off = await saveCall((async () => { throw new TypeError("x"); }) as unknown as typeof fetch, gate(), { job: "job-1", outcome: "answered", note: "", words: "" });
    expect(off).toEqual({ ok: false, message: "Nothing was saved. There is no connection." });
  });

  it("the sheet offers Call and I called only, the five outcomes the server has, and the jobs", () => {
    expect(OUTCOMES.map((o) => o.value)).toEqual(["answered", "no_answer", "left_message", "wrong_number", "call_back_requested"]);
    const acts = { set: vi.fn(), pickOutcome: vi.fn(), save: vi.fn() };
    const bag = callValues({ F: { ...blankCall("job-1"), outcome: "no_answer" }, errs: {}, msg: "", busy: false, jobs: [{ id: "job-1", label: "P-1001 · 123 Test St" }] }, acts);
    const html = renderToStaticMarkup(Sheets(bag) as never);
    expect(html).toContain('data-sh-pop="P-17"');
    expect(html).toContain("P-1001 · 123 Test St");
    for (const w of ["Call", "I called", "Answered", "No answer", "Left message", "Wrong number", "Call back requested"]) expect(html).toContain(`>${w}<`);
    for (const w of ["I texted", "They called", "Email", "In person"]) expect(html).not.toContain(`>${w}<`);
    expect(html).toMatch(/aria-pressed="true"[^>]*><span class="kit-ind"[^>]*><\/span><span class="sc-interp">No answer/);
    const k = bag.kitC as { outcomes: { pick: () => void }[] };
    k.outcomes[2]!.pick();
    expect(acts.pickOutcome).toHaveBeenCalledWith("left_message");
    (bag.kitCSave as () => void)();
    expect(acts.save).toHaveBeenCalledTimes(1);
  });
});
