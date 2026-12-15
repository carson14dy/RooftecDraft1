import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createStaticHandler, createStaticRouter, StaticRouterProvider } from "react-router";
import { describe, expect, it } from "vitest";

import { makeWords } from "../../app/lib/words";
import * as notFoundModule from "../../app/routes/not-found";
import * as planned from "../../app/routes/planned";
import { walkWords } from "../../app/shell/words";
import rules from "../../app/words/rules.json";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
import { FDoc } from "../support/fake-dom";

// The 404 page (2026-12-14): its own module outside every layout, on the new base sheets, with a way home.

const W = makeWords({ en, es }, rules);

async function render(address: string, route: { path: string; loader: never; Component: never }) {
  const handler = createStaticHandler([route]);
  const context = await handler.query(new Request(`http://localhost${address}`));
  if (context instanceof Response) throw new Error("redirect");
  const router = createStaticRouter(handler.dataRoutes, context);
  const html = renderToString(createElement(StaticRouterProvider, { router, context, hydrate: false }));
  return { status: context.statusCode, html };
}
const texts = (html: string, language: "en" | "es") => {
  const doc = new FDoc(`<div>${html}</div>`);
  walkWords(doc as unknown as Document, W, language);
  return doc.texts().map((t) => t.trim()).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
};

describe("the not-found route module", () => {
  const route = { path: "*", loader: notFoundModule.loader as never, Component: notFoundModule.default as never };

  it("answers 404 with the status line h1, a sentence and a link to the Dashboard", async () => {
    const { status, html } = await render("/nope", route);
    expect(status).toBe(404);
    expect(html).toMatch(/<h1[^>]*data-sh-words[^>]*>404(<!-- --> <!-- -->)Not found<\/h1>/);
    expect(html).toContain("There is no page at this address.");
    expect(html).toMatch(/<a href="\/">Back to the Dashboard<\/a>/);
  });

  it("reads in Español for a member, every fixed text with a row", async () => {
    const { html } = await render("/nope", route);
    expect(texts(html, "en")).toBe("404 Not found There is no page at this address. Back to the Dashboard");
    expect(texts(html, "es")).toBe("404 No encontrado No hay ninguna página en esta dirección. Volver al Panel");
  });

  it("loads the new base sheets, and none of the old styles", () => {
    const hrefs = notFoundModule.links().map((l) => l.href);
    expect(hrefs.length).toBe(2);
    expect(hrefs.join(" ")).not.toContain("styles/old");
  });
});

describe("the redirect-only Planned route", () => {
  const to = (item: string) => {
    try {
      planned.loader({ params: { item } } as never);
    } catch (r) {
      return (r as Response).headers.get("Location");
    }
    return null;
  };
  it("sends every MOVED item on, Team to /team and Aerial to /maps", () => {
    const expected = {
      dashboard: "/",
      productivity: "/reports",
      inspection: "/pipeline",
      materials: "/pipeline",
      production: "/pipeline",
      closeout: "/pipeline",
      documents: "/index#tab=documents",
      calendar: "/tools/cal",
      planner: "/tools/tasks",
    };
    for (const [item, dest] of Object.entries(expected)) expect(to(item), item).toBe(dest);
    for (const item of Object.keys(planned.MOVED)) expect(to(item), item).toBe(planned.MOVED[item]);
    expect(to("team")).toBe("/team");
    expect(to("aerial")).toBe("/maps");
  });
  it("answers an unknown item 404, also one named like an Object property", async () => {
    for (const item of ["nothing-here", "constructor", "toString"]) {
      const route = { path: "planned/:item", loader: planned.loader as never, Component: planned.default as never };
      const { status } = await render(`/planned/${item}`, route);
      expect(status, item).toBe(404);
    }
  });
});
