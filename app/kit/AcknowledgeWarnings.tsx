// The acknowledge block (legal1; docs/spec/acknowledge.md): a warning the server answered with 409 "acknowledge_required" is shown with its
// sentence and an Acknowledge button; once acknowledged it stays visible as "Acknowledged by {name}, {time}" (or, for a press no request has recorded yet, "Acknowledged: recorded when you go ahead."). It never blocks: pressing the
// button is all it takes, and the page then sends the request again with the fingerprint (app/lib/acknowledge.ts withAcknowledged).
// The sentences are worded by the page (they come from the server's warning); only the button and the acknowledged line are words here.
import type { Language } from "../lib/people";
import type { Words } from "../lib/words";

import type { ShownWarning } from "../lib/acknowledge";

/** The words of the block, in the person's language (English when no word files are given). */
export function acknowledgeWords(words: Words | undefined, language: Language = "en") {
  return {
    button: words ? words.wordFor("app.acknowledge", language) : "Acknowledge",
    pending: words ? words.wordFor("app.acknowledged-recorded-when-you-go-ahead", language) : "Acknowledged: recorded when you go ahead.",
    by: (name: string, at: string): string => (words ? words.wordFor("app.acknowledged-by-x-y", language, [name, at]) : `Acknowledged by ${name}, ${at}`),
  };
}

/** The time as the person reads it: the local date and time of the ISO time, unchanged when it does not parse. */
export function acknowledgedAt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function AcknowledgeWarnings({
  warnings,
  onAcknowledge,
  busy = false,
  words,
  language = "en",
}: {
  warnings: readonly ShownWarning[];
  onAcknowledge: (fingerprint: string) => void;
  busy?: boolean;
  words?: Words;
  language?: Language;
}) {
  if (!warnings.length) return null;
  const w = acknowledgeWords(words, language);
  return (
    <div className="state-body" data-acknowledge-warnings role="group">
      {warnings.map((x) => (
        <div key={x.fingerprint} data-warning={x.key} data-acknowledged={x.acknowledged ? "true" : "false"} role={x.acknowledged ? undefined : "alert"}>
          <p className="state-message">{x.text}</p>
          {x.acknowledged ? (
            <p className="state-message">{x.acknowledged.pending ? w.pending : w.by(x.acknowledged.by, acknowledgedAt(x.acknowledged.at))}</p>
          ) : (
            <div className="state-actions">
              <button type="button" className="kit-act" disabled={busy} onClick={() => onAcknowledge(x.fingerprint)}>
                {w.button}
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
