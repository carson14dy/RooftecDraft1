import { useParams } from "react-router";

import { useJobZone } from "../lib/job-zone";
import { useOffice } from "../shell/office-context";
import { useViewer } from "../lib/viewer";
import { Quote } from "../pages/project/quote/Quote";
import page from "../styles/pages/Survey2-Quote.css?url";

// The job's Quote (A31a): the office layout's page at /projects/:id/quote, the project frame and the quote's version life on the job's real data
// (app/pages/project/quote/). Crew never reach it: the office layout sends them to the crew phone.
// No text here: every word is the page's own (app/pages/project/quote/words.ts) so the word sweep of app/routes finds none.
export function meta() {
  return [{ title: "Quote · Rooftec" }];
}

export const links = () => [{ rel: "stylesheet", href: page }];

export default function ProjectQuoteRoute() {
  // The office layout hands { bag, m, …openers } (app/shell/office-context.ts); the page takes the frame bag, whose shell keys carry $link.
  const { bag: office } = useOffice();
  const viewer = useViewer();
  const { id = "" } = useParams();
  const zone = useJobZone(id, viewer.timeZone);
  return <Quote key={id} office={office} jobId={id} userId={viewer.userId} role={viewer.role} timeZone={zone} />;
}
