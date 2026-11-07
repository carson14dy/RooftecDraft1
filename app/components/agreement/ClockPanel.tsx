import { addDays, formatShortDay } from "@rooftec/domain";
import type { CSSProperties } from "react";

import { type AgreementView, type ClockView, endText, midnightEnding, PENDING, walkedDayText } from "./view";

/**
 * The paperwork clock (design draft #1's signature element; S31, CLK-3 to CLK-8): the SD signing window, the FTC
 * business-day walk with Sundays and holidays skipped, and the order hold, drawn on one row of local days from the
 * transaction day. Every time is the server's local text in Central time; the lanes are drawn from the server's walked
 * days, never from the browser's clock. Mail grace (CLK-6) is unset, so the hold's end is an open dashed cell and the
 * release reads "unknown" with its ID. The whole panel is labelled with the rules pack and "pending counsel".
 */

const glyph = { alert: "M12 3 2 20h20zM12 10v4M12 17.5v.01" };

function Icon({ d }: { d: string }) {
  return (
    <svg className="icon sm" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** "Fri" over "28": the day header of one column. */
function DayHead({ day }: { day: string }) {
  const [weekday = ""] = formatShortDay(day).split(" ");
  return (
    <span className="day-head">
      <b>{weekday}</b>
      <span>{String(Number(day.slice(8)))}</span>
    </span>
  );
}

/** The columns: the transaction day, then every day to the later of the SD end day and the FTC's last day. */
function columnsOf(sd: ClockView | null, ftc: ClockView | null): string[] {
  const start = ftc?.startLocalDay ?? sd?.startLocalDay;
  if (!start) return [];
  const last = [sd?.dueLocalDay, ftc?.dueLocalDay, ...(ftc?.rule.days ?? []).map((d) => d.day)].filter((d): d is string => typeof d === "string").sort().at(-1) ?? start;
  const out: string[] = [];
  for (let d = start; d <= last && out.length < 15; d = addDays(d, 1n)) out.push(d);
  return out;
}

/** The zone sentence: the agreement's own zone, or CLK-1 when there is no agreement. */
const zoneLine = (agreement: AgreementView | null): string =>
  agreement ? `Times are local time (${agreement.timeZone}).` : "Times are in the company's time zone (CLK-1).";

export function ClockPanel({ agreement, packLine }: { agreement: AgreementView | null; packLine: string }) {
  const pill = (
    <span className="pill warn" data-testid="rules-pack-pill">
      <Icon d={glyph.alert} />
      {packLine.replace(/^Rules pack v(\S+) - (.*)$/, "Rules pack v$1, $2")}
    </span>
  );
  const clocks = agreement?.clocks;
  if (!agreement || agreement.state === "voided" || !clocks || !clocks.started) {
    return (
      <section className="panel clock-panel" aria-labelledby="clock-h" data-testid="clock-panel">
        <header>
          <div>
            <h2 id="clock-h">Cancellation windows and order hold</h2>
            <p>{zoneLine(agreement)}</p>
          </div>
          {pill}
        </header>
        <p className="clock-note" data-testid="clock-not-started">
          {clocks && !clocks.started ? clocks.note : "Windows start when the agreement is executed"}. Orders stay held until then: no executed agreement.
        </p>
      </section>
    );
  }
  const { sd, ftc, hold, refund } = clocks;
  const cols = columnsOf(sd, ftc);
  const walked = new Map((ftc?.rule.days ?? []).map((d) => [d.day, d]));
  const sdEnd = endText(sd);
  const ftcEnd = ftc?.dueLocalDay ? { known: true, text: midnightEnding(ftc.dueLocalDay) } : endText(ftc);
  const holdEnd = endText(hold);
  const released = agreement.hold.released;
  const cancelled = agreement.state === "cancelled";
  const tableGap = agreement.hold.reasons.includes("holiday_table_gap") || ftc?.ends.known === false;
  const style = { "--cols": String(Math.max(cols.length, 1)) } as CSSProperties;
  return (
    <section className="panel clock-panel" aria-labelledby="clock-h" data-testid="clock-panel">
      <header>
        <div>
          <h2 id="clock-h">Cancellation windows and order hold</h2>
          <p>{zoneLine(agreement)} Each window is {PENDING}.</p>
        </div>
        {pill}
      </header>
      <div className="clock-answer">
        <p>
          Last window end: <b data-testid="ftc-end">{ftcEnd.text}</b>
        </p>
      </div>
      <p className="clock-note">
        {cancelled ? (
          <b>Cancelled by the customer: orders are blocked for good.</b>
        ) : released ? (
          <>
            <b>Hold released {released.at ?? ""}</b>
            {released.kind === "owner_override" ? ` by an Owner override${released.name ? ` (${released.name})` : ""}: ${released.overrideReason ?? ""}` : " at the computed release time."}
          </>
        ) : holdEnd.known ? (
          <>
            Order and dispatch stay held until <b>{holdEnd.text}</b>.
          </>
        ) : tableGap ? (
          <>A cancellation window cannot be computed: the rules pack's holiday table (CLK-5) does not cover these dates, so the release time is unknown and no override is possible until a newer rules pack covers them - {PENDING}.</>
        ) : (
          <>
            Order and dispatch stay held until both windows end, plus mail grace. <b>Mail grace is not set (CLK-6)</b>, so the release time is unknown. An Owner
            override after both windows end records a reason.
          </>
        )}
      </p>

      <div className="clock-lanes" style={style}>
        <div className="lane-grid day-row" aria-hidden="true">
          {cols.map((d) => (
            <DayHead key={d} day={d} />
          ))}
        </div>

        <div className="lane" data-testid="lane-sd">
          <div className="lane-head">
            <span>
              <b>SD right to cancel</b>
              <span className="rule">CLK-3: {sd?.rule.elapsedHours ? `${sd.rule.elapsedHours} elapsed hours from execution` : "unknown (CLK-3)"}</span>
            </span>
            <span className={`end${sdEnd.known ? "" : " unknown-end"}`} data-testid="sd-end">
              Ends {sdEnd.text}
            </span>
          </div>
          <div className="lane-grid" aria-hidden="true">
            {cols.map((d) => (
              <span key={d} className={`cell${sd?.dueLocalDay && d <= sd.dueLocalDay ? " run" : ""}${d === sd?.dueLocalDay ? " last" : ""}`} />
            ))}
          </div>
        </div>

        <div className="lane" data-testid="lane-ftc">
          <div className="lane-head">
            <span>
              <b>FTC cooling-off</b>
              <span className="rule">CLK-4: {ftc?.rule.businessDays ? `${ftc.rule.businessDays} business days` : "unknown (CLK-4)"}, Saturday counts; Sundays and holidays skipped (CLK-5)</span>
            </span>
            <span className={`end${ftcEnd.known ? "" : " unknown-end"}`}>Ends {ftcEnd.text}</span>
          </div>
          <div className="lane-grid" aria-hidden="true">
            {cols.map((d, i) => {
              const w = walked.get(d);
              const skipped = w && w.kind !== "business";
              return (
                <span key={d} className={`cell${w && !skipped ? " run" : ""}${skipped ? " skip" : ""}${i === 0 ? " start" : ""}${d === ftc?.dueLocalDay ? " last" : ""}`}>
                  <small>{i === 0 ? "Day 0" : w ? (skipped ? "Skip" : `Day ${w.n}`) : ""}</small>
                </span>
              );
            })}
          </div>
          {ftc?.rule.days ? (
            <ol className="walk" data-testid="ftc-walk" aria-label="The FTC business-day walk">
              <li>
                {formatShortDay(ftc.startLocalDay)}: the transaction day (day 0)
              </li>
              {ftc.rule.days.map((d) => (
                <li key={d.day} data-kind={d.kind}>
                  {formatShortDay(d.day)}: {walkedDayText(d)}
                </li>
              ))}
            </ol>
          ) : null}
        </div>

        <div className="lane" data-testid="lane-hold">
          <div className="lane-head">
            <span>
              <b>Order and dispatch hold</b>
              <span className="rule">CLK-7: both windows, then mail grace (CLK-6)</span>
            </span>
            <span className={`end${holdEnd.known || released || cancelled ? "" : " unknown-end"}`} data-testid="hold-end">
              {cancelled ? "Never: cancelled" : released ? `Released ${released.at ?? ""}` : holdEnd.known ? `Release: ${holdEnd.text}` : `Release: unknown - ${hold?.ends.known === false ? (hold.ends.reason ?? "no reason recorded") : "not recorded"}`}
            </span>
          </div>
          <div className="lane-grid hold-grid" aria-hidden="true">
            {cols.map((d) => (
              <span key={d} className="cell hold" />
            ))}
            {!holdEnd.known && !released && !cancelled ? <span className="cell open">?</span> : null}
          </div>
        </div>
      </div>

      <div className="clock-legend" aria-hidden="true">
        <span>
          <i className="sw left" />
          Window open
        </span>
        <span>
          <i className="sw skipcell" />
          Sunday or holiday: not a business day
        </span>
        <span>
          <i className="sw hold" />
          Hold
        </span>
        <span>
          <i className="sw unk" />
          Mail grace: not set
        </span>
      </div>
      {refund ? (
        <p className="refund-line" data-testid="refund-line">
          <b>Refund due by</b> {endText(refund).text} - {PENDING} (CLK-8)
        </p>
      ) : null}
      <div className="denial">
        <b>SD insurer-denial window</b>
        <span data-testid="insurer-denial">{clocks.insurerDenial}</span>
      </div>
    </section>
  );
}
