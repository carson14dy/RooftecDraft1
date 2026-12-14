// A6: each kit rule the sample build hands to the kit (app/sample/kit.ts) against the pinned design's own logic, on the
// sample registry, action by action. For Settings (rewritten, A50b) "the design's logic" is the sample's class (app/sample/settings-client.ts,
// the live values builder on the design's shell logic), run with and without the kit: the pinned legacy Settings logic is gone. Each case runs twice on freshly loaded modules (the design logic keeps its story
// facts in module memory, so the two runs never share them): once on the design's logic alone, once with the kit's
// pieces behind it (withKit), at the same frozen clock. The state after the same presses and the values the board
// draws (functions left out) must be the same. The markup tests (popups.test.ts) and the pixel gate (tests/visual)
// check what is drawn; this checks what the rules do on presses, keys, drags and timers, and the values no picture shows.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { rewrittenLogic } from "./rewritten-logic";
import { boardProps, type BoardMeta, type LogicClass } from "../../app/ui/dc";
import { DOCS, JOB_ORDER } from "../../fixtures/canvas/registry";

type Any = Record<string, any>;
const screens = import.meta.glob<{ meta: BoardMeta }>("../../app/ui/generated/*.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/*.logic.ts");
/** A board's logic: the design's, or for Settings (rewritten, A50b) the sample's class on the design's shared shell logic. */
const logicOf = async (name: string): Promise<LogicClass> => (name === "Settings" || name === "Project-Production" || name === "Project-Agreement" || name === "Document" ? rewrittenLogic(name, logics) : (await logics[`../../app/ui/legacy/${name}.logic.ts`]!()).default);
const T0 = new Date("2026-11-25T15:00:00-06:00");
const VIEWERS = ["owner", "pm", "sales-gabe", "sales-eli", "gc"];
/** Each pair of runs loads a board's modules afresh; a test with many runs gets its own limit (as in popups.test.ts). */
const SLOW_MS = 60_000;

/** A value without its functions, as plain data. */
const plain = (x: unknown) => JSON.parse(JSON.stringify(x ?? null, (_k, v) => (typeof v === "function" ? undefined : v)));

/** A key press as the map's handler reads it. */
const key = (k: string, shiftKey = false) => ({ key: k, shiftKey, currentTarget: null, preventDefault() {} });

/**
 * One run of `act` on board `name`: the design's logic alone (`kit` false) or with the kit behind it. Returns what act
 * returns, the state after it, and the values the board draws then.
 */
async function run(name: string, kit: boolean, props: Any, patch: Any, act: (l: Any) => unknown): Promise<{ out: unknown; state: unknown; vals: unknown }> {
  vi.resetModules();
  vi.setSystemTime(T0);
  const s = await screens[`../../app/ui/generated/${name}.tsx`]!();
  const L = await logicOf(name);
  const C = kit ? (await import("../../app/sample/kit")).withKit(L) : L;
  const l = new C(boardProps(s.meta, props)) as unknown as Any;
  l.state = { ...l.state, ...patch };
  const out = await act(l);
  vi.advanceTimersByTime(10_000);
  return { out: plain(out), state: plain(l.state), vals: plain(l.renderVals()) };
}

/** The same presses on the design's logic and on the kit's: the same result, state and values. */
async function same(name: string, props: Any, patch: Any, act: (l: Any) => unknown, what = "") {
  const design = await run(name, false, props, patch, act);
  const ours = await run(name, true, props, patch, act);
  expect(ours.out, `${what}: what the presses returned`).toEqual(design.out);
  expect(ours.state, `${what}: the state after the presses`).toEqual(design.state);
  expect(ours.vals, `${what}: the values drawn after the presses`).toEqual(design.vals);
  return design;
}

/** Waits for the design's setTimeout-driven presses (K5's 450 ms and the like). */
const tick = (ms = 1000) => vi.advanceTimersByTime(ms);

/**
 * The board's setState runs its callback at once, as a drawn board's does after its re-render (an undrawn logic drops
 * it), so a Confirm's or a Save's action (run in the callback) is seen. Both runs get the same.
 */
function withCallbacks(l: Any) {
  const ss = l.setState.bind(l) as (p: unknown) => void;
  l.setState = (p: unknown, cb?: () => void) => {
    ss(p);
    cb?.();
  };
}

