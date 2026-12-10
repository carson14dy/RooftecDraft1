import { data, redirect, type LoaderFunctionArgs } from "react-router";

import { ToolsPage } from "../pages/tools/ToolsPage";
import { LIVE_TOOLS } from "../pages/tools/values";
import { OLD } from "../shell/links";
import toolsSheet from "../styles/pages/Tools.css?url";

// Tools, Calendar, Notes and Tasks (A21, A22): the route holds the page's address, title and style sheet; the page is app/pages/tools/ToolsPage.tsx
// (A49's pattern). LIVE_TOOLS (values.ts) says which tools are drawn; /tools opens the first, Calendar. A tool the design has but this
// build does not (Activity, Website) goes to the old address it reached before (OLD.Tools); any other name is the 404.

export const links = () => [{ rel: "stylesheet", href: toolsSheet }];

const NOT_YET = ["inbox", "stats"];

export function loader({ params }: LoaderFunctionArgs) {
  const tool = params.tool;
  if (!tool || (LIVE_TOOLS as readonly string[]).includes(tool)) return null;
  if (NOT_YET.includes(tool)) throw redirect(OLD.Tools!);
  throw data(null, { status: 404, statusText: "Not Found" });
}

export function meta() {
  return [{ title: "Tools · Rooftec" }];
}

export default function ToolsRoute() {
  return <ToolsPage />;
}
