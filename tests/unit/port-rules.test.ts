// Converter unit tests for the runtime rules of the pinned design (A1b; port contract, SPEC 3.3 and 3.4).
// Each test feeds a small template to the converter, renders the JSX with react-dom/server and compares the
// markup with what the rule says. The expected markup is written from the rule, never produced by the design tool.
import { describe, expect, it } from "vitest";
import * as React from "react";
import { createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
// @ts-expect-error plain ESM tool without type declarations
import { convertFragment } from "../../tools/port/template.mjs";
// @ts-expect-error plain ESM tool without type declarations
import { splitStyle } from "../../tools/port/attrs.mjs";
import { I, cat, dv, dc, sx, cssRef } from "../../app/ui/runtime";
import { DCLogic, DcHost, boardProps, type DcBag } from "../../app/ui/dc";

type Converted = { jsx: string; stats: { rule10: unknown[]; keptSpaces: number; calls: string[] } };

/** Convert a template and build a function bag -> React node from the generated JSX. */
function compile(tpl: string, calls: { from: number; to: number; fn: string }[] = []) {
  const r = convertFragment(tpl, { file: "test.dc.html", calls }) as Converted;
  const js = ts.transpileModule(`(v) => (${r.jsx})`, {
    compilerOptions: { jsx: ts.JsxEmit.React, jsxFactory: "React.createElement", jsxFragmentFactory: "React.Fragment", target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const make = new Function("React", "Fragment", "I", "cat", "dv", "dc", "sx", "cssRef", "logo", "Block", `return ${js.replace(/^"use strict";\s*/, "").trim().replace(/;$/, "")};`);
  const fn = make(React, Fragment, I, cat, dv, dc, sx, cssRef, "/logo.png", (v: DcBag) => createElement("i", null, "block:" + String(v.x))) as (
    v: DcBag,
  ) => ReactNode;
  return { fn, ...r };
}
const html = (tpl: string, v: DcBag = {}) => renderToStaticMarkup(createElement(Fragment, null, compile(tpl).fn(v)));

/** All elements of a React tree, depth first. */
function elements(node: ReactNode): ReactElement<Record<string, any>>[] {
  const out: ReactElement<Record<string, any>>[] = [];
  const walk = (n: ReactNode) => {
    if (Array.isArray(n)) n.forEach(walk);
    else if (isValidElement(n)) {
      out.push(n as ReactElement<Record<string, any>>);
      walk((n.props as { children?: ReactNode }).children);
    }
  };
  walk(node);
  return out;
}
/** Only the DOM elements of a React tree. */
const hosts = (node: ReactNode) => elements(node).filter((e) => typeof e.type === "string");

describe("rule 1: text holes", () => {
  it("renders a value as span.sc-interp with String(value)", () => {
    expect(html("<p>{{a}}</p>", { a: "Lot 4" })).toBe('<p><span class="sc-interp">Lot 4</span></p>');
    expect(html("<p>{{n}}</p>", { n: 0 })).toBe('<p><span class="sc-interp">0</span></p>');
  });
  it("renders nothing for undefined, null, true and false", () => {
    for (const a of [undefined, null, true, false]) expect(html("<p>{{a}}</p>", { a })).toBe("<p></p>");
  });
  it("inserts a React element or an array as it is", () => {
    expect(html("<p>{{a}}</p>", { a: createElement("b", null, "x") })).toBe("<p><b>x</b></p>");
    expect(html("<p>{{a}}</p>", { a: ["x", createElement("i", { key: 1 }, "y")] })).toBe("<p>x<i>y</i></p>");
  });
  it("keeps the literal text around holes, newlines included", () => {
    expect(html("<p>Due {{d}}, then\n{{e}}.</p>", { d: "Tue", e: "Wed" })).toBe(
      '<p>Due <span class="sc-interp">Tue</span>, then\n<span class="sc-interp">Wed</span>.</p>',
    );
  });
  it("reads dotted paths and loop variables, innermost first", () => {
    const t = '<sc-for list="{{xs}}" as="x"><sc-for list="{{x.ys}}" as="y"><i>{{x.n}}{{y.n}}{{top}}{{$index}}</i></sc-for></sc-for>';
    expect(html(t, { top: "T", xs: [{ n: "a", ys: [{ n: 1 }, { n: 2 }] }] })).toBe(
      '<i><span class="sc-interp">a</span><span class="sc-interp">1</span><span class="sc-interp">T</span><span class="sc-interp">0</span></i>' +
        '<i><span class="sc-interp">a</span><span class="sc-interp">2</span><span class="sc-interp">T</span><span class="sc-interp">1</span></i>',
    );
  });
  it("yields undefined through a missing step instead of throwing", () => {
    expect(html("<p>{{a.b.c}}</p>", {})).toBe("<p></p>");
  });
  it("rejects expressions", () => {
    expect(() => compile("<p>{{a + b}}</p>")).toThrow(/test\.dc\.html:1: hole/);
    expect(() => compile("<p>{{!a}}</p>")).toThrow(/not a plain name/);
  });
});

describe("rule 2: whitespace text", () => {
  it("drops whitespace without a space and keeps whitespace with one", () => {
    expect(html("<div>\n<span>a</span> <span>b</span>\n</div>")).toBe("<div><span>a</span> <span>b</span></div>");
    expect(html("<div>\n\t<span>a</span>\n</div>")).toBe("<div><span>a</span></div>");
  });
  it("keeps other text verbatim, entities decoded", () => {
    expect(html("<p>\n a &amp; b&nbsp;</p>")).toBe("<p>\n a &amp; b </p>");
  });
  it("drops comments", () => {
    expect(html("<p>a<!-- note -->b</p>")).toBe("<p>ab</p>");
  });
});

describe("rule 3: tables and selects keep sc-if and sc-for in place", () => {
  it("renders loop rows inside tbody", () => {
    const t = '<table><tbody><sc-for list="{{rows}}" as="r"><tr><td>{{r.n}}</td></tr></sc-for></tbody></table>';
    expect(html(t, { rows: [{ n: 1 }, { n: 2 }] })).toBe(
      '<table><tbody><tr><td><span class="sc-interp">1</span></td></tr><tr><td><span class="sc-interp">2</span></td></tr></tbody></table>',
    );
  });
  it("renders loop options inside select", () => {
    const t = '<select value="{{v}}" onChange="{{f}}"><sc-for list="{{os}}" as="o"><option value="{{o}}">{{o}}</option></sc-for></select>';
    const out = html(t, { v: "b", f: () => {}, os: ["a", "b"] });
    expect(out).toContain('<select><option value="a"><span class="sc-interp">a</span></option>');
  });
});

describe("rule 4: camelCase attribute names survive parsing", () => {
  it("keeps viewBox and event names as written", () => {
    expect(html('<svg viewBox="0 0 10 10"><path d="M0 0" stroke-width="2"></path></svg>')).toBe(
      '<svg viewBox="0 0 10 10"><path d="M0 0" stroke-width="2"></path></svg>',
    );
    const f = () => {};
    const els = hosts(compile('<button type="button" onClick="{{go}}" onPointerDown="{{go}}">x</button>').fn({ go: f }));
    expect(els[0]!.props.onClick).toBe(f);
    expect(els[0]!.props.onPointerDown).toBe(f);
  });
});

describe("rule 5: events", () => {
  it("passes the handler from the bag", () => {
    const f = () => {};
    const els = elements(compile('<sc-for list="{{xs}}" as="x"><a href="#" onClick="{{x.go}}">{{x.t}}</a></sc-for>').fn({ xs: [{ go: f, t: "a" }] }));
    expect(els.find((e) => e.type === "a")!.props.onClick).toBe(f);
  });
  it("rejects a lowercase event attribute and an interpolated handler", () => {
    expect(() => compile('<button onclick="{{f}}">x</button>')).toThrow(/camelCase React event/);
    expect(() => compile('<button onClick="go {{f}}">x</button>')).toThrow(/one whole hole/);
  });
});

describe("rule 6: React prop names", () => {
  it("maps class and for, keeps aria and data, renders the DOM names", () => {
    expect(html('<label class="a {{b}}" for="{{id}}" aria-label="L" data-s="track" tabindex="-1">x</label>', { b: "c", id: "i1" })).toBe(
      '<label class="a c" for="i1" aria-label="L" data-s="track" tabindex="-1">x</label>',
    );
  });
  it("emits React's names for hyphenated SVG attributes", () => {
    const r = compile('<svg><path stroke-linecap="round" fill-opacity=".5"></path></svg>');
    expect(r.jsx).toContain('strokeLinecap={"round"}');
    expect(html('<svg><path stroke-linecap="round" fill-opacity=".5"></path></svg>')).toBe('<svg><path stroke-linecap="round" fill-opacity=".5"></path></svg>');
  });
  it("rejects an attribute name it does not know", () => {
    expect(() => compile('<div ng-thing="x"></div>')).toThrow(/name list/);
  });
});

describe("rule 7: bare boolean attributes", () => {
  it("turns a bare boolean into true and a bare checked on input into defaultChecked", () => {
    expect(html("<button disabled>x</button>")).toBe('<button disabled="">x</button>');
    expect(html('<select multiple><option value="a">a</option></select>')).toBe('<select multiple=""><option value="a">a</option></select>');
    const r = compile('<input type="checkbox" checked>');
    expect(r.jsx).toContain("defaultChecked={true}");
    expect(html('<input type="checkbox" checked>')).toBe('<input type="checkbox" checked=""/>');
  });
});

describe("rule 8: inline styles", () => {
  it("builds a literal style object at generation time", () => {
    const r = compile('<p style="color:red; --c:#FFF;-webkit-line-clamp:3;background:url(a;b.png)">x</p>');
    // A custom property is not a CSSProperties key: the object is cast, unchanged, so the screen typechecks.
    expect(r.jsx).toContain('style={{"color": "red", "--c": "#FFF", "WebkitLineClamp": "3", "background": "url(a;b.png)"} as CSSProperties}');
    expect(compile('<p style="color:red">x</p>').jsx).toContain('style={{"color": "red"}}>');
    expect(html('<p style="color:red; --c:#FFF">x</p>')).toBe('<p style="color:red;--c:#FFF">x</p>');
  });
  it("writes a plain-number literal of a numeric prop as a number, with the same attribute text", () => {
    const tpl = '<h1 tabindex="-1">a</h1><td colspan="3">b</td><input maxlength="500"><div role="progressbar" aria-valuemin="0" aria-valuemax="100">c</div><textarea rows="05"></textarea>';
    const r = compile(tpl);
    expect(r.jsx).toContain("tabIndex={-1}");
    expect(r.jsx).toContain("colSpan={3}");
    expect(r.jsx).toContain("maxLength={500}");
    expect(r.jsx).toContain('aria-valuemin={0} aria-valuemax={100}');
    // Not its own canonical spelling: kept as text, so the DOM keeps "05".
    expect(r.jsx).toContain('rows={"05"}');
    expect(html(tpl)).toBe(
      '<h1 tabindex="-1">a</h1><td colSpan="3">b</td><input maxLength="500"/><div role="progressbar" aria-valuemin="0" aria-valuemax="100">c</div><textarea rows="05"></textarea>',
    );
  });
  it("types every loop row and index", () => {
    expect(compile('<sc-for list="{{xs}}" as="x"><i>{{x.n}}</i></sc-for>').jsx).toContain("($x: Bag, $$1: number) =>");
  });
  it("splits on semicolons outside quotes and parentheses only", () => {
    expect(splitStyle("content:'a;b';margin:0")).toEqual([
      ["content", "'a;b'"],
      ["margin", "0"],
    ]);
  });
  it("rejects !important", () => {
    expect(() => compile('<p style="color:red !important">x</p>')).toThrow(/!important/);
  });
  it("turns a hole-valued style string into a style object", () => {
    expect(html('<span style="{{s}}">x</span>', { s: "left:4px;top:2px" })).toBe('<span style="left:4px;top:2px">x</span>');
    expect(html('<li style="--c:{{c}}">x</li>', { c: "#2E6BFF" })).toBe('<li style="--c:#2E6BFF">x</li>');
    expect(html('<span style="{{s}}">x</span>', {})).toBe("<span>x</span>");
  });
});

describe("rule 9: value and checked holes", () => {
  it("turns undefined into an empty value and an unchecked box", () => {
    const els = hosts(compile('<input value="{{a}}" onChange="{{f}}"><input type="checkbox" checked="{{b}}" onChange="{{f}}">').fn({ f: () => {} }));
    expect(els[0]!.props.value).toBe("");
    expect(els[1]!.props.checked).toBe(false);
  });
  it("passes null and real values through", () => {
    const els = hosts(compile('<input value="{{a}}" onChange="{{f}}">').fn({ a: null, f: () => {} }));
    expect(els[0]!.props.value).toBeNull();
    expect(hosts(compile('<input value="{{a}}" onChange="{{f}}">').fn({ a: "7", f: () => {} }))[0]!.props.value).toBe("7");
  });
});

describe("rule 10: a value that starts and ends with a hole", () => {
  it("is rendered as an interpolation and recorded", () => {
    const r = compile('<i title="{{a}}: {{b}}">x</i>');
    expect(r.stats.rule10).toHaveLength(1);
    expect(renderToStaticMarkup(createElement(Fragment, null, r.fn({ a: "A", b: "B" })))).toBe('<i title="A: B">x</i>');
  });
  it("prints true and numbers as text inside an interpolation, nothing for null", () => {
    expect(html('<i data-x="n{{a}}-{{b}}-{{c}}">x</i>', { a: 3, b: true, c: null })).toBe('<i data-x="n3-true-">x</i>');
  });
});

describe("rule 11 and B10: tool attributes are not emitted; ids, classes and data attributes are", () => {
  it("drops the streaming hints and keeps the page's own handles", () => {
    const r = compile('<sc-if value="{{on}}" hint-placeholder-val="{{true}}"><div id="sh-p08" class="sh-modal" data-sh-pop="P08">x</div></sc-if>');
    expect(r.jsx).not.toContain("hint");
    expect(renderToStaticMarkup(createElement(Fragment, null, r.fn({ on: true })))).toBe('<div id="sh-p08" class="sh-modal" data-sh-pop="P08">x</div>');
  });
});

describe("B11 and B12: sc-if and sc-for", () => {
  it("hides on falsy values (0 and empty text included)", () => {
    for (const on of [false, 0, "", null, undefined]) expect(html('<sc-if value="{{on}}"><b>x</b></sc-if>', { on })).toBe("");
    expect(html('<sc-if value="{{on}}"><b>x</b></sc-if>', { on: 1 })).toBe("<b>x</b>");
  });
  it("renders nothing for a list that is not an array", () => {
    for (const xs of [undefined, null, "ab", { length: 2 }]) expect(html('<sc-for list="{{xs}}" as="x"><b>{{x}}</b></sc-for>', { xs })).toBe("");
  });
  it("keys loop items by index", () => {
    const els = elements(compile('<ul><sc-for list="{{xs}}" as="x"><li>{{x}}</li></sc-for></ul>').fn({ xs: ["a", "b"] }));
    const frags = els.filter((e) => e.type === Fragment && e.key !== null);
    expect(frags.map((f) => f.key)).toEqual(["0", "1"]);
  });
});

describe("shared blocks", () => {
  it("become calls with the top-level bag", () => {
    const tpl = "<main><!-- KIT:MAP begin --><p>{{x}}</p><!-- KIT:MAP end --></main>";
    const from = tpl.indexOf("<!-- KIT");
    const to = tpl.indexOf("end -->") + "end -->".length;
    const r = compile(tpl, [{ from, to, fn: "Block" }]);
    expect(r.jsx).toContain("{Block(v)}");
    expect(renderToStaticMarkup(createElement(Fragment, null, r.fn({ x: 5 })))).toBe("<main><i>block:5</i></main>");
  });
  it("may not sit inside an sc-for", () => {
    const tpl = '<sc-for list="{{xs}}" as="x"><!-- KIT:MAP begin --><p></p><!-- KIT:MAP end --></sc-for>';
    const from = tpl.indexOf("<!-- KIT");
    const to = tpl.indexOf("end -->") + "end -->".length;
    expect(() => compile(tpl, [{ from, to, fn: "Block" }])).toThrow(/inside an sc-for/);
  });
});

describe("B9: React 19 and inert", () => {
  it("emits a bare inert as true so the page behind a panel is inert", () => {
    const r = compile('<div inert="">x</div>');
    expect(r.jsx).toContain("inert={true}");
    expect(renderToStaticMarkup(createElement(Fragment, null, r.fn({})))).toBe('<div inert="">x</div>');
  });
  it("rejects tags React 19 would hoist", () => {
    for (const t of ["<title>x</title>", '<link rel="x">', '<meta name="x">', "<style>p{}</style>", "<script>1</script>"]) expect(() => compile(t)).toThrow(/not allowed/);
  });
});

describe("the logo", () => {
  it("uses the app's own logo file in place of the design tool's blob", () => {
    const r = compile('<img src="/_blob/4a5ddff1fc643e250a559e7b463dcc22" alt="Rooftec">');
    expect(r.jsx).toContain("src={logo}");
    expect(() => compile('<img src="/_blob/0000" alt="x">')).toThrow(/not the logo/);
  });
});

// The bridge (SPEC 4.1)
class Counter extends DCLogic {
  override state: DcBag = { n: 1 };
  seen: DcBag[] = [];
  override renderVals() {
    return { label: "n=" + this.state.n, from: this.props.who };
  }
  override componentDidUpdate(prev: DcBag) {
    this.seen.push(prev);
  }
}

describe("B1: logic state is synchronous", () => {
  it("merges setState into this.state at once", () => {
    const host = new DcHost({ file: "T", Logic: Counter, screen: () => null, props: {} });
    host.logic.setState({ n: 2 });
    expect(host.logic.state.n).toBe(2);
    host.logic.setState((s) => ({ n: s.n + 1 }));
    expect(host.logic.state.n).toBe(3);
  });
});

describe("B2: componentDidUpdate gets the previous props only", () => {
  it("passes the user props of the previous render", () => {
    const host = new DcHost({ file: "T", Logic: Counter, screen: () => null, props: { who: "owner" } });
    (host as unknown as { props: unknown }).props = { file: "T", Logic: Counter, screen: () => null, props: { who: "gc" } };
    host.componentDidUpdate();
    expect((host.logic as Counter).seen).toEqual([{ who: "owner" }]);
  });
});

describe("B3 and rule 12: the host", () => {
  it("renders the bag inside div.sc-host[data-sc-name] with no height rule", () => {
    const out = renderToStaticMarkup(
      createElement(DcHost, { file: "Pipeline", Logic: Counter, screen: (v: DcBag) => createElement("p", null, v.label + " " + v.from), props: { who: "pm" } }),
    );
    expect(out).toBe('<div class="sc-host" data-sc-name="Pipeline"><p>n=1 pm</p></div>');
  });
  it("renders with the props only when renderVals throws", () => {
    class Broken extends DCLogic {
      override renderVals(): DcBag {
        throw new Error("boom");
      }
    }
    const errors: unknown[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => errors.push(a);
    try {
      const out = renderToStaticMarkup(createElement(DcHost, { file: "T", Logic: Broken, screen: (v: DcBag) => createElement("p", null, String(v.who)), props: { who: "pm" } }));
      expect(out).toBe('<div class="sc-host" data-sc-name="T"><p>pm</p></div>');
    } finally {
      console.error = orig;
    }
    expect(errors).toHaveLength(1);
  });
  it("builds tweak props from data-props defaults, then the overrides the board declares, then language", () => {
    const meta = { props: { viewAs: { editor: "enum", default: "owner" }, panelState: { default: "ready" }, $preview: { width: 1, height: 1 } } };
    expect(boardProps(meta, { viewAs: "gc", clock: "after", language: "es" })).toEqual({ viewAs: "gc", panelState: "ready", language: "es" });
  });
});

describe("B4: hole-valued styles are applied as cssText once per string", () => {
  it("returns one cached ref per string and sets cssText", () => {
    expect(cssRef("left:1px")).toBe(cssRef("left:1px"));
    expect(cssRef("left:1px")).not.toBe(cssRef("left:2px"));
    expect(cssRef(undefined)).toBeUndefined();
    const el = { style: { cssText: "" } } as unknown as HTMLElement;
    cssRef("left:1px")!(el);
    expect(el.style.cssText).toBe("left:1px");
    expect(sx("left:1px")).toBe(sx("left:1px"));
    expect(sx({ left: 1 })).toEqual({ left: 1 });
    expect(sx(4)).toBeUndefined();
  });
  it("puts both the style object and the cssText ref on the element", () => {
    const els = hosts(compile('<div style="{{s}}">x</div>').fn({ s: "top:3px" }));
    expect(els[0]!.props.style).toEqual({ top: "3px" });
    expect(typeof (els[0] as unknown as { props: { ref: unknown } }).props.ref).toBe("function");
  });
});
