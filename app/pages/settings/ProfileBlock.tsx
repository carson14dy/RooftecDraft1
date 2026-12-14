import { useState } from "react";
import { useRevalidator } from "react-router";

import { api, ApiError } from "../../lib/api";
import { clearViewerStale, markViewerStale } from "../../lib/viewer";
import { CHANGE_PASSWORD, nameRequest, passwordRequest, UPDATE_USER } from "./profile";
import { t } from "./words";

type Line = { text: string; bad: boolean };
const NONE: Line = { text: "", bad: false };
const failed = (e: unknown): Line => ({ text: e instanceof ApiError ? e.message : t("Could not save. Check the connection and try again."), bad: true });

/**
 * "Your name" and "Change password": each person's own sign-in, shown to every signed-in member on their own profile. The generated Settings
 * board draws no such controls, so this is hand-written kit markup under the profile pane (as the Pricebook's custom prices sit under its table).
 * Both writes are Better Auth's own routes; the server's sentence shows on a refusal ("Viewing as ...: read only" while previewing, a wrong current
 * password) and "Saved." on success. Phone and sign-in email stay off: an email change needs a verification email.
 */
export function ProfileBlock(p: { name: string; online: boolean; previewing: boolean }) {
  const revalidator = useRevalidator();
  const off = !p.online || p.previewing;
  const [name, setName] = useState(p.name);
  const [nameLine, setNameLine] = useState<Line>(NONE);
  const [nameBusy, setNameBusy] = useState(false);
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [pwLine, setPwLine] = useState<Line>(NONE);
  const [pwBusy, setPwBusy] = useState(false);

  const saveName = async () => {
    if (off || nameBusy) return;
    const r = nameRequest(name);
    if (!r.ok) return setNameLine({ text: r.message, bad: true });
    setNameBusy(true);
    try {
      await api("POST", UPDATE_USER, r.body);
      setName(r.body.name);
      setNameLine({ text: t("Your change is saved."), bad: false });
      // The frame reads the viewer again, as the language switch does, so the new name shows at once.
      markViewerStale();
      void revalidator.revalidate().finally(clearViewerStale);
    } catch (e) {
      setNameLine(failed(e));
    }
    setNameBusy(false);
  };
  const savePassword = async () => {
    if (off || pwBusy) return;
    const r = passwordRequest(cur, next, again);
    if (!r.ok) return setPwLine({ text: r.message, bad: true });
    setPwBusy(true);
    try {
      await api("POST", CHANGE_PASSWORD, r.body);
      setCur("");
      setNext("");
      setAgain("");
      setPwLine({ text: t("Your change is saved."), bad: false });
    } catch (e) {
      setPwLine(failed(e));
    }
    setPwBusy(false);
  };

  return (
    <section id="st-profile-sign-in" data-testid="settings-profile-sign-in" aria-label={t("Your sign-in")}>
      <form className="pg-blk" onSubmit={(e) => { e.preventDefault(); void saveName(); }}>
        <h3 className="kit-h3">{t("Your name")}</h3>
        <label className="sv-lab">
          {t("Name shown")}
          <input className="sv-fld sv-f" type="text" autoComplete="name" maxLength={100} value={name} disabled={off} onChange={(e) => { setName(e.target.value); setNameLine(NONE); }} />
        </label>
        {nameLine.text ? <p className={nameLine.bad ? "sv-err" : "kit-p"} role={nameLine.bad ? "alert" : "status"} data-testid="settings-name-line">{nameLine.text}</p> : null}
        <div className="kit-row">
          <button type="submit" className="kit-act sv-f" disabled={off || nameBusy}>{t("Save")}</button>
        </div>
      </form>
      <form className="pg-blk" onSubmit={(e) => { e.preventDefault(); void savePassword(); }}>
        <h3 className="kit-h3">{t("Change password")}</h3>
        <label className="sv-lab">
          {t("Current password")}
          <input className="sv-fld sv-f" type="password" autoComplete="current-password" value={cur} disabled={off} onChange={(e) => { setCur(e.target.value); setPwLine(NONE); }} />
        </label>
        <label className="sv-lab">
          {t("New password")}
          <input className="sv-fld sv-f" type="password" autoComplete="new-password" value={next} disabled={off} onChange={(e) => { setNext(e.target.value); setPwLine(NONE); }} />
        </label>
        <label className="sv-lab">
          {t("New password again")}
          <input className="sv-fld sv-f" type="password" autoComplete="new-password" value={again} disabled={off} onChange={(e) => { setAgain(e.target.value); setPwLine(NONE); }} />
        </label>
        <p className="kit-p kit-muted">{t("Saving signs you out everywhere else.")}</p>
        {pwLine.text ? <p className={pwLine.bad ? "sv-err" : "kit-p"} role={pwLine.bad ? "alert" : "status"} data-testid="settings-password-line">{pwLine.text}</p> : null}
        <div className="kit-row">
          <button type="submit" className="kit-act sv-f" disabled={off || pwBusy}>{t("Save")}</button>
        </div>
      </form>
      <p className="kit-p kit-muted">{t("Phone and sign-in email cannot be changed here yet.")}</p>
    </section>
  );
}
