import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, data, StaticRouterProvider } from "react-router";
import { describe, expect, it } from "vitest";

import { makeWords } from "../../app/lib/words";
import { ErrorBoundary as OldScreensBoundary } from "../../app/routes/_old-screens";
import { RouteError } from "../../app/shell/route-error";
import { walkWords } from "../../app/shell/words";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";

// Debug lane 2026-12-12: the 404 page and the server's "Sign in first." in Español.

const W = makeWords({ en, es }, rules);

/** What the page draws for an address that throws `thrown`, as the server renders it. */
async function page(boundary: () => unknown, thrown: () => never): Promise<string> {
  const routes = [{ path: "*", loader: thrown, Component: () => null, ErrorBoundary: boundary as never }];
  const handler = createStaticHandler(routes);
  const context = await handler.query(new Request("http://localhost/nope"));
  if (context instanceof Response) throw new Error("redirect");
  const router = createStaticRouter(handler.dataRoutes, context);
  return renderToString(createElement(StaticRouterProvider, { router, context, hydrate: false }));
}
const notFound = (): never => {
  throw data(null, { status: 404, statusText: "Not Found" });
};
/** The texts a Spanish member reads after the words walk. */
function read(html: string, language: "es" | "en"): string {
  const doc = new FDoc(`<div>${html}</div>`);
  walkWords(doc as unknown as Document, W, language);
  return doc.texts().map((t) => t.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

describe("the 404 page", () => {
  it("reads No encontrado in Español, and 404 Not found in English", async () => {
    const html = await page(OldScreensBoundary, notFound);
    expect(html).toContain("data-sh-words");
    expect(read(html, "es")).toBe("404 No encontrado");
    expect(read(html, "en")).toBe("404 Not found");
  });
  it("the office's own boundary (an unknown tool) reads the same", async () => {
    const html = await page(RouteError, notFound);
    expect(read(html, "es")).toBe("404 No encontrado");
  });
  it("another status keeps the status line the server gave", async () => {
    const html = await page(OldScreensBoundary, () => {
      throw data(null, { status: 403, statusText: "Forbidden" });
    });
    expect(read(html, "es")).toBe("403 Forbidden");
  });
});

describe("Sign in first.", () => {
  it("has a Spanish row in the register of the other sign-in rows", () => {
    expect(W.translate("Sign in first.", "es")).toBe("Inicie sesión primero.");
    expect(W.translate("Sign in first.", "en")).toBe("Sign in first.");
  });
});
