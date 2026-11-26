import type { ReactNode } from "react";
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";

// The design's base for every page (A2; plan 1.1): its two typefaces, bundled with the app (no font service, so pages
// work offline once loaded), and its colour tokens. Both only declare (font faces and custom properties), so a page
// that does not use them looks as it did. The design's element and component rules (shell.css, kit.css) set global
// rules, so they load with the new layouts (A4), never here; the old screens keep their own styles in the old-screens
// layout (routes/_old-screens.tsx), which loads after these and wins where a token name is shared.
import fonts from "./styles/fonts.css?url";
import tokens from "./styles/tokens.css?url";
import tokensAdded from "./styles/tokens-added.css?url";

export const links = () => [
  { rel: "icon", href: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
  { rel: "icon", href: "/brand/favicon-64.png", sizes: "64x64", type: "image/png" },
  // Home-screen install on the crew phones (photo-contract.md item 8).
  { rel: "manifest", href: "/manifest.webmanifest" },
  { rel: "apple-touch-icon", href: "/brand/apple-touch-icon-180.png" },
  ...[fonts, tokens, tokensAdded].map((href) => ({ rel: "stylesheet", href })),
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
