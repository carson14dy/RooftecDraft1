/**
 * Cold-launch landing for the installed app (PWA landing fix). The manifest starts at "/", where the office layout
 * lands each role. An older home-screen icon keeps the start_url it read at install ("/crew"), so the crew page
 * sends a non-crew member home when the app was opened that way. A deliberate visit (a link, a reload) is left alone.
 */

/** Must match HOME_MARKER in public/sw.js. */
export const HOME_MARKER = "/__rooftec-home";

export interface Launch {
  standalone: boolean;
  loadedPath: string;
  navType: string;
  referrer: string;
}

/** True when the document was opened straight from the home-screen icon at /crew. */
export function isColdCrewLaunch(l: Launch): boolean {
  return l.standalone && l.loadedPath === "/crew" && l.navType === "navigate" && l.referrer === "";
}

/** Where to send a non-crew member who cold-launched at /crew; null to stay. */
export function coldLaunchHome(input: Launch & { role: string | undefined }): string | null {
  if (!isColdCrewLaunch(input)) return null;
  if (!input.role || input.role === "crew") return null;
  return "/";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Owner finish (Carson, 2026-12-14): the crew phone is parked, so the Owner who opens /crew goes to the office: the
 * job's Production tab when the address carries a UUID-shaped ?job=, else the Dashboard. Null for every other role, and
 * null while this device still holds photos not yet on the server (photo contract): the Owner who signs in on a crew
 * phone recovers the photos kept there on this page, so it must not send him away before they upload.
 */
export function ownerCrewHome(role: string | undefined, job: string | null, unsentPhotos = 0): string | null {
  if (role !== "owner_admin" || unsentPhotos > 0) return null;
  return job && UUID.test(job) ? `/projects/${job}/production` : "/";
}

/**
 * Owner 7 (Carson, 2026-12-15: no cream screen on the Owner's launch). The server answers the Owner's document request
 * for /crew with a redirect, before any page is drawn. Photos waiting live in IndexedDB, which the server cannot see,
 * so the phone mirrors "photos waiting" in this cookie (not HttpOnly) and the server lets /crew draw while it is set.
 */
export const PHOTOS_WAITING_COOKIE = "rooftec_photos_waiting";

/** True when the Cookie header carries rooftec_photos_waiting=1. */
export function photosWaitingFromCookie(cookieHeader: string | undefined | null): boolean {
  if (!cookieHeader) return false;
  return cookieHeader.split(";").some((part) => part.trim() === `${PHOTOS_WAITING_COOKIE}=1`);
}

/** Server side: where a document request for /crew goes before any HTML; null lets the page draw. */
export function crewDocumentRedirect(role: string | undefined, search: string, cookieHeader: string | undefined | null): string | null {
  return ownerCrewHome(role, new URLSearchParams(search).get("job"), photosWaitingFromCookie(cookieHeader) ? 1 : 0);
}

/** Browser side: keep the cookie in step with the photos this phone still has to upload. */
export function markPhotosWaiting(count: number): void {
  if (typeof document === "undefined") return;
  try {
    const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; secure" : "";
    const life = count > 0 ? "max-age=31536000" : "max-age=0";
    document.cookie = `${PHOTOS_WAITING_COOKIE}=${count > 0 ? "1" : ""}; path=/; ${life}; samesite=lax${secure}`;
  } catch {
    /* cookies blocked: the page's own check still decides */
  }
}

/**
 * The photos-waiting cookie can be missing while photos wait: cookies cleared, or Safari's 7-day cap on cookies a page
 * writes. So the server's redirect off /crew leaves this short-lived cookie (the /crew address it came from), and the
 * office layout, finding photos waiting on the phone, sets the photos-waiting cookie and goes back there: the photos are
 * recovered on the crew page as before, after one Dashboard draw instead of a cream one.
 */
export const CREW_RETURN_COOKIE = "rooftec_crew_return";

/** The /crew address in the return cookie, or null when absent or not a /crew address. */
export function crewReturnFromCookie(cookieHeader: string | undefined | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0 || part.slice(0, eq).trim() !== CREW_RETURN_COOKIE) continue;
    let value: string;
    try {
      value = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return null;
    }
    return /^\/crew(\?[^#]*)?$/.test(value) ? value : null;
  }
  return null;
}

/** Browser side: reads and clears the return cookie. */
export function takeCrewReturn(): string | null {
  if (typeof document === "undefined") return null;
  try {
    const back = crewReturnFromCookie(document.cookie);
    document.cookie = `${CREW_RETURN_COOKIE}=; path=/; max-age=0; samesite=lax`;
    return back;
  } catch {
    return null;
  }
}

export function readLaunch(): Launch {
  if (typeof window === "undefined") return { standalone: false, loadedPath: "", navType: "", referrer: "" };
  const standalone =
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  let loadedPath = "";
  try {
    loadedPath = nav ? new URL(nav.name).pathname : "";
  } catch {
    loadedPath = "";
  }
  return { standalone, loadedPath, navType: nav?.type ?? "", referrer: document.referrer };
}
