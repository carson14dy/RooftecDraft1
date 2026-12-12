import { IndexPage } from "../pages/index/IndexPage";
import indexSheet from "../styles/pages/Index.css?url";

// The Index (A47): the route holds the page's address, title and style sheet; the page is app/pages/index/IndexPage.tsx (A49's pattern: the generated
// board is drawn from app/pages, which the port-isolation scan lets in by exact file).

export const links = () => [{ rel: "stylesheet", href: indexSheet }];

export function meta() {
  return [{ title: "Index · Rooftec" }];
}

export default function IndexRoute() {
  return <IndexPage />;
}
