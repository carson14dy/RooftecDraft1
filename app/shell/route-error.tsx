import { isRouteErrorResponse, useRouteError } from "react-router";

// The status line of a thrown response (an address no screen has, a tool the build does not draw), in the member's language
// (debug lane 2026-12-12). The h1 is a words root, so the walk (app/shell/words.ts) turns it; for a 404 the status and the words
// are separate text nodes, so "Not found" matches its row (app.not-found). Any other status keeps the text the server gave.
export function StatusLine({ status, statusText }: { status: number; statusText?: string }) {
  return (
    <h1 data-sh-words style={{ fontSize: "24px" }}>
      {status} {status === 404 ? "Not found" : statusText}
    </h1>
  );
}

/** The boundary of a page inside the office frame, which already walks the words: the status line, or the error again for the next boundary. */
export function RouteError() {
  const error = useRouteError();
  if (!isRouteErrorResponse(error)) throw error;
  return <StatusLine status={error.status} statusText={error.statusText} />;
}
