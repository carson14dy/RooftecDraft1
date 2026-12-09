import { PACKAGE_UNITS } from "@rooftec/domain";
import { useCallback, useEffect, useState } from "react";

import { FormError, PricePill, Unknown, useFormKey, useSubmit } from "../components/measurements/bits";
import { ageText, grouped, money, type PriceView, when } from "../components/measurements/view";
import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { StatePanel } from "../components/StatePanel";
import { Shell } from "../components/Shell";
import { api } from "../lib/api";

export function meta() {
  return [{ title: "Pricebook · Rooftec" }];
}

/**
 * The manual pricebook (T11, A4/B4, Dec. 11): one product per Duration recipe line at the configured store, with
 * prices entered by hand. Freshness is computed when the page loads, so nothing relabels a stale price as current;
 * a missing price is unknown, never $0. Prices are internal costs: an Estimator sees each product's state, not its
 * price. Only Owner/Admin enters products, prices and flags.
 */
export default function PricebookPage() {
  return <Shell where="Pricebook">{(me) => <Pricebook isOwner={me.role === "owner_admin"} />}</Shell>;
}

interface PriceEventView {
  id: string;
  kind: "observed" | "marked_stale" | "marked_unavailable" | "restored_default" | "refresh_attempt";
  price: string | null;
  source: string | null;
  observedAt: string | null;
  reason: string | null;
  outcome: string | null;
  enteredAt: string;
}

type ProductView = {
  id: string;
  recipeLine: string;
  sku: string | null;
  skuLabel: string;
  name: string;
  packageUnit: string;
  coverage: string | null;
  coverageSource: string | null;
  active: boolean;
  revision: number;
  lastGood?: { price: string; source: string; observedAt: string; storeLabel: string | null; storeRef: string | null } | null;
  lastAttempt?: { outcome: string; at: string } | null;
  flag?: { kind: string; reason: string } | null;
  history?: PriceEventView[];
} & PriceView;

interface LineView {
  key: string;
  label: string;
  basis: "area" | "linear" | "count";
  packageUnit: string;
  conversion: "MAT-2" | "product";
  coverageFromConstants: { constant: string; sqFtPerBundle: string } | null;
  products: ProductView[];
}

interface PricebookData {
  constantsVersion: string;
  showsCosts: boolean;
  store: { label: string; ref: string | null; notices: { constant: string; text: string }[] };
  recipe: { id: string; version: string; validated: boolean; productLine: string };
  lines: LineView[];
}

const BASIS_UNIT: Record<LineView["basis"], string> = { area: "sq ft", linear: "LF", count: "each" };
const field = (form: HTMLFormElement, name: string): string => String(new FormData(form).get(name) ?? "").trim();

