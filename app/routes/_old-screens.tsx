import { isRouteErrorResponse, Outlet, useRouteError } from "react-router";

// The old screens' layout (A2; plan 4.1, "Links during the build"): every screen built before the pinned design
// (design draft 1, Cream) sits under it, with the styles it has always had, so it looks unchanged while the new
// screens replace it one task at a time. When the last old screen is replaced, this layout and app/styles/old/ go.
// Its sheets load after the root's (the design's font faces and tokens), so where both name a token, the old value wins.
import font400 from "@fontsource/plus-jakarta-sans/latin-400.css?url";
import font500 from "@fontsource/plus-jakarta-sans/latin-500.css?url";
import font600 from "@fontsource/plus-jakarta-sans/latin-600.css?url";
import font700 from "@fontsource/plus-jakarta-sans/latin-700.css?url";
// The 800 weight sets the company name and the page titles (design draft 1, Cream).
import font800 from "@fontsource/plus-jakarta-sans/latin-800.css?url";

import { OldScreenWords } from "../shell/old-words";
import { StatusLine } from "../shell/route-error";
import oldStyles from "../styles/old/app.css?url";

// The typeface is bundled with the app (no font service), so screens work offline once loaded.
export const links = () => [font400, font500, font600, font700, font800, oldStyles].map((href) => ({ rel: "stylesheet", href }));

export default function OldScreens() {
  // A39a part 2: the marked pages (the office screens and the crew phone) read in the member's language.
  return (
    <>
      <OldScreenWords />
      <Outlet />
    </>
  );
}

/**
 * An address no screen has (routes/not-found.tsx) and an error in an old screen end here, inside this layout, so they
 * keep the old styles as before A2, when the root held them. The markup is React Router's own default for an app
 * with a root Layout, unchanged: the status line for a thrown response, else "Application Error" and the stack.
 */
export function ErrorBoundary() {
  const error = useRouteError();
  console.error(error);
  if (isRouteErrorResponse(error)) {
    // The layout's own walk is replaced by this boundary, so it is mounted here (a signed-out visitor has no language: it does nothing).
    return (
      <>
        <OldScreenWords />
        <StatusLine status={error.status} statusText={error.statusText} />
      </>
    );
  }
  const stack = error instanceof Error ? error.stack : new Error(error == null ? "Unknown Error" : String(error)).stack;
  return (
    <>
      <h1 style={{ fontSize: "24px" }}>Application Error</h1>
      <pre style={{ padding: "2rem", background: "hsla(10, 50%, 50%, 0.1)", color: "red", overflow: "auto" }}>{stack}</pre>
    </>
  );
}
