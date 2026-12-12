import { redirect, useLoaderData, useParams, useSearchParams, type LoaderFunctionArgs } from "react-router";

import type { Language } from "../lib/people";
import { type MemberRole, viewerSource } from "../lib/viewer";
import { DocumentPage } from "../pages/document/Document";
import live from "../pages/document/live.css?url";
import page from "../styles/pages/Document.css?url";
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";
import popups from "../shell/popups/live.css?url";

// A job's stored document at /documents/:id (A32): the design's Document board, bare (no office frame), drawn by app/pages/document/. It is its own route module because
// no routed layout is both bare and aware of the viewer (brief decision 7): the loader reads the viewer as the office layout does and sends a signed-out visitor to sign in;
// Crew work from the crew phone. No text here: every word is the page's own (app/pages/document/words.ts).
export function meta() {
  return [{ title: "Document · Rooftec" }];
}

export const links = () => [shell, kit, popups, page, live].map((href) => ({ rel: "stylesheet", href }));

export async function loader({ url, context }: LoaderFunctionArgs): Promise<{ role: MemberRole; language: Language; companyId: string }> {
  const record = await context.get(viewerSource)();
  if (!record) throw redirect(`/sign-in?next=${encodeURIComponent(url.pathname + url.search)}`);
  if (record.role === "crew") throw redirect("/crew");
  return { role: record.role, language: record.language, companyId: record.companyId };
}

export default function DocumentRoute() {
  const viewer = useLoaderData<typeof loader>();
  const { id = "" } = useParams();
  const [query] = useSearchParams();
  return <DocumentPage id={id} from={query.get("from")} role={viewer.role} language={viewer.language} companyId={viewer.companyId} />;
}