function Pricebook({ isOwner }: { isOwner: boolean }) {
  const [data, setData] = useState<PricebookData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addKey, setAddKey] = useState<string | null>(null);
  const load = useCallback(() => {
    api<PricebookData>("GET", "/api/pricebook")
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load."));
  }, []);
  useEffect(load, [load]);

  if (!data) return <main className="canvas">{error ? <p className="error" role="alert">{error}</p> : <StatePanel kind="loading" title="Loading" message="Loading the pricebook…" />}</main>;
  // "+ Add product" opens the add form of the first recipe line that has no active product (the form is per line).
  const emptyLine = data.lines.find((l) => !l.products.some((p) => p.active));
  const openAdd = () => {
    if (!emptyLine) return;
    setAddKey(emptyLine.key);
    setTimeout(() => {
      const row = document.querySelector(`article[data-line="${emptyLine.key}"]`);
      row?.scrollIntoView({ block: "center" });
      row?.querySelector<HTMLInputElement>("form input")?.focus();
    }, 0);
  };
  return (
    <main className="canvas">
      <div className="page measure-page pricebook-page">
        <PageHead
          crumbs={[{ label: "Settings", to: "/settings" }, { label: "Pricebook" }]}
          title="Pricebook"
          sub={
            <>
              {data.recipe.productLine} (MAT-1) · one product per recipe line · prices entered by hand
            </>
          }
          actions={
            isOwner ? (
              emptyLine ? (
                <button className="btn primary" type="button" onClick={openAdd}>
                  <Icon name="plus" size={20} />
                  Add product
                </button>
              ) : (
                <>
                  <span className="btn-note" id="add-product-note">Every recipe line has a product.</span>
                  <button className="btn" type="button" aria-disabled="true" aria-describedby="add-product-note" onClick={(e) => e.preventDefault()}>
                    <Icon name="plus" size={20} />
                    Add product
                  </button>
                </>
              )
            ) : null
          }
        />
        <div className="notice caution store-banner" role="note" data-testid="store-banner">
          <Icon name="warning" size={20} />
          <p>
            <b>{data.store.label} (MAT-3)</b>
            {data.store.notices.map((n) => (
              <span key={n.constant}>
                {" · "}
                {n.text} ({n.constant})
              </span>
            ))}
          </p>
        </div>
        <div className="pill-row">
          <span className="pill">Constants v{data.constantsVersion}</span>
          <span className={`pill${data.recipe.validated ? "" : " warn"}`}>
            Recipe {data.recipe.id} {data.recipe.version.replace(/-unvalidated$/, "")}, {data.recipe.validated ? "validated" : "unvalidated (A3 takeoff check not run)"}
          </span>
        </div>
        {!data.showsCosts ? (
          <p className="notice info">
            <Icon name="info" size={20} />
            <span>Prices are internal costs: you see each product's state here, not its price.</span>
          </p>
        ) : null}
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <section className="panel" aria-labelledby="lines-h">
          <header>
            <div>
              <h2 id="lines-h">Recipe lines</h2>
              <p>Only the products the recipe uses. A price is kept with its time; re-entering adds a new one.</p>
            </div>
          </header>
          <div className={`pb-lines${data.showsCosts ? " costs" : ""}`}>
            <div className="pb-head" aria-hidden="true">
              <span>Recipe line</span>
              <span>Product</span>
              <span>Coverage</span>
              {data.showsCosts ? <span>Last good price · source · checked</span> : null}
              {data.showsCosts ? <span>Last refresh attempt</span> : null}
              <span>Status</span>
            </div>
            {data.lines.map((line) => (
              <Line key={line.key} line={line} costs={data.showsCosts} isOwner={isOwner} onDone={load} adding={addKey === line.key} setAdding={(v) => setAddKey(v ? line.key : null)} />
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}

function Coverage({ line, product }: { line: LineView; product: ProductView | null }) {
  if (line.coverageFromConstants) {
    return (
      <>
        {line.coverageFromConstants.constant}, {line.coverageFromConstants.sqFtPerBundle} sq ft per bundle
      </>
    );
  }
  if (!product) return <span className="muted">no product</span>;
  if (product.coverage === null) return <Unknown why="coverage not entered" />;
  return (
    <>
      {grouped(product.coverage)} {BASIS_UNIT[line.basis]} per {product.packageUnit}
      <span className="sub">{product.coverageSource}</span>
    </>
  );
}

function LastGood({ product }: { product: ProductView }) {
  if (!product.lastGood) return <Unknown why="no price entered" />;
  const age = "ageHours" in product ? ` · ${ageText(product.ageHours)} old` : "";
  return (
    <>
      <b>{money(product.lastGood.price)}</b>
      <span className="sub">
        {product.lastGood.source} · observed {when(product.lastGood.observedAt)}
        {age}
      </span>
    </>
  );
}

function Line({ line, costs, isOwner, onDone, adding, setAdding }: { line: LineView; costs: boolean; isOwner: boolean; onDone: () => void; adding: boolean; setAdding: (open: boolean) => void }) {
  const active = line.products.find((p) => p.active) ?? null;
  const inactive = line.products.filter((p) => !p.active);
  return (
    <article className="pb-line" data-line={line.key}>
      <div className="pb-cell pb-name">
        <b>{line.label}</b>
        <span className="sub">
          {line.basis} · {line.packageUnit === "each" ? "sold each" : `sold by the ${line.packageUnit}`}
        </span>
      </div>
      <div className="pb-cell">
        <span className="pb-label">Product</span>
        {active ? (
          <>
            {active.skuLabel} · {active.name}
            <span className="sub">{active.packageUnit} · no image</span>
          </>
        ) : (
          <Unknown why="no product on this line" />
        )}
      </div>
      <div className="pb-cell">
        <span className="pb-label">Coverage</span>
        <Coverage line={line} product={active} />
      </div>
      {costs ? (
        <div className="pb-cell">
          <span className="pb-label">Last good price</span>
          {active ? <LastGood product={active} /> : <span className="muted">no product</span>}
        </div>
      ) : null}
      {costs ? (
        <div className="pb-cell">
          <span className="pb-label">Last refresh attempt</span>
          {active?.lastAttempt ? `${active.lastAttempt.outcome.replaceAll("_", " ")}, ${when(active.lastAttempt.at)}` : <span className="muted">none: manual source</span>}
        </div>
      ) : null}
      <div className="pb-cell">
        <span className="pb-label">State</span>
        {active ? <PricePill price={active} hasProduct /> : <PricePill price={null} hasProduct={false} />}
      </div>
      <div className="pb-actions">
        {isOwner && active ? <ProductActions line={line} product={active} onDone={onDone} /> : null}
        {isOwner && !active ? (
          adding ? (
            <AddProduct line={line} onDone={() => { setAdding(false); onDone(); }} onCancel={() => setAdding(false)} />
          ) : (
            <button className="btn" type="button" onClick={() => setAdding(true)}>
              Add product
            </button>
          )
        ) : null}
        {(costs && active?.history?.length) || inactive.length ? (
          <div className="pb-side">
          {costs && active?.history?.length ? (
            <details className="fold history">
              <summary>
                <span>Price history ({active.history.length})</span>
              </summary>
              <ul className="plain-list">
                {active.history.map((e) => (
                  <li key={e.id}>
                    {e.kind === "observed"
                      ? `${money(e.price ?? "")} · ${e.source ?? ""} · observed ${when(e.observedAt ?? e.enteredAt)}`
                      : e.kind === "refresh_attempt"
                        ? `Refresh attempt: ${e.outcome ?? ""} · ${when(e.enteredAt)}`
                        : e.kind === "restored_default"
                          ? `${e.reason ?? ""} · ${when(e.enteredAt)}`
                          : `Marked ${e.kind === "marked_stale" ? "stale" : "unavailable"}: ${e.reason ?? ""} · ${when(e.enteredAt)}`}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {inactive.length ? (
            <details className="fold history">
              <summary>
                <span>Inactive products ({inactive.length})</span>
              </summary>
              <ul className="plain-list">
                {inactive.map((p) => (
                  <li key={p.id}>
                    {p.skuLabel} · {p.name}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

function AddProduct({ line, onDone, onCancel }: { line: LineView; onDone: () => void; onCancel: () => void }) {
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone);
  const id = (n: string) => `add-${line.key}-${n}`;
  const shingles = line.conversion === "MAT-2";
  return (
    <form
      className="form inset"
      aria-label={`Add a product to ${line.label}`}
      onSubmit={run((f) => {
        const coverage = field(f, "coverage");
        const sku = field(f, "sku");
        return api("POST", "/api/pricebook/products", {
          key,
          recipeLine: line.key,
          name: field(f, "name"),
          packageUnit: field(f, "packageUnit"),
          ...(sku ? { sku } : {}),
          ...(coverage ? { coverage, coverageSource: field(f, "coverageSource") } : {}),
        });
      }, renew)}
    >
      <div className="row2">
        <div className="field">
          <label htmlFor={id("name")}>Product name</label>
          <input className="input" id={id("name")} name="name" required />
        </div>
        <div className="field">
          <label htmlFor={id("sku")}>SKU</label>
          <input className="input" id={id("sku")} name="sku" placeholder="blank: SKU unset" />
        </div>
      </div>
      <div className="row2">
        <div className="field">
          <label htmlFor={id("unit")}>Sold by the</label>
          <select className="input" id={id("unit")} name="packageUnit" defaultValue={line.packageUnit}>
            {PACKAGE_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
        {shingles ? (
          <p className="hint">Shingle coverage comes from the constants page (MAT-2), not the product.</p>
        ) : (
          <div className="field">
            <label htmlFor={id("coverage")}>Coverage, {BASIS_UNIT[line.basis]} per package</label>
            <input className="input" id={id("coverage")} name="coverage" inputMode="decimal" placeholder="blank: unknown" />
          </div>
        )}
      </div>
      {shingles ? null : (
        <div className="field">
          <label htmlFor={id("coverage-source")}>Where the coverage comes from</label>
          <input className="input" id={id("coverage-source")} name="coverageSource" placeholder="e.g. the label on the package" />
        </div>
      )}
      <FormError error={error} />
      <div className="actions-left">
        <button className="btn primary" type="submit" disabled={busy}>
          Add product
        </button>
        <button className="btn" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ProductActions({ line, product, onDone }: { line: LineView; product: ProductView; onDone: () => void }) {
  const [open, setOpen] = useState<"price" | "stale" | "unavailable" | "edit" | null>(null);
  const [key, renew] = useFormKey();
  const { error, busy, run } = useSubmit(onDone);
  const close = () => {
    renew();
    setOpen(null);
  };
  const id = (n: string) => `${product.id}-${n}`;
  if (open === null) {
    return (
      <div className="actions-left">
        <button className="btn primary" type="button" onClick={() => setOpen("price")}>
          Re-enter price now
        </button>
        <button className="btn" type="button" onClick={() => setOpen("stale")}>
          Mark stale
        </button>
        <button className="btn" type="button" onClick={() => setOpen("unavailable")}>
          Mark unavailable
        </button>
        <button className="btn" type="button" onClick={() => setOpen("edit")}>
          Edit product
        </button>
      </div>
    );
  }
  if (open === "price") {
    return (
      <form
        className="form inset"
        aria-label={`Re-enter the ${line.label} price`}
        onSubmit={run((f) => {
          const observed = field(f, "observedAt");
          return api("POST", `/api/pricebook/products/${product.id}/prices`, {
            key,
            price: field(f, "price"),
            source: field(f, "source"),
            ...(observed ? { observedAt: new Date(observed).toISOString() } : {}),
          });
        }, close)}
      >
        <div className="row2">
          <div className="field">
            <label htmlFor={id("price")}>Price per {product.packageUnit}, dollars</label>
            <input className="input" id={id("price")} name="price" inputMode="decimal" required placeholder="e.g. 42.50" />
          </div>
          <div className="field">
            <label htmlFor={id("source")}>Source</label>
            <input className="input" id={id("source")} name="source" required placeholder="e.g. receipt, shelf tag" />
          </div>
        </div>
        <div className="field">
          <label htmlFor={id("observed")}>Observed (blank: now)</label>
          <input className="input" id={id("observed")} name="observedAt" type="datetime-local" />
        </div>
        <p className="hint">Before mail-in rebates (MAT-6). The earlier prices keep their times.</p>
        <FormError error={error} />
        <div className="actions-left">
          <button className="btn primary" type="submit" disabled={busy}>
            Save price
          </button>
          <button className="btn" type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    );
  }
  if (open === "stale" || open === "unavailable") {
    return (
      <form
        className="form inset"
        aria-label={`Mark ${line.label} ${open}`}
        onSubmit={run((f) => api("POST", `/api/pricebook/products/${product.id}/flags`, { key, kind: open, reason: field(f, "reason") }), close)}
      >
        <div className="field">
          <label htmlFor={id("reason")}>Why</label>
          <input className="input" id={id("reason")} name="reason" required />
          <span className="hint">The flag holds until a newer price is entered.</span>
        </div>
        <FormError error={error} />
        <div className="actions-left">
          <button className="btn primary" type="submit" disabled={busy}>
            {open === "stale" ? "Mark stale" : "Mark unavailable"}
          </button>
          <button className="btn" type="button" onClick={close}>
            Cancel
          </button>
        </div>
      </form>
    );
  }
  const shingles = line.conversion === "MAT-2";
  return (
    <form
      className="form inset"
      aria-label={`Edit the ${line.label} product`}
      onSubmit={run((f) => {
        const coverage = field(f, "coverage");
        return api("PATCH", `/api/pricebook/products/${product.id}`, {
          revision: product.revision,
          name: field(f, "name"),
          sku: field(f, "sku") || null,
          ...(shingles ? {} : { coverage: coverage || null, coverageSource: field(f, "coverageSource") || null }),
          active: new FormData(f).get("active") === "on",
        });
      }, close)}
    >
      <div className="row2">
        <div className="field">
          <label htmlFor={id("name")}>Product name</label>
          <input className="input" id={id("name")} name="name" defaultValue={product.name} required />
        </div>
        <div className="field">
          <label htmlFor={id("sku")}>SKU</label>
          <input className="input" id={id("sku")} name="sku" defaultValue={product.sku ?? ""} placeholder="blank: SKU unset" />
        </div>
      </div>
      {shingles ? null : (
        <div className="row2">
          <div className="field">
            <label htmlFor={id("coverage")}>Coverage, {BASIS_UNIT[line.basis]} per package</label>
            <input className="input" id={id("coverage")} name="coverage" inputMode="decimal" defaultValue={product.coverage ?? ""} placeholder="blank: unknown" />
          </div>
          <div className="field">
            <label htmlFor={id("coverage-source")}>Where the coverage comes from</label>
            <input className="input" id={id("coverage-source")} name="coverageSource" defaultValue={product.coverageSource ?? ""} />
          </div>
        </div>
      )}
      <label className="check">
        <input type="checkbox" name="active" defaultChecked={product.active} />
        Active on this line (clear to retire it; prices stay on file)
      </label>
      <FormError error={error} />
      <div className="actions-left">
        <button className="btn primary" type="submit" disabled={busy}>
          Save product
        </button>
        <button className="btn" type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
