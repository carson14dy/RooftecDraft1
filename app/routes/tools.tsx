import { data, type LoaderFunctionArgs } from "react-router";

import { RouteError } from "../shell/route-error";
import { ToolsPage } from "../pages/tools/ToolsPage";
import { LIVE_TOOLS } from "../pages/tools/values";
import toolsSheet from "../styles/pages/Tools.css?url";

// Tools, Calendar, Notes and Tasks (A21, A22): the route holds the page's address, title and style sheet; the page is app/pages/tools/ToolsPage.tsx
// (A49's pattern). LIVE_TOOLS (values.ts) says which tools are drawn; /tools opens the first, Calendar. A tool the design has but this
// build does not draw is the 404 (A23: Activity and Website are live, so no tool redirects to an old address any more).

export const links = () => [{ rel: "stylesheet", href: toolsSheet }];

export function loader({ params }: LoaderFunctionArgs) {
  const tool = params.tool;
  if (!tool || (LIVE_TOOLS as readonly string[]).includes(tool)) return null;
  throw data(null, { status: 404, statusText: "Not Found" });
}

/** An unknown tool answers 404 inside the office frame, in the member's language. */
export const ErrorBoundary = RouteError;

export function meta() {
  return [{ title: "Tools · Rooftec" }];
}

export default function ToolsRoute() {
  return <ToolsPage />;
}