/** What a sheet's state says after a press: its errors, message, focus, busy and stale fields, and whether it is open. */
const sheet = (l: Any) => {
  const st = l.state as Any;
  return plain({ kitE: st.kitE, kitMsg: st.kitMsg, kitFocus: st.kitFocus, kitBusy: st.kitBusy, kitStale: st.kitStale, kitStaleOk: st.kitStaleOk, shPop: st.shPop, kitF: st.kitF });
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, 16));
  vi.stubGlobal("cancelAnimationFrame", (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the kit's rules do what the pinned design's logic does (A6)", () => {
  it("K17 map: zoom, keys and drag, and the status message a zoom or a move clears", async () => {
    const seqs: [string, (l: Any) => void][] = [
      ["Zoom in, Enter without a building, minus", (l) => {
        l.renderVals().kitMapIn();
        l.renderVals().kitMapKey(key("Enter"));
        expect(l.renderVals().kitMap.status).toMatch(/^Press an arrow key to pick a building first\./);
        l.renderVals().kitMapKey(key("-"));
      }],
      ["Zoom in, Enter, Shift and an arrow", (l) => {
        l.renderVals().kitMapIn();
        l.renderVals().kitMapKey(key("Enter"));
        l.renderVals().kitMapKey(key("ArrowRight", true));
      }],
      ["Enter at the town level, plus, the arrows through the buildings, Enter on one", (l) => {
        l.renderVals().kitMapKey(key("Enter"));
        l.renderVals().kitMapKey(key("+"));
        for (const k of ["ArrowDown", "ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "ArrowLeft"]) l.renderVals().kitMapKey(key(k));
        l.renderVals().kitMapKey(key("Enter"));
      }],
      ["Shift and every arrow at each level, zoom out past the town", (l) => {
        for (const z of ["=", "=", "+"]) {
          for (const k of ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "ArrowDown"]) l.renderVals().kitMapKey(key(k, true));
          l.renderVals().kitMapKey(key(z));
        }
        for (const z of ["-", "_", "-", "-"]) l.renderVals().kitMapKey(key(z));
      }],
      ["a press that moves less than a drag, then a drag", (l) => {
        l.renderVals().kitMapIn();
        l.renderVals().kitMapKey(key("Enter"));
        const tgt = { setPointerCapture() {}, releasePointerCapture() {} };
        l.renderVals().kitMapDown({ target: null, clientX: 100, clientY: 100, currentTarget: tgt, pointerId: 1 });
        l.renderVals().kitMapMove({ clientX: 103, clientY: 102 });
        tick(50);
        l.renderVals().kitMapMove({ clientX: 160, clientY: 140 });
        tick(50);
        l.renderVals().kitMapUp({ clientX: 160, clientY: 140, currentTarget: tgt, pointerId: 1 });
      }],
    ];
    for (const [what, act] of seqs) {
      const r = await same("_Shell", { viewAs: "owner" }, {}, act, what);
      expect((r.state as Any).kitMapV, what).toBeDefined();
    }
  }, SLOW_MS);

  it("K3 connection: which sheets refuse offline and which queue on the phone", async () => {
    const ids = ["P-60", "P-68", "P-72", "P-73", "P-75", "P-76", "P-79", "P-89", "P-90", "P-98", "P-102", "P-94", "P-120", "K6", "P-18", ""];
    const act = (l: Any) => {
      const out: unknown[] = [];
      for (const id of ids)
        for (const shPhone of [false, true])
          for (const checkin of [false, true]) {
            l.state = { ...l.state, shPop: id, shPhone, kitDeliv: { mode: checkin ? "checkin" : "" }, kitReason: { offAct: "Declining the request" } };
            out.push([id, shPhone, checkin, l.kitOff()]);
          }
      return out;
    };
    for (const connection of ["online", "offline"]) await same("_Shell", { viewAs: "owner", connection }, {}, act, connection);
  }, SLOW_MS);

  it("K4 stale edit: Reload latest and Keep my text", async () => {
    const patch = { shPop: "P-18", kitStale: true, kitF: { title: "Typed over" }, shDirty: true };
    for (const press of ["kitStaleReload", "kitStaleKeep"]) {
      await same("_Shell", { viewAs: "owner", conflict: true }, patch, (l) => {
        l._kitF0 = { title: "On file" };
        l.renderVals()[press]();
      }, press);
    }
  }, SLOW_MS);

  it("K8 hand-off consent for every contact, channel and kind", async () => {
    const act = (l: Any) => {
      const out: unknown[] = [];
      for (const job of JOB_ORDER as string[])
        for (const to of [...(l.kitContacts(job) as Any[]), undefined])
          for (const channel of ["Text from my phone", "Email from my mailbox", "Paper, in person"])
            for (const kind of ["message", "document"])
              for (const R of ["owner", "pm", "sales"]) out.push(l.kitHandChecks({ id: "x", kind, job, channel, to, label: "Paper copy" }, R));
      return out;
    };
    await same("_Shell", { viewAs: "owner" }, {}, act, "kitHandChecks");
  }, SLOW_MS);

  it("K8 send sheet: who can be reached, the link's last day, and one send per opening", async () => {
    const docs = (DOCS as { id: string }[]).map((d) => d.id);
    // The values for every document, viewer, last day and connection.
    for (const viewAs of ["owner", "sales-gabe", "gc"])
      for (const connection of ["online", "offline"])
        await same("_Shell", { viewAs, connection }, {}, (l) => {
          const out: unknown[] = [];
          for (const doc of docs)
            for (const until of ["", "soon", "Nov 30, 2026"])
              for (const sent31 of [false, true]) {
                l.state = { ...l.state, shPop: "P-31", kitSend: { doc }, kitF: { ...l.kitBlank(), until, sent31 } };
                out.push(plain(l.renderVals().kitS31));
              }
          return out;
        }, `${viewAs} ${connection}`);
    // The presses: each send button, with the last day missing, not a date, a date, and after a send.
    for (const doc of ["contract-1039", "quote-1041-v1", "inspection-1041"])
      for (const press of ["kitS31Email", "kitS31Mine", "kitS31Text"])
        for (const kitF of [{ until: "" }, { until: "soon" }, { until: "Nov 30, 2026" }, { until: "Nov 30, 2026", sent31: true }])
          await same("_Shell", { viewAs: "owner" }, { shPop: "P-31", kitSend: { doc } }, (l) => {
            l.state = { ...l.state, kitF: { ...l.kitBlank(), ...kitF } };
            l.renderVals()[press]();
            tick();
            l.renderVals()[press]();
            tick();
          }, `${doc} ${press} ${JSON.stringify(kitF)}`);
  }, SLOW_MS * 4);

  it("K8 delivery rows: the pill and what each row offers, for every status and viewer", async () => {
    const statuses = ["Queued", "Draft", "Handed", "Failed", "Sent", "Delivered", "Handed over", "Not delivered", "Held back"];
    const kitDel = statuses.flatMap((status, i) => [
      { id: "s" + i, label: "Row " + i, channel: "Text from my phone", status, link: true, doc: "contract-1039", job: "P-1039", note: "" },
      { id: "t" + i, label: "Row " + i, channel: "Email from my mailbox", status, link: false, doc: null, job: "P-1041", note: "" },
    ]);
    for (const viewAs of VIEWERS) await same("_Shell", { viewAs }, { kitDel }, () => null, viewAs);
  }, SLOW_MS);

  it("K9 photo tiles: Upload now and Retry, online and offline, and Retake with Undo", async () => {
    for (const connection of ["online", "offline"]) {
      await same("_Shell", { viewAs: "owner", connection }, { kitTiles: [{ id: "t1", subject: "front", state: "phone" }, { id: "t2", subject: "side", state: "failed" }] }, (l) => {
        const v = l.renderVals();
        v.kitTileList[0].send();
        v.kitTileList[1].retry();
        tick(200);
        expect(l.state.kitTiles.map((t: Any) => t.state)).toEqual(connection === "offline" ? ["failed", "failed"] : ["uploading", "uploading"]);
        tick(2000);
      }, `upload ${connection}`);
    }
    await same("_Shell", { viewAs: "owner" }, {}, (l) => {
      l.renderVals().kitTileList[1].retake();
      expect(l.state.kitTiles).toHaveLength(6);
      l.renderVals().shToastUndoDo?.();
    }, "retake");
    for (const viewAs of VIEWERS) await same("_Shell", { viewAs }, { kitTiles: ["phone", "uploading", "uploaded", "backed", "failed", "limit"].map((state, i) => ({ id: "x" + i, subject: "s" + i, state })) }, () => null, `tiles ${viewAs}`);
  }, SLOW_MS);

  it("K12 job address: the job, the popup and the section an address names", async () => {
    for (const hash of ["#job=P-1036&tab=quote&s=track", "#job=P-9999", "#job=%E0%A4%A", "", "#job=P-1032&open=P-31"]) {
      vi.stubGlobal("window", { location: { hash }, addEventListener() {}, removeEventListener() {} });
      await same("Project-Closeout", { viewAs: "owner" }, {}, (l) => {
        l.kitHashGo(false);
        tick(100);
        return l.kitHashRead();
      }, hash);
    }
    // The addresses the design writes for the frame's tabs end in the kit's job hash, for every job.
    const { jobHash } = await import("../../app/kit/JobHash");
    const r = await run("Project-Closeout", false, { viewAs: "owner" }, {}, (l) => (JOB_ORDER as string[]).flatMap((job) => (l.kitFrTabs() as [string][]).map(([t]) => [job, l.kitFrTabHref(t, job)])));
    for (const [job, href] of r.out as [string, string][]) expect(href.slice(href.indexOf("#")), href).toBe(jobHash({ job }));
  }, SLOW_MS);

  it("K14 next number, K15 role line and gate, and the project frame's tabs, for every viewer", async () => {
    for (const viewAs of VIEWERS) {
      for (const name of ["_Shell", "Reports", "Settings", "Project-Lead", "Project-Closeout", "Survey2-Project", "Survey2-Quote", "Project-Payments"]) {
        const r = await same(name, { viewAs }, {}, () => null, `${name} as ${viewAs}`);
        if (name === "_Shell") expect((r.vals as Any).pgNextP).toMatch(/^P-\d{4} is the next number\./);
      }
    }
  }, SLOW_MS * 2);

  it("K15 page gate: the shell values' gate and panel words on every board, for every viewer", async () => {
    // shVals() itself, not the drawn values: a board may set the gate again after it (Reports does, for Sales'
    // replies), so neither a picture nor renderVals() holds the kit's decision on every board. 28 boards with a logic of the shell's own kind (SignIn's was rewritten in A24 and has none; Settings' stands on the shell logic, A50b), 5 viewers.
    const names = Object.keys(screens).map((k) => k.replace(/^.*\/(.+)\.tsx$/, "$1")).filter((n) => logics[`../../app/ui/legacy/${n}.logic.ts`] || n === "Settings" || n === "Project-Production" || n === "Project-Agreement" || n === "Document");
    const gate = async (name: string, kit: boolean) => {
      vi.resetModules();
      vi.setSystemTime(T0);
      const s = await screens[`../../app/ui/generated/${name}.tsx`]!();
      const L = await logicOf(name);
      const C = kit ? (await import("../../app/sample/kit")).withKit(L) : L;
      return VIEWERS.map((viewAs) => plain((new C(boardProps(s.meta, { viewAs })) as unknown as Any).shVals()));
    };
    const denied: string[] = [];
    for (const name of names) {
      const design = await gate(name, false);
      const ours = await gate(name, true);
      VIEWERS.forEach((viewAs, i) => {
        const d = design[i] as Any;
        expect(ours[i], `${name} as ${viewAs}`).toEqual(d);
        expect(typeof d.shPageDenied, `${name} as ${viewAs}: the gate is set`).toBe("boolean");
        if (d.shPageDenied) denied.push(`${name} as ${viewAs}`);
      });
    }
    expect(names).toHaveLength(28);
    // Not vacuous: the denied pages, the General contractor's phones and Reports among them.
    expect(denied).toEqual(expect.arrayContaining(["Canvass-Phone as gc", "Field-Sales as gc", "Reports as gc"]));
    expect(denied.length).toBeLessThan(names.length * VIEWERS.length);
  }, SLOW_MS * 2);

  it("K6 reason dialog: Confirm refused without a reason, a pick clears the errors, and one action for two presses", async () => {
    const asks: [string, Any][] = [
      ["no list", { title: "Decline the booking request", label: "Reason for declining", confirm: "Decline" }],
      ["a list", { title: "Retire job", list: ["Went with another roofer", "Price too high", "Other"], offAct: "Retiring a job" }],
    ];
    const fields: Any[] = [{}, { text: "" }, { text: "   " }, { list: "" }, { list: "Other" }, { list: "Other", text: "  " }, { list: "Other", text: "Storm moved on" }, { list: "Price too high" }, { text: "Double booked" }];
    for (const connection of ["online", "offline"])
      for (const conflict of [false, true])
        for (const [what, cfg] of asks)
          for (const f of fields) {
            const r = await same("_Shell", { viewAs: "owner", connection, conflict }, {}, (l) => {
              withCallbacks(l);
              const calls: unknown[] = [];
              l.kitReasonOpen(cfg, null, (r: string, t: string) => calls.push([r, t]));
              l.state = { ...l.state, kitF: { ...l.state.kitF, ...f } };
              const out: unknown[] = [];
              // two presses at once, then K5's 450 ms
              l.renderVals().kitRConfirm();
              l.renderVals().kitRConfirm();
              out.push(sheet(l));
              tick(450);
              out.push(sheet(l), [...calls]);
              // after a refusal: pick each listed reason (the errors clear), then Confirm again
              for (const x of (l.renderVals().kitR?.list ?? []) as Any[]) {
                x.pick();
                out.push(sheet(l));
              }
              l.renderVals().kitRConfirm();
              tick(450);
              out.push(sheet(l), [...calls]);
              return out;
            }, `${what} ${JSON.stringify(f)} ${connection} conflict ${conflict}`);
            // The presses reached the action: a reason given, with no stale record, runs it once for two presses; offline
            // only a dialog with no offline rule (no offAct) runs it.
            const done = (r.out as unknown[][])[2] as unknown[];
            const given = what === "no list" ? !!String(f.text ?? "").trim() : f.list === "Price too high" || (f.list === "Other" && !!String(f.text ?? "").trim());
            expect(done, `${what} ${JSON.stringify(f)} ${connection} conflict ${conflict}`).toHaveLength(given && (connection === "online" || !cfg.offAct) && !conflict ? 1 : 0);
          }
  }, SLOW_MS * 4);

  it("K7 evidence sheet: each field missing, a refused file kept refused, and one save for two presses", async () => {
    const file = (name: string, type: string, size: number) => ({ target: { files: [{ name, type, size }] } });
    const picks = [
      ["none", null],
      ["wrong type", file("quote.docx", "application/msword", 10)],
      ["over 50 MB", file("quote v1.pdf", "application/pdf", 51 * 1048576)],
      ["another version", file("quote v2.pdf", "application/pdf", 2048)],
      ["accepted", file("quote v1.pdf", "application/pdf", 2048)],
      ["accepted, no version in its name", file("signed.jpg", "image/jpeg", 3 * 1048576)],
    ] as const;
    const fields: Any[] = [{}, { came: "Signed PDF returned" }, { when: "" }, { when: "yesterday" }, { came: "Paper signed in person", when: "Nov 14, 10:12 am" }];
    for (const conflict of [false, true])
      for (const [what, pick] of picks)
        for (const f of fields) {
          const r = await same("_Shell", { viewAs: "owner", conflict }, {}, (l) => {
            withCallbacks(l);
            const calls: unknown[] = [];
            l.kitEvOpen({ what: "Signed copy of quote v1", version: 1 }, null, (r: unknown) => calls.push(r));
            const out: unknown[] = [];
            if (pick) l.renderVals().kitEvFile(pick);
            out.push(sheet(l));
            l.state = { ...l.state, kitF: { ...l.state.kitF, ...f } };
            l.renderVals().kitEvSave();
            l.renderVals().kitEvSave();
            out.push(sheet(l));
            tick(450);
            out.push(sheet(l), [...calls]);
            // a refused file stays refused: the accepted file chosen after it, then Save
            l.renderVals().kitEvFile(file("quote v1.pdf", "application/pdf", 2048));
            l.renderVals().kitEvSave();
            tick(450);
            out.push(sheet(l), [...calls]);
            return out;
          }, `${what} ${JSON.stringify(f)} conflict ${conflict}`);
          const done = (r.out as unknown[][])[3] as unknown[];
          const ok = (what === "accepted" || what.startsWith("accepted,")) && !!f.came && (f.when === undefined || /\d/.test(String(f.when)));
          expect(done, `${what} ${JSON.stringify(f)} conflict ${conflict}`).toHaveLength(ok && !conflict ? 1 : 0);
        }
  }, SLOW_MS * 4);

  it("K3 and K4 kitSave: refused offline where a sheet has an offline rule, queued on the phone, the stale alert once", async () => {
    for (const connection of ["online", "offline"])
      for (const conflict of [false, true])
        for (const [shPop, shPhone] of [["P-68", false], ["P-79", false], ["P-79", true], ["P-18", false], ["K6", false]] as const)
          await same("_Shell", { viewAs: "owner", connection, conflict }, { shPop, shPhone, kitReason: { offAct: "Declining the request" } }, (l) => {
            const ran: number[] = [];
            l.kitSave(() => ran.push(1));
            const first = sheet(l);
            l.kitSave(() => ran.push(2));
            l.renderVals().kitStaleKeep();
            l.kitSave(() => ran.push(3));
            return [first, sheet(l), ran];
          }, `${shPop} phone ${shPhone} ${connection} conflict ${conflict}`);
  }, SLOW_MS * 2);

  it("K2 Retry: pressed twice, loading at once and through 900 ms, then the list again", async () => {
    for (const [name, ready] of [["Project-Closeout", "pgReady"], ["Pipeline", "pgReady"], ["Index", "pgReady"]] as const)
      for (const panelState of ["unavailable", "loading", "first use", "ready"])
        await same(name, { viewAs: "owner", panelState }, {}, (l) => {
          const snap = () => {
            const v = l.renderVals();
            return [v[ready], v.pgLoading, v.pgUnavailable ?? v.pgUnavail, v.pgFirst, l.state.shPanelRetry];
          };
          const out: unknown[] = [snap()];
          l.renderVals().pgRetry();
          l.renderVals().pgRetry();
          out.push(snap());
          tick(450);
          out.push(snap());
          tick(449);
          out.push(snap());
          tick(2);
          out.push(snap());
          return out;
        }, `${name} ${panelState}`);
  }, SLOW_MS * 2);

  it("K8 record line: the drawn rows read as the design draws them; a typed date and time stays as typed", async () => {
    const rows = (l: Any) => [
      ...((l.state.kitDel ?? []) as Any[]),
      ...["10:14 am", "4 pm", "Fri 4:30 pm", "Nov 12, 4:30 pm"].flatMap((at, i) =>
        ["Email from the app", "Email from my mailbox", "Text from my phone", "Paper, in person"].map((channel) => ({ id: "r" + i, by: "carson", at, channel, note: "Sent " + at, status: "Sent" })),
      ),
      { id: "n", by: "carson", at: "10:14 am", channel: "Email from the app", note: "Sent by email by Gabe, Nov 14, 10:42 am" },
      { id: "nb", by: "nobody", at: "10:14 am", note: "Sent 10:14 am" },
      { id: "na", by: "carson", at: "", note: "Sent" },
    ];
    for (const viewAs of VIEWERS) await same("_Shell", { viewAs }, {}, (l) => rows(l).map((r) => l.kitRecLine(r)), viewAs);
    // The design's fault (open items, row C7), which the kit does not carry: a typed "11/12 4:30 pm" got the day in front.
    const typed = { id: "t", by: "carson", at: "11/12 4:30 pm", channel: "Text from my phone", note: "Sent 11/12 4:30 pm", status: "Sent" };
    const design = await run("_Shell", false, { viewAs: "owner" }, {}, (l) => l.kitRecLine(typed));
    const ours = await run("_Shell", true, { viewAs: "owner" }, {}, (l) => l.kitRecLine(typed));
    expect(design.out).toBe("Handed over by text by Carson, Nov 14, 11/12 4:30 pm");
    expect(ours.out).toBe("Handed over by text by Carson, 11/12 4:30 pm");
  }, SLOW_MS);

  it("K16 paper: the number line of every page of every document in the sample registry", async () => {
    const act = (l: Any) => {
      const out: string[] = [];
      for (const d of DOCS as { id: string }[])
        for (const opt of [undefined, { lang: "Español" }]) {
        const doc = l.pgDoc(d.id, opt);
        for (const p of (doc?.papers ?? []) as Any[]) {
          l.pgPaper = () => p;
          out.push(String(l.kitPaperVals(l.state).kitPaper.number));
        }
        }
      return out;
    };
    const r = await same("Document", { viewAs: "owner" }, {}, act, "Document papers");
    const lines = r.out as string[];
    // The titled papers' line names the paper ("Quote number: …"), the case the shell template's untitled paper never draws.
    expect(lines.filter((x) => / number: /.test(x)).length).toBeGreaterThan(5);
    expect(lines.some((x) => /^Número: /.test(x))).toBe(true);
  }, SLOW_MS);
});
