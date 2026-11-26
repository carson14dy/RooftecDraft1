// The root of the sample test build (plan 1.3, Stage 1): the real app's server and router, with the 28 generated
// design screens at the plan 1.2 addresses on the design's sample data. Test builds only (ROOFTEC_TEST_BUILD=sample
// in react-router.config.ts); the production build's root is app/root.tsx and never imports app/sample/.
//
// The document is kept as bare as a design page, so the screens render as in the canvas: the bundled fonts and the
// design's shared styles (the three base sheets, in this order the pin's shared style text) in the head, each screen's
// own sheet added by the screen route, nothing else in the body. The sample build shows the pin as it is, so it leaves
// out tokens-added.css, which only the real app loads (A2).
import type { ReactNode } from "react";
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, useRouteError } from "react-router";

import fonts from "../styles/fonts.css?url";
import kit from "../styles/kit.css?url";
import shell from "../styles/shell.css?url";
import tokens from "../styles/tokens.css?url";

export const links = () => [{ rel: "icon", href: "data:," }, ...[fonts, tokens, shell, kit].map((href) => ({ rel: "stylesheet", href }))];

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary() {
  const error = useRouteError();
  const text = isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : "This page did not load.";
  return (
    <main style={{ padding: 24, font: "15px/1.45 'IBM Plex Sans', system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 20 }}>{text}</h1>
      <p>
        <a href="/test">All screens of the test build</a>
      </p>
    </main>
  );
}
