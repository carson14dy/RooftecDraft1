import font400 from "@fontsource/plus-jakarta-sans/latin-400.css?url";
import font500 from "@fontsource/plus-jakarta-sans/latin-500.css?url";
import font600 from "@fontsource/plus-jakarta-sans/latin-600.css?url";
import font700 from "@fontsource/plus-jakarta-sans/latin-700.css?url";
// The 800 weight sets the company name and the page titles (design draft 1, Cream).
import font800 from "@fontsource/plus-jakarta-sans/latin-800.css?url";
import type { ReactNode } from "react";
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";

import appStyles from "./styles/app.css?url";

// The typeface is bundled with the app (no font service), so screens work offline once loaded.
export const links = () => [
  { rel: "icon", href: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
  { rel: "icon", href: "/brand/favicon-64.png", sizes: "64x64", type: "image/png" },
  // Home-screen install on the crew phones (photo-contract.md item 8).
  { rel: "manifest", href: "/manifest.webmanifest" },
  { rel: "apple-touch-icon", href: "/brand/apple-touch-icon-180.png" },
  ...[font400, font500, font600, font700, font800, appStyles].map((href) => ({ rel: "stylesheet", href })),
];

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#FFF4E2" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Rooftec" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}
