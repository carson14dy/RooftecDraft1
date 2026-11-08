import type { ReactNode } from "react";

/**
 * Rooftec's line icons (design draft 1, Cream; design-system.md section 3): drawn by hand for this repository on a
 * 24 px grid, 1.75 px stroke, round caps and joins, in currentColor. No icon package, so nothing joins the licence
 * list (W9). Icons are decoration: the words beside them carry the meaning, so each one is aria-hidden.
 */
const paths = {
  // the nine sidebar items
  house: (
    <>
      <path d="M3.5 11 12 4l8.5 7" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M10 20v-5.5h4V20" />
    </>
  ),
  kanban: (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2" />
      <path d="M9.2 4v16M14.8 4v16" />
      <path d="M5.8 7.5h1.6M11.2 7.5h1.6M16.6 7.5h1.6M5.8 10.5h1.6M11.2 10.5h1.6" />
    </>
  ),
  map: (
    <>
      <path d="M3.5 6.5 9 4.5l6 2 5.5-2v13l-5.5 2-6-2-5.5 2z" />
      <path d="M9 4.5v13M15 6.5v13" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
      <path d="M7.5 13h1.5M11.25 13h1.5M15 13h1.5M7.5 16.5h1.5M11.25 16.5h1.5" />
    </>
  ),
  clipboard: (
    <>
      <path d="M9 4.5H6.5a1.5 1.5 0 0 0-1.5 1.5v13.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H15" />
      <rect x="9" y="3" width="6" height="3" rx="1" />
      <path d="m8.75 13.5 2.25 2.25 4.25-4.5" />
    </>
  ),
  drone: (
    <>
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" />
      <path d="m9.5 9.5-3-3M14.5 9.5l3-3M9.5 14.5l-3 3M14.5 14.5l3 3" />
      <circle cx="5.5" cy="5.5" r="2.25" />
      <circle cx="18.5" cy="5.5" r="2.25" />
      <circle cx="5.5" cy="18.5" r="2.25" />
      <circle cx="18.5" cy="18.5" r="2.25" />
    </>
  ),
  documents: (
    <>
      <path d="M8 3.5h7l4 4v10a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 17.5V5A1.5 1.5 0 0 1 8 3.5z" />
      <path d="M15 3.5v4h4" />
      <path d="M4.5 7v12.5A1.5 1.5 0 0 0 6 21h9.5" />
      <path d="M9.5 11.5h6M9.5 14.5h6" />
    </>
  ),
  bars: <path d="M5.5 20v-5M12 20V10M18.5 20V4.5" />,
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.75v2.5M12 18.75v2.5M2.75 12h2.5M18.75 12h2.5M5.46 5.46l1.77 1.77M16.77 16.77l1.77 1.77M5.46 18.54l1.77-1.77M16.77 7.23l1.77-1.77" />
      <circle cx="12" cy="12" r="6.5" />
    </>
  ),
  // the shell's own controls
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.75" />
      <path d="M4.75 20a7.25 7.25 0 0 1 14.5 0" />
    </>
  ),
  export: (
    <>
      <path d="M12 15V3.75M7.75 8 12 3.75 16.25 8" />
      <path d="M4.5 13.5v5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-5" />
    </>
  ),
  signOut: (
    <>
      <path d="M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14" />
      <path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5" />
    </>
  ),
  chevronLeft: <path d="M14.5 6 8.5 12l6 6" />,
  chevronRight: <path d="m9.5 6 6 6-6 6" />,
  chevronDown: <path d="m6 9.5 6 6 6-6" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  arrowLeft: <path d="M19 12H5.5M11 6l-6 6 6 6" />,
  arrowRight: <path d="M5 12h13.5M13 6l6 6-6 6" />,
  // the state panels (template 26)
  folder: <path d="M3.5 7.5V18a1.5 1.5 0 0 0 1.5 1.5h14a1.5 1.5 0 0 0 1.5-1.5V9.5A1.5 1.5 0 0 0 19 8h-7.25l-2-2.5H5A1.5 1.5 0 0 0 3.5 7z" />,
  loader: (
    <>
      <path d="M12 3.5v2.5M12 18v2.5M3.5 12H6M18 12h2.5" />
      <path d="m6 6 1.75 1.75M16.25 16.25 18 18M6 18l1.75-1.75M16.25 7.75 18 6" />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle cx="15.5" cy="9.5" r="1.75" />
      <path d="m4 17.5 5-5 4.5 4.5 2.5-2.5 4.5 4" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
      <path d="M12 14.5v2.5" />
    </>
  ),
  refresh: (
    <>
      <path d="M19.5 11a7.5 7.5 0 0 0-13.4-4.1L4.5 8.5" />
      <path d="M4.5 4v4.5H9" />
      <path d="M4.5 13a7.5 7.5 0 0 0 13.4 4.1l1.6-1.6" />
      <path d="M19.5 20v-4.5H15" />
    </>
  ),
  list: <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.5M4.5 12h.5M4.5 17.5h.5" />,
  alert: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V13M12 16.25v.25" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.75V8" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 4.4 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0z" />
      <path d="M12 9.5V14M12 17v.25" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.25" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 24, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className ? `ico ${className}` : "ico"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
