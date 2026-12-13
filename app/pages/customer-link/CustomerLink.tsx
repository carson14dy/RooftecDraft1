// The customer link page (A38 T2): the generated Customer-Link board (app/ui/generated/Customer-Link.tsx, bare: no office frame) drawn from the page bag (./bag.ts) on the
// public answer (./data.ts). The page has no signed-in person: its words are English, and the word lookup never asks for a company's changed words. Under the board sit
// the old page's own pieces that the board has no place for: the simulated typed-name form (counsel has not approved signing), the executed copy's and the quote's lines,
// and the page's own notices. Every sentence of them is the old page's, kept word for word.
import { useShellWords, BROWSER_SOURCES, type WordSources } from "../../shell/words";
import Board from "../../ui/generated/Customer-Link";
import { isLocked, linkBag, noteOf } from "./bag";
import { useLinkData, type LinkState } from "./data";
import { t, tp } from "./words";

// A public page has no company session: the changed words are none, so /api/words (a signed-in route) is never asked.
const PUBLIC_WORDS: WordSources = { files: BROWSER_SOURCES.files, changes: async () => ({}) };

export function CustomerLinkPage() {
  return <CustomerLinkView s={useLinkData()} />;
}

/** The page drawn from its state (the hook's answer), so a test can draw any state. */
export function CustomerLinkView({ s }: { s: LinkState }) {
  useShellWords("en", "", PUBLIC_WORDS);
  const bag = linkBag({ data: s.data, act: { agree: s.agree, view: s.view }, busy: s.busy });
  const link = typeof s.data === "object" && "link" in s.data ? s.data.link : null;
  const review = link?.purpose === "review_and_sign";
  const note = link ? noteOf(link) : null;
  const held = link !== null && s.busy && !isLocked(link);
  return (
    <div data-sh-words style={{ display: "contents" }} className={[link && !review ? "cl-docs" : "", held ? "cl-held" : ""].filter(Boolean).join(" ") || undefined}>
      {Board(bag)}
      {link ? (
        <div className="cl-extra">
          {link.simulated && review ? (
            <>
              <p className="pg-card pg-note" role="note" data-testid="simulated-banner">
                <span>
                  <b>{t("SIMULATED SIGNING: this page does not sign anything.")}</b> {`Wording ${link.wording}.`} {t("Your contractor will send the paper to sign and return.")}
                </span>
              </p>
              {link.consented ? (
                s.signed !== null || link.signed ? (
                  <section className="pg-card">
                    <p className="pg-done" role="status" data-testid="signed-note">
                      {s.signed || tp("Recorded as a simulated signature ({1}, {2}). It does not sign the agreement.", link.signed?.typedName ?? "", link.signed?.at ?? "")}
                    </p>
                  </section>
                ) : s.signHeld ? null : (
                  <section className="pg-card">
                    <form aria-label={t("Type your name")} onSubmit={s.sign}>
                      <h2>{t("Typed name (simulated)")}</h2>
                      <p>{t("This records a simulated signature only. It does not sign the agreement; your contractor will send the paper to sign.")}</p>
                      <label className="cl-field" htmlFor="typed-name">
                        {t("Your full name")}
                        <input id="typed-name" name="typed-name" required maxLength={120} autoComplete="name" />
                      </label>
                      <button type="submit" className="sv-btn sv-pri sv-f pg-big" disabled={s.busy}>
                        {t("Record my typed name")}
                      </button>
                    </form>
                  </section>
                )
              ) : null}
            </>
          ) : null}
          {note === "executed" ? <p className="pg-note">{tp("Your copy of the signed agreement. Keep it for your records - {1}.", link.wording)}</p> : null}
          {note === "print" ? <p className="pg-note">{tp("Print, sign and return as your contractor asks - {1}.", link.wording)}</p> : null}
          {s.notice ? <p className="pg-note">{s.notice}</p> : null}
          {s.actionError ? (
            <p className="pg-note cl-error" role="alert">
              {s.actionError}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
