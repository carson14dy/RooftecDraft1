import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { dropBlankQuotes } from "../../app/pages/maps/unquote";
import { NO_DESCRIPTION } from "../../app/pages/maps/values";

const row = (desc: string) =>
  createElement("ul", null, [createElement("li", { key: "a" }, createElement("span", null, createElement("span", { className: "pg-tag" }, "Roof"), " “", createElement("span", null, desc), "”"))]);

describe("the board's quotes around a permit description", () => {
  it("a real description keeps its quotes", () => {
    const el = row("Reshingle");
    expect(dropBlankQuotes(el)).toBe(el);
    expect(renderToStaticMarkup(dropBlankQuotes(el))).toContain("“<span>Reshingle</span>”");
  });
  it("no description reads as plain words, without quotes", () => {
    const html = renderToStaticMarkup(dropBlankQuotes(row(NO_DESCRIPTION)));
    expect(html).toContain(NO_DESCRIPTION);
    expect(html).not.toMatch(/[“”]/);
    expect(html).toContain("Roof</span> <span>");
  });
});
