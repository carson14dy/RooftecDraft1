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
