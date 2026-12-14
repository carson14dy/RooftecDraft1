// The sample build's Pricebook board (logic rewrite, 2026-12-14). The design's own logic for the pinned Pricebook.dc.html, relocated here from
// app/ui/legacy/Pricebook.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no
// legacy file for this board any more). It is hand-owned from here: the live page (app/pages/pricebook/) shares nothing with it and never imported it, and the
// sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  PICKLISTS, PRICEBOOK, story, usd, setting, NOW, role, person,
  panel, PEOPLE,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Pricebook.dc.html', title: 'Pricebook', nav: 'pricebook', frame: null, tab: null, defaultJob: null, area: null };
// PAGE end
export function samplePricebook(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Pricebook: five inner tabs by the hash (#tab=products|rates|recipe|hidden|suppliers), #sku=<recipe line> opens that line's
// Price history, #suppliers opens Suppliers. Prices from pgLines (registry 10.1), rates from SETTINGS (6.8a), suppliers from the kit.
// Roles (plan A-Pricebook with the 2026-11-16 changes): Owner everything. General contractor: prices, Enter price, Add product, Import,
// labor rows (pitch step and bound read only), Recipe, Suppliers add and edit; no customer rate rows and no Hidden conditions tab.
// Sales and the Project manager (any viewer who is neither Owner nor General contractor, D17): no price column, the two customer base
// rows (Change…), the pitch step and bound read only, Recipe, Suppliers read. A Sales or Project manager change to a customer base row
// waits as proposed.<ID> { value, who, when, reason } until the Owner accepts (custom.<ID>) or returns it (returned.<ID>), D63, D112.3;
// the rate in use and quotes stay on the old rate until then. Each rate event is a row in price.<ID> (the rate's History). LAB-7 is a rule row that the Owner and the General contractor read, with no Change… (D10, D27).
// What this page records goes to the story store: price.<line> (history), custom.<line> and custom.<setting ID>, proposed.<ID>,
// returned.<ID>, mark.<line>, product.<line>, standing.tarp.
pgTabsAll() { return [['products', 'Products and prices'], ['rates', 'Rates'], ['recipe', 'Recipe'], ['hidden', 'Hidden conditions and standing prices'], ['suppliers', 'Suppliers']]; }
// Store products from the registry (PRICEBOOK.products: West store, the P-1036 supplier, one product per recipe line plus two rows outside
// the recipe; then the East store). Prices are the sample figures of sample-figures.json (PRICEBOOK.captured labels them); null is unknown, never zero.
pgLines() {
const pl = PICKLISTS['P-1036'].lines;
return PRICEBOOK.products.map((l, i) => ({ id: l[0], line: l[1], store: l[2], name: l[3], unit: l[4], per: l[5], price: l[6], cov: l[7] || '', covSub: l[8] || '', covFrom: l[7] ? 'Bundle coverage' + (l[0] === 'shingle' ? ' · MAT-2' : ' · store listing') : '',
driver: l[9] || '', recipe: i < 9, extra: /ridgevent$|valley$/.test(l[0]), ordered: i < 9 ? pl[i][2] : null, sku: '', active: true }));
}
pgCapDay() { return PRICEBOOK.captured.replace(/^Captured /, ''); }
// A registry value Settings filled (story setting.<id> record): print its show, not 'unknown' (D112 row D1).
pgSv(s) { const x = s && s.value === 'unknown' ? story()['setting.' + s.id] : null; return x && typeof x === 'object' && x.show ? x.show : s.value; }
pgRateIds() { return ['PRC-1', 'PRC-2', 'LAB-2', 'LAB-4', 'LAB-1', 'LAB-3', 'LAB-5', 'LAB-7', 'PRC-3', 'PRC-5', 'PRC-6', 'PRC-7']; }
// Which rate rows a branch sees, and which it may change (delta B23 rows 1, 2, 5, 6; 11.15). B is 'owner', 'gc' or 'sales' (Sales and the
// Project manager). LAB-2 and LAB-4 are not prices: Owner only. LAB-7 is a rule with no single value: nobody changes it here.
pgRateSee(B, id) { return B === 'owner' || (B === 'sales' && ['PRC-1', 'PRC-2', 'LAB-2', 'LAB-4'].indexOf(id) >= 0) || (B === 'gc' && /^LAB-[1-57]$/.test(id)); }
pgRateMay(B, id) { return id !== 'LAB-7' && (B === 'owner' || (B === 'sales' && (id === 'PRC-1' || id === 'PRC-2')) || (B === 'gc' && ['LAB-1', 'LAB-3', 'LAB-5'].indexOf(id) >= 0)); }
pgUnitOf(id) { return /^PRC-[567]$/.test(id) ? 'pct' : id === 'LAB-2' || id === 'LAB-4' ? 'pitch' : 'usd'; }
pgFmtRate(id, v) { const u = this.pgUnitOf(id); return u === 'pct' ? v + '%' : u === 'pitch' ? Number(v).toFixed(2) + '/12' + (id === 'LAB-2' ? ', inclusive' : '') : usd(v) + ' per square'; }
pgDay(when) { return String(when || '').replace(/^\w+ /, '').replace(/, .*$/, ''); }
// K1 chip for a rate row inside a list (the kit's kitChips are keyed for fixed markup only); same words and popover.
pgChip(id) { const s = setting(id), k = this.kitSetKey(s), isSet = this.kitIsSet(s), prov = !isSet && s.status === 'Provisional', w = isSet ? 'set' : prov ? 'provisional' : 'unknown';
return { label: w + ' · ' + s.name + ' · ' + s.id + ' · ' + s.who, cls: 'kit-chip sv-f' + (prov ? ' is-prov' : isSet ? ' is-set' : ''), aria: s.name + ', ' + s.id + ', ' + w + '. ' + s.who.replace(/^./, (c) => c.toUpperCase()) + ' sets it. Open the setting', open: (e) => this.kitSetOpen(k, e) }; }
pgWhen() { return NOW.short + ', ' + NOW.time; }
pgFromHash() {
let raw = ''; try { raw = String(window.location.hash || '').replace(/^#/, ''); } catch (e) {}
const parts = raw.split('&'), get = (k) => { const p = parts.find((x) => x.indexOf(k + '=') === 0); return p ? decodeURIComponent(p.slice(k.length + 1)) : ''; };
const tab = parts.indexOf('suppliers') >= 0 ? 'suppliers' : get('tab'), sku = get('sku');
return { tab: this.pgTabsAll().some((t) => t[0] === tab) ? tab : '', sku: this.pgLines().some((l) => l.id === sku) ? sku : '' };
}
pageState() {
const h = this.pgFromHash(), s = story(), hist = {}, prod = {}, mark = {}, cust = {};
this.pgLines().forEach((l) => { if (Array.isArray(s['price.' + l.id])) hist[l.id] = s['price.' + l.id]; if (s['product.' + l.id] && typeof s['product.' + l.id] === 'object') prod[l.id] = s['product.' + l.id];
if (s['mark.' + l.id] && typeof s['mark.' + l.id] === 'object') mark[l.id] = s['mark.' + l.id]; });
const prop = {}, ret = {}, obj = (k) => s[k] && typeof s[k] === 'object' ? s[k] : null;
this.pgRateIds().forEach((id) => { if (Array.isArray(s['price.' + id])) hist[id] = s['price.' + id]; if (obj('custom.' + id)) cust[id] = s['custom.' + id]; if (obj('proposed.' + id)) prop[id] = s['proposed.' + id]; if (obj('returned.' + id)) ret[id] = s['returned.' + id]; });
return { pgTab: h.tab || 'products', pgSkuAsk: h.sku, pgFilter: 'all', pgHist: hist, pgProd: prod, pgMark: mark, pgCust: cust, pgProp: prop, pgRet: ret,
pgTarp: s['standing.tarp'] && typeof s['standing.tarp'] === 'object' ? s['standing.tarp'] : null, pgSel: '', pgF: {}, pgF0: {}, pgE: {}, pgFocus: '', pgStale: false, pgStaleOk: false, pgImp: null };
}
pgMount() {
this._pgHash = () => { const h = this.pgFromHash(); if (!h.tab && !h.sku) return; if ((this.state || {}).shPop) this.shClose(true);
this.setState({ pgTab: h.tab || 'products', pgSkuAsk: h.sku }, () => this.pgSkuArrive()); };
try { window.addEventListener('hashchange', this._pgHash); } catch (e) {}
this.pgSkuArrive();
}
pgUnmount() { try { window.removeEventListener('hashchange', this._pgHash); } catch (e) {} clearTimeout(this._pgSkuT); }
pgUpdate() { const st = this.state || {}; if (st.pgFocus) { const el = this.shEl(st.pgFocus); this.setState({ pgFocus: '' }); if (el) el.focus(); } }
pgReset() { this.setState({ pgFilter: 'all' }); }
// #sku=<line> on arrival: open that line's Price history from its row, once the table is drawn (roles that see prices).
pgSkuArrive() {
const id = (this.state || {}).pgSkuAsk; if (!id) return;
clearTimeout(this._pgSkuT);
this._pgSkuT = setTimeout(() => { const st = this.state || {}; this.setState({ pgSkuAsk: '' }); if (['owner', 'gc'].indexOf(role(st.shWho)) < 0 || st.pgTab !== 'products') return;
let b = null; try { b = document.querySelector('[data-pg-line="' + id + '"]'); if (b) b.scrollIntoView({ block: 'center' }); } catch (e) {}
this.pgOpen2('PG-HIST', b, { pgSel: id }); }, 120);
}
pgOpen2(id, trigger, extra) { this.shOpen(id, trigger, Object.assign({ pgE: {}, pgStale: false, pgStaleOk: false, kitBusy: false }, extra || {})); }
pgForm(id, e, sel, f) { const t = e && e.currentTarget ? e.currentTarget : e; this.pgOpen2(id, t, { pgSel: sel, pgF: Object.assign({}, f), pgF0: Object.assign({}, f) }); }
// One line with everything laid over it: product edits, price rows after the product came in, marks, retire.
pgLine(l) {
const st = this.state || {}, p = Object.assign({}, l, (st.pgProd || {})[l.id] || {}), rows = (st.pgHist || {})[l.id] || [];
let from = 0; rows.forEach((r, i) => { if (r.kind === 'product') from = i + 1; });
const mine = rows.slice(from), priced = mine.filter((r) => r.price !== null && r.price !== undefined && ['price', 'import', 'restored'].indexOf(r.kind) >= 0);
const base = p.fresh ? null : (l.price === null ? null : { price: l.price, source: 'store web listing', who: '', when: this.pgCapDay(), kind: 'base' });
const last = p.retired ? null : priced.length ? priced[priced.length - 1] : base, custom = !!(last && base && last.kind !== 'restored' && last !== base);
const mk = (st.pgMark || {})[l.id], markOn = !!mk; // a newer price clears the mark (Enter price, Import)
const mat7 = this.kitIsSet(setting('MAT-7'));
const status = p.retired ? 'No product' : markOn && mk.kind === 'unavailable' ? 'Unavailable' : markOn ? 'Stale' : !last ? 'No price: unknown' : mat7 ? 'Current' : 'Freshness unknown (MAT-7)';
const cls = { 'No product': 'is-bad', Unavailable: 'is-bad', Stale: 'is-warn', 'No price: unknown': 'is-unk', Current: 'is-ok' }[status] || 'is-unk';
const per = p.per === 'each' ? ' each' : ' per ' + p.per;
return Object.assign(p, { rows, last, base, custom, status, pill: 'pg-pill ' + cls, markOn, perW: per, hasPrice: !!last,
priceT: p.retired ? 'No product on this line' : last ? usd(last.price) + per : 'unknown: price not entered', srcT: !last ? '' : last.kind === 'base' ? 'Store web listing · ' + PRICEBOOK.captured.replace(/ /g, '\u00a0') : (last.kind === 'import' ? 'Imported · ' + last.file : last.kind === 'restored' ? 'The default' : last.source.replace(/^./, (c) => c.toUpperCase())) + ' · ' + last.who + ' · ' + last.when.replace(/, .*$/, '').replace(/ /g, '\u00a0') + ' · today',
covT: p.cov || 'coverage not entered: unknown', covFixed: !!p.cov && !!p.covSub, noCov: !p.cov });
}
pgAddRow(id, row, extra) {
const st = this.state || {}, rows = ((st.pgHist || {})[id] || []).concat(row), hist = Object.assign({}, st.pgHist, { [id]: rows });
story('price.' + id, rows); this.setState(Object.assign({ pgHist: hist, shStory: story() }, extra || {}));
}
pgSetMap(key, id, v) { const st = this.state || {}; story((key === 'pgMark' ? 'mark.' : key === 'pgProd' ? 'product.' : 'custom.') + id, v || false); this.setState({ [key]: Object.assign({}, st[key], { [id]: v || null }), shStory: story() }); }
// Import preview for prices-nov.csv (P-127). pgImpFile() is the chosen file's content (not a store listing): rows by product id, with the
// file's price, or null for a row the file leaves blank. Names, units, old and unchanged prices come from the registry rows.
pgImpFile() { return [['shingle', 42.40], ['e-underlayment', 75.60], ['icewater', 85.10], ['e-dripedge', 8.59], ['starter', 42.32], ['pipeboot', 14.00], ['ridge', 'same'], ['e-starter', 'same'], ['vent', null]]; }
pgImpRows(kind) {
if (kind === 'labor') return { changed: [], added: [], same: [], none: [], bad: [{ a: 'All 11 rows', b: 'These rows name products, not labor rates. Choose Supplier prices.' }] };
const out = { changed: [], added: [], same: [], none: [], bad: [{ a: 'Row 10 · Steep threshold, 7.50', b: 'The pitch step is not a price.' }, { a: 'Row 11 · Bundle coverage, 33.3 sq ft', b: 'Coverage is fixed per product.' }] };
const L = {}; this.pgLines().forEach((l) => { L[l.id] = this.pgLine(l); });
this.pgImpFile().forEach((f) => { const l = L[f[0]], name = l.name + ' · ' + l.store, old = l.last ? l.last.price : null, p = f[1] === 'same' ? old : f[1];
if (p === null) out.none.push({ name, t: 'unknown: no price in the file' });
else if (old === null) out.added.push({ id: l.id, name, old: 'unknown', price: p, t: usd(p) + l.perW });
else if (p === old) out.same.push({ name, t: usd(p) + l.perW });
else out.changed.push({ id: l.id, name, old: usd(old), price: p, t: usd(p) + l.perW }); });
return out;
}
pageVals() {
const st = this.state || {}, S = () => this.state || {}, pn = this.shPanel(), who = st.shWho, me = person(who), R = me.role, owner = R === 'owner', gc = R === 'gc', sales = !owner && !gc, B = owner ? 'owner' : gc ? 'gc' : 'sales', propose = R === 'sales' || R === 'pm';
const off = this.shOffline(), mayPrice = owner || gc, first = me.name.split(' ')[0], tabs = this.pgTabsAll().filter((t) => !(gc && t[0] === 'hidden'));
const tab = tabs.some((t) => t[0] === st.pgTab) ? st.pgTab : 'products', is = {}; tabs.forEach((t) => { is[t[0]] = t[0] === tab; });
const lines = this.pgLines().map((l) => this.pgLine(l)), F = st.pgF || {}, E = st.pgE || {}, open = st.shPop || '';
const busy = (a, b) => st.kitBusy ? b : a, offLine = (act) => off ? act + ' needs a connection. Nothing was saved.' : '';
const pin = (k, numeric) => (e) => { const v = e && e.target ? e.target.value : e; this.setState({ pgF: Object.assign({}, S().pgF, { [k]: v }), pgE: Object.assign({}, S().pgE, { [k]: '' }), shDirty: true }); };
const bad = (errs) => { const k = Object.keys(errs).filter((x) => errs[x]); if (k.length) this.setState({ pgE: errs, pgFocus: 'pg-f-' + k[0] }); return k.length > 0; };
const save = (fn) => { if (off) return; if ((this.props || {}).conflict && !S().pgStaleOk) { this.setState({ pgStale: true, pgFocus: 'pg-stale-reload' }); return; } this.kitRun(fn); };
const num = (v) => { const s = String(v === undefined || v === null ? '' : v).replace(/[$,\s]/g, ''); return s !== '' && /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
const sel = lines.find((l) => l.id === st.pgSel) || null, allHave = !pn.first && lines.every((l) => !l.retired);

// Products and prices
const fil = st.pgFilter || 'all', shown = lines.filter((l) => fil === 'all' || (fil === 'stale' && l.status === 'Stale') || (fil === 'noprice' && l.status === 'No price: unknown'));
const rows = shown.map((l) => Object.assign({}, l, { skuT: l.sku || 'unset', covCls: l.noCov ? 'pg-muted' : '', enterLabel: l.markOn ? 'Re-enter price now…' : 'Enter price…', canEnter: mayPrice && !l.retired, noEnter: !mayPrice || l.retired,
hist: (e) => this.pgOpen2('PG-HIST', e.currentTarget, { pgSel: l.id }), histAria: 'Price history, ' + l.line + ', ' + l.name + ', ' + l.store,
enter: (e) => this.pgForm('PG-PRICE', e, l.id, { price: '', source: '', at: '' }), enterAria: (l.markOn ? 'Re-enter price now, ' : 'Enter price, ') + l.line + ', ' + l.store,
customT: l.custom ? 'Custom · ' + l.last.who + ' · ' + l.last.when.replace(/^\w+ /, '').replace(/, .*$/, '').replace(/ /g, '\u00a0') : '', defT: l.custom ? 'Default ' + usd(l.base.price) + l.perW + ' · store web listing · ' + this.pgCapDay().replace(/ /g, '\u00a0') : '' }));
const fopt = (k, label) => ({ label, pressed: fil === k ? 'true' : 'false', pick: () => { if (S().pgFilter !== k) this.setState({ pgFilter: k }); } });
const pnl = panel('Products table (Pricebook)') || { first: 'No products yet.', action: 'Add product' };

// Price history (PG-HIST)
const H = sel ? sel : null, hrows = H ? H.rows.slice().reverse().map((r) => ({ t: r.kind === 'stale' ? 'Marked stale: ' + r.why : r.kind === 'unavailable' ? 'Marked unavailable: ' + r.why : r.kind === 'retired' ? 'Retired: ' + r.why
: r.kind === 'product' ? 'Product added: ' + r.name + '. Earlier prices belong to the retired product.' : r.kind === 'edit' ? 'Product edited: ' + r.what : (r.kind === 'restored' ? 'Default restored: ' : r.kind === 'import' ? 'Imported · ' + r.file + ': ' : '') + usd(r.price) + H.perW + (r.kind === 'price' ? ' · ' + r.source : ''),
m: r.who + ' · ' + r.when + (r.at ? ' · observed ' + r.at : '') })) : [];
if (H && H.base && !H.fresh) hrows.push({ t: usd(H.base.price) + H.perW + ' · store web listing · the default', m: PRICEBOOK.captured + ' · before mail-in rebates and tax' });
const hv = H ? { title: H.line + ' · ' + H.name, sub: H.store + ' · ' + H.unit + ' · SKU ' + (H.sku || 'unset'), rows: hrows, none: !hrows.length, status: H.status, pill: H.pill,
canEnter: mayPrice && !H.retired, enterLabel: H.markOn ? 'Re-enter price now…' : 'Enter price…', canRestore: mayPrice && H.custom, offR: mayPrice && H.custom ? offLine('Restoring the default') : '', owner: owner && !H.retired, retired: !!H.retired } : {};

// Enter price (PG-PRICE)
const srcs = PRICEBOOK.sources.map((k) => ({ label: k.replace(/^./, (c) => c.toUpperCase()), pressed: F.source === k ? 'true' : 'false',
pick: () => this.setState({ pgF: Object.assign({}, S().pgF, { source: k }), pgE: Object.assign({}, S().pgE, { source: '' }), shDirty: true }) }));
const pgPriceSave = () => { const p = num(F.price), errs = { price: p === null || p <= 0 ? 'Enter the price' + (sel && sel.per === 'each' ? ' each' : ' per ' + (sel ? sel.per : 'package')) + ' in dollars and cents.' : '', source: F.source ? '' : 'Choose where the price comes from.' };
if (!sel || bad(errs)) return; const id = sel.id, old = S().pgHist, oldM = S().pgMark;
save(() => { const at = String(F.at || '').trim(), row = { kind: 'price', price: p, source: F.source, who: first, when: this.pgWhen(), at };
this.pgAddRow(id, row, { pgMark: Object.assign({}, S().pgMark, { [id]: null }) }); story('custom.' + id, { value: p, who: first, when: this.pgWhen() }); story('mark.' + id, false);
this.kitDone(sel.line + ': ' + usd(p) + sel.perW + ' saved. Status: ' + (this.kitIsSet(setting('MAT-7')) ? 'Current' : 'Freshness unknown (MAT-7)'), () => { story('price.' + id, (old || {})[id] || []); story('custom.' + id, false); this.setState({ pgHist: old, pgMark: oldM, shStory: story() }); }); }); };

// Mark stale / unavailable, retire (K6)
const markOpen = (kind) => (e) => { if (!sel) return; const id = sel.id, line = sel.line;
this.kitReasonOpen({ title: (kind === 'stale' ? 'Mark stale · ' : 'Mark unavailable · ') + line, label: kind === 'stale' ? 'Why the price is stale' : 'Why it is unavailable', confirm: kind === 'stale' ? 'Mark stale' : 'Mark unavailable',
hint: 'The flag holds until a newer price is entered.', offAct: kind === 'stale' ? 'Marking a price stale' : 'Marking a product unavailable' }, e, (r, t) => {
const why = String(t || r || '').trim() || 'no reason typed', rec = { kind, why, who: first, when: this.pgWhen() }, oldH = S().pgHist, oldM = S().pgMark;
this.pgAddRow(id, rec, { pgMark: Object.assign({}, S().pgMark, { [id]: rec }) }); story('mark.' + id, rec);
this.shToast(line + ' marked ' + (kind === 'stale' ? 'stale' : 'unavailable'), () => { story('price.' + id, (oldH || {})[id] || []); story('mark.' + id, (oldM || {})[id] || false); this.setState({ pgHist: oldH, pgMark: oldM, shStory: story() }); }); }); };
const retireOpen = (e) => { if (!sel) return; const id = sel.id, line = sel.line, name = sel.name;
this.kitReasonOpen({ title: 'Retire ' + name, label: 'Why it is retired', confirm: 'Retire', hint: 'Coverage and unit are fixed once a price exists: retire and add a new product. Its prices stay in the history.', offAct: 'Retiring a product' }, e, (r, t) => {
const why = String(t || r || '').trim() || 'no reason typed', oldH = S().pgHist, oldP = S().pgProd;
this.pgAddRow(id, { kind: 'retired', why, who: first, when: this.pgWhen() }); this.pgSetMap('pgProd', id, Object.assign({}, (S().pgProd || {})[id] || {}, { retired: true }));
this.shToast(name + ' retired. ' + line + ' has no product.', () => { story('price.' + id, (oldH || {})[id] || []); story('product.' + id, (oldP || {})[id] || false); this.setState({ pgHist: oldH, pgProd: oldP, shStory: story() }); }); }); };
const restore = (l) => { const id = l.id, oldH = S().pgHist; this.pgAddRow(id, { kind: 'restored', price: l.base.price, who: first, when: this.pgWhen() }); story('custom.' + id, false);
this.shToast(l.line + ' back to its default, ' + usd(l.base.price) + l.perW, () => { story('price.' + id, (oldH || {})[id] || []); this.setState({ pgHist: oldH, shStory: story() }); }); };

// Add / Edit product (PG-PROD). Coverage and unit are fixed once a price exists.
const editing = open === 'PG-PROD' && !!st.pgSel, ed = editing ? sel : null, fixed = !!(ed && ed.hasPrice);
const empty = pn.first ? lines : lines.filter((l) => l.retired), lineOpts = empty.map((l) => ({ label: l.line, pressed: F.line === l.id ? 'true' : 'false', pick: () => this.setState({ pgF: Object.assign({}, S().pgF, { line: l.id }), pgE: Object.assign({}, S().pgE, { line: '' }), shDirty: true }) }));
const pgProdSave = () => { const name = String(F.name || '').trim(), id = editing ? st.pgSel : F.line;
const errs = { line: editing || id ? '' : 'Choose the recipe line.', name: name ? '' : 'Enter the product’s name.', unit: fixed || String(F.unit || '').trim() ? '' : 'Enter how it is sold, like box or roll.' };
if (bad(errs)) return; const oldH = S().pgHist, oldP = S().pgProd, cur = (oldP || {})[id] || {};
save(() => { const rec = Object.assign({}, cur, { name, sku: String(F.sku || '').trim(), active: F.active !== false });
if (!fixed) Object.assign(rec, { unit: String(F.unit || '').trim(), cov: String(F.cov || '').trim(), covFrom: String(F.covFrom || '').trim() });
if (!editing) Object.assign(rec, { retired: false, fresh: true, covSub: '', per: rec.unit.replace(/\s*\(.*$/, '') || 'each' });
this.pgAddRow(id, editing ? { kind: 'edit', what: name + (rec.sku ? ', SKU ' + rec.sku : '') + (rec.active ? '' : ', not active'), who: first, when: this.pgWhen() } : { kind: 'product', name, who: first, when: this.pgWhen() });
this.pgSetMap('pgProd', id, rec);
this.kitDone((editing ? 'Product saved: ' : 'Product added: ') + name, () => { story('price.' + id, (oldH || {})[id] || []); story('product.' + id, (oldP || {})[id] || false); this.setState({ pgHist: oldH, pgProd: oldP, shStory: story() }); }); }); };

// Rates (P-128 Change a rate)
const rates = this.pgRateIds().filter((id) => this.pgRateSee(B, id)).map((id) => { const s = setting(id), c = (st.pgCust || {})[id], may2 = this.pgRateMay(B, id);
const isSet = this.kitIsSet(s), rule = id === 'LAB-7', pr = (st.pgProp || {})[id] || null, rt = (st.pgRet || {})[id] || null, mineP = !!pr && propose && pr.who === first;
const fmt = (v) => this.pgFmtRate(id, v), useT = c ? fmt(c.value) : isSet ? this.pgSv(s) : 'unknown', oldH = st.pgHist, hl = (row) => this.pgAddRow(id, Object.assign({ when: this.pgWhen() }, row));
const why = (h) => (h.why ? 'Why: ' + h.why + ' · ' : ''), hRows = ((oldH || {})[id] || []).slice().reverse().map((h) => (h.kind === 'proposed' ? { t: 'Proposed by ' + h.who + ': ' + fmt(h.value), m: why(h) + h.when }
  : h.kind === 'accepted' ? { t: 'Accepted by ' + h.who + ': ' + fmt(h.value), m: 'Proposed by ' + h.from + ' · ' + h.when } : h.kind === 'returned' ? { t: 'Returned by ' + h.who + ': ' + h.why, m: h.from + '’s ' + fmt(h.value) + ' · ' + h.when }
  : h.kind === 'withdrawn' ? { t: 'Withdrawn by ' + h.who, m: fmt(h.value) + ' · ' + h.when } : h.kind === 'restored' ? { t: 'Back to the default, by ' + h.who, m: h.when } : { t: 'Changed by ' + h.who + ': ' + fmt(h.value), m: why(h) + h.when })), hOpen = !!(st.pgRateH || {})[id];
return { id, name: s.name, chip: this.pgChip(id), isUnk: !isSet && !c, hasVal: isSet && !c, isCustom: !!c, val: id === 'LAB-3' && isSet ? '+' + s.value : this.pgSv(s), valSub: rule ? 'Rule · no single value' : 'Default · set', valCls: rule ? '' : 'sv-num',
cval: c ? fmt(c.value) : '', cchip: c ? 'Custom · ' + c.who + ' · ' + this.pgDay(c.when) : '', cdef: c ? 'Default ' + (isSet ? this.pgSv(s) : 'unknown') + ' · ' + id : '',
canChange: may2 && !(propose && pr && !mineP), canRestore: !!c && may2 && !propose, readOnly: !may2, notPrice: id === 'LAB-2' || id === 'LAB-4', notPriceT: id === 'LAB-2' ? 'Not a price: it sets where the customer’s pitch add-on starts.' : 'Not a price: it sets where the first steep band ends, which moves the customer’s price.', changeAria: 'Change ' + s.name + ', ' + id,
hasProp: !!pr, propT: pr ? 'Proposed by ' + pr.who + ', ' + this.pgDay(pr.when) + ': ' + fmt(pr.value) + '. ' + ((PEOPLE[String(pr.who).toLowerCase()] || {}).role === 'pm' ? 'Waiting for approval.' : 'Waiting for Carson or an Admin.') : '',
hasH: hRows.length > 0, hRows, hOpen: hOpen ? 'true' : 'false', hShow: hOpen && hRows.length > 0, hAria: 'History of ' + s.name + ', ' + hRows.length + (hRows.length === 1 ? ' change' : ' changes'), hToggle: () => this.setState({ pgRateH: Object.assign({}, S().pgRateH, { [id]: !hOpen }) }), propWhy: pr && pr.reason ? 'Why: ' + pr.reason + ' · In use: ' + useT : '',
canDecide: !!pr && owner, canWithdraw: mineP, offP: pr && owner ? offLine('Accepting a proposal') : mineP ? offLine('Withdrawing a proposal') : '', offR: c && may2 && !propose ? offLine('Restoring the default') : '', hasRet: !!rt && !pr, retT: rt ? 'Returned by ' + rt.by + ', ' + this.pgDay(rt.when) + ': ' + rt.why + '. ' + rt.who + '’s ' + fmt(rt.value) + ' was not used; the rate in use stays.' : '',
change: (e) => this.pgForm('PG-RATE', e, id, { value: mineP ? String(pr.value) : c ? String(c.value) : '', reason: mineP ? pr.reason || '' : '' }), restoreAria: 'Restore the default for ' + s.name,
acceptAria: 'Accept ' + (pr ? pr.who + '’s ' : '') + s.name, returnAria: 'Return ' + (pr ? pr.who + '’s ' : '') + s.name, withdrawAria: 'Withdraw your proposal for ' + s.name,
accept: () => { if (!pr || off || S().kitBusy) return; const oldC = S().pgCust, oldP = S().pgProp, rec = { value: pr.value, who: pr.who + ', accepted by ' + first, when: this.pgWhen(), reason: pr.reason || '', proposedBy: pr.who, acceptedBy: first };
this.pgSetMap('pgCust', id, rec); story('proposed.' + id, false); hl({ kind: 'accepted', value: pr.value, who: first, from: pr.who }); this.setState({ pgProp: Object.assign({}, S().pgProp, { [id]: null }), shStory: story() });
this.shToast(s.name + ' is now ' + fmt(pr.value) + ', proposed by ' + pr.who + ' and accepted by ' + first, () => { story('custom.' + id, (oldC || {})[id] || false); story('proposed.' + id, pr); story('price.' + id, (oldH || {})[id] || []); this.setState({ pgCust: oldC, pgProp: oldP, pgHist: oldH, shStory: story() }); }); },
giveBack: (e) => { if (!pr) return; this.kitReasonOpen({ title: 'Return · ' + s.name, label: 'Why it goes back to ' + pr.who, confirm: 'Return', hint: pr.who + ' reads this on the row. The rate in use stays.', offAct: 'Returning a proposal' }, e, (r, t) => {
const why = String(t || r || '').trim() || 'no reason typed', oldP = S().pgProp, oldR = S().pgRet, rec = { value: pr.value, who: pr.who, by: first, why, when: this.pgWhen() };
story('proposed.' + id, false); story('returned.' + id, rec); hl({ kind: 'returned', value: pr.value, who: first, from: pr.who, why }); this.setState({ pgProp: Object.assign({}, S().pgProp, { [id]: null }), pgRet: Object.assign({}, S().pgRet, { [id]: rec }), shStory: story() });
this.shToast(s.name + ': ' + pr.who + '’s proposal returned', () => { story('proposed.' + id, pr); story('returned.' + id, (oldR || {})[id] || false); story('price.' + id, (oldH || {})[id] || []); this.setState({ pgProp: oldP, pgRet: oldR, pgHist: oldH, shStory: story() }); }); }); },
withdraw: () => { if (!mineP || off || S().kitBusy) return; const oldP = S().pgProp; story('proposed.' + id, false); hl({ kind: 'withdrawn', value: pr.value, who: first }); this.setState({ pgProp: Object.assign({}, S().pgProp, { [id]: null }), shStory: story() });
this.shToast('Your proposal for ' + s.name + ' is withdrawn', () => { story('proposed.' + id, pr); story('price.' + id, (oldH || {})[id] || []); this.setState({ pgProp: oldP, pgHist: oldH, shStory: story() }); }); },
restore: () => { if (off || S().kitBusy) return; const old = S().pgCust; this.pgSetMap('pgCust', id, null); hl({ kind: 'restored', who: first }); this.shToast(s.name + ' back to its default' + (isSet ? ', ' + s.value : ''), () => { story('custom.' + id, (old || {})[id] || false); story('price.' + id, (oldH || {})[id] || []); this.setState({ pgCust: old, pgHist: oldH, shStory: story() }); }); } }; });
const rs = st.pgSel && open === 'PG-RATE' ? setting(st.pgSel) : null, ru = rs ? this.pgUnitOf(rs.id) : 'usd';
const pgRateSave = () => { if (!rs) return; const v = num(F.value), id = rs.id, reason = String(F.reason || '').trim();
const errs = { value: v === null ? (ru === 'pct' ? 'Enter a percent, like 12.' : ru === 'pitch' ? 'Enter a pitch, like 7.00.' : 'Enter dollars per square, like 105.00.') : id === 'PRC-6' && v >= 100 ? 'A margin of 100% or more is refused.' : '', reason: reason ? '' : 'Say why the rate changes.' };
if (bad(errs)) return; const old = S().pgCust, oldH = S().pgHist, hl = (row) => this.pgAddRow(id, Object.assign({ value: v, who: first, why: reason, when: this.pgWhen() }, row));
if (propose) { const oldP = S().pgProp, oldR = S().pgRet; save(() => { const rec = { value: v, who: first, when: this.pgWhen(), reason };
story('proposed.' + id, rec); story('returned.' + id, false); hl({ kind: 'proposed' }); this.setState({ pgProp: Object.assign({}, S().pgProp, { [id]: rec }), pgRet: Object.assign({}, S().pgRet, { [id]: null }), shStory: story() });
this.kitDone(rs.name + ': ' + this.pgFmtRate(id, v) + ' sent for approval. The rate in use stays until Carson accepts it.', () => { story('proposed.' + id, (oldP || {})[id] || false); story('returned.' + id, (oldR || {})[id] || false); story('price.' + id, (oldH || {})[id] || []); this.setState({ pgProp: oldP, pgRet: oldR, pgHist: oldH, shStory: story() }); }); }); return; }
save(() => { const rec = { value: v, who: first, when: this.pgWhen(), reason }; this.pgSetMap('pgCust', id, rec); hl({ kind: 'set' });
this.kitDone(rs.name + ' is now ' + this.pgFmtRate(id, v) + ' · Custom', () => { story('custom.' + id, (old || {})[id] || false); story('price.' + id, (oldH || {})[id] || []); this.setState({ pgCust: old, pgHist: oldH, shStory: story() }); }); }); };

// Import prices (P-127)
const imp = st.pgImp || {}, prev = imp.read ? this.pgImpRows(imp.kind) : null, nImp = prev ? prev.changed.length + prev.added.length : 0;
const setImp = (o) => this.setState({ pgImp: Object.assign({}, S().pgImp, o), shDirty: true });
const kinds = [['supplier', 'Supplier prices'], ['labor', 'Labor rates']].map((k) => ({ label: k[1], pressed: imp.kind === k[0] ? 'true' : 'false', pick: () => { if ((S().pgImp || {}).kind !== k[0]) setImp({ kind: k[0], read: false }); } }));
const pgImpGo = () => { if (!prev || !nImp || off) return; const list = prev.changed.concat(prev.added), oldH = S().pgHist, oldM = S().pgMark;
this.kitRun(() => { let hist = Object.assign({}, S().pgHist); const marks = Object.assign({}, S().pgMark);
list.forEach((x) => { hist[x.id] = (hist[x.id] || []).concat({ kind: 'import', price: x.price, file: imp.file, who: first, when: this.pgWhen() }); marks[x.id] = null; story('price.' + x.id, hist[x.id]); story('custom.' + x.id, { value: x.price, who: first, when: this.pgWhen(), file: imp.file }); story('mark.' + x.id, false); });
this.setState({ pgHist: hist, pgMark: marks, shStory: story() });
this.kitDone(nImp + ' prices imported from ' + imp.file, () => { list.forEach((x) => { story('price.' + x.id, (oldH || {})[x.id] || []); story('custom.' + x.id, false); }); this.setState({ pgHist: oldH, pgMark: oldM, shStory: story() }); }); }); };

// Standing price (Set the standing price)
const tarp = st.pgTarp;
const pgTarpSave = () => { const a = num(F.amount), covers = String(F.covers || '').trim();
const errs = { amount: a === null || a <= 0 ? 'Enter the amount in dollars, like 450.00.' : '', covers: covers ? '' : 'Say what the price covers.' };
if (bad(errs)) return; const old = S().pgTarp;
save(() => { const rec = { amount: a, covers, who: first, when: this.pgWhen() }; story('standing.tarp', rec); this.setState({ pgTarp: rec, shStory: story() });
this.kitDone('Emergency tarp standing price: ' + usd(a), () => { story('standing.tarp', old || false); this.setState({ pgTarp: old, shStory: story() }); }); }); };

// Suppliers (P-75); the kit saves for the Owner and the General contractor.
const sups = this.kitSuppliers().map((s) => ({ name: s.name, kind: s.kind, west: s.setting === 'MAT-4', more: [s.phone, s.note].filter(Boolean).join(' · '), hasMore: !!(s.phone || s.note),
edit: (e) => this.kitOpen('P-75', e, {}, { kitSup: { name: s.name } }), editAria: 'Edit ' + s.name }));

const recipe = lines.filter((l) => l.recipe).map((l) => ({ line: l.line, name: l.retired ? 'No product' : l.name, driver: l.driver, pack: 'whole ' + (l.per === 'each' ? 'pieces' : l.per === 'piece' ? '10 ft pieces' : l.per + (l.per === 'box' ? 'es' : 's')) + ', rounded up',
cov: l.covT, ordered: String(l.ordered) }));

return Object.assign({ pgAsOfText: NOW.asOf, pgStaleText: 'Carson changed this at 10:09 am. Reload to see it, then try again.', pgNoteText: 'Prices are entered by hand or imported from a file. Last daily check 5:00 am: no price list to read.', pgHistNote: 'Daily check 5:00 am: no price list to read. Prices are before mail-in rebates; earlier prices keep their times.', pgStoreT: 'West store',
pgRecipeNote: 'The nine lines of an architectural-shingle roof. Each line’s quantity comes from its driver, with the job’s waste, divided by the coverage per package and rounded up to whole packages. The products are the West store’s, the P-1036 supplier.', pgRecipeCap: 'Ordered on P-1036: ' + PICKLISTS['P-1036'].squares.toFixed(2) + ' squares, waste ' + PICKLISTS['P-1036'].waste + '% entered for this job', pgRecipeCol: 'Ordered on P-1036',
pgOwner: owner, pgSales: sales, pgGc: gc, pgMayPrice: mayPrice, pgSeePrice: mayPrice, pgAsOf: pn.offline, pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgRetry: pn.retry,
pgFirstT: pnl.first, pgFirstA: pnl.action, pgFirstGo: (e) => this.pgForm('PG-PROD', e, '', { line: '', name: '', sku: '', unit: '', cov: '', covFrom: '', active: true }),
pgTabs: tabs.map((t) => ({ label: t[1], href: '#tab=' + t[0], cur: t[0] === tab ? 'page' : null })), pgIs: is,
pgAddOff: allHave, pgAddOn: !allHave, pgAdd: (e) => this.pgForm('PG-PROD', e, '', { line: empty.length === 1 ? empty[0].id : '', name: '', sku: '', unit: '', cov: '', covFrom: '', active: true }),
pgImpOpen: (e) => this.pgOpen2('PG-IMP', e.currentTarget, { pgImp: { file: '', kind: 'supplier', read: false } }),
pgMat4: 'MAT4', pgFilters: [fopt('all', 'All'), fopt('stale', 'Stale'), fopt('noprice', 'No price')], pgRows: rows, pgRowsAny: rows.length > 0, pgRowsNone: rows.length === 0,
pgNoneT: fil === 'stale' ? 'No line is marked stale.' : 'Every recipe line has a price.', pgShowAll: () => this.setState({ pgFilter: 'all' }),
pgH: hv, pgHEnter: (e) => sel && this.pgForm('PG-PRICE', e, sel.id, { price: '', source: '', at: '' }), pgHRestore: () => { if (sel && sel.custom && !off && !S().kitBusy) { this.shClose(true); restore(sel); } },
pgHStale: markOpen('stale'), pgHUnav: markOpen('unavailable'), pgHRetire: retireOpen,
pgHEdit: (e) => sel && this.pgForm('PG-PROD', e, sel.id, { name: sel.name, sku: sel.sku || '', unit: sel.unit, cov: sel.cov || '', covFrom: sel.covFrom || '', active: sel.active !== false }),
pgP: sel ? { title: (sel.markOn ? 'Re-enter price now · ' : 'Enter price · ') + sel.line, name: sel.name + ' · ' + sel.store, perL: sel.per === 'each' ? 'Price each, dollars' : 'Price per ' + sel.per + ', dollars', unit: sel.unit, cur: sel.hasPrice ? 'Last good price: ' + sel.priceT + ' · ' + sel.srcT : 'No price on file: unknown.' } : {},
pgF: F, pgIn: { price: pin('price'), at: pin('at'), name: pin('name'), sku: pin('sku'), unit: pin('unit'), cov: pin('cov'), covFrom: pin('covFrom'), value: pin('value'), reason: pin('reason'), amount: pin('amount'), covers: pin('covers') },
pgErr: E, pgBad: Object.keys(Object.assign({ price: 0, source: 0, at: 0, name: 0, line: 0, unit: 0, value: 0, reason: 0, amount: 0, covers: 0 }, E)).reduce((m, k) => { m[k] = E[k] ? 'true' : 'false'; return m; }, {}),
pgSrcs: srcs, pgPriceSave, pgSaveLabel: busy('Save', 'Saving…'), pgBusy: !!st.kitBusy || off,
pgOffPrice: offLine('Entering a price'), pgOffProd: offLine('Saving a product'), pgOffRate: offLine('Changing a rate'), pgOffImp: offLine('Importing prices'), pgOffTarp: offLine('Setting the standing price'),
pgStale: !!st.pgStale, pgStaleReload: () => this.setState({ pgStale: false, pgStaleOk: true, pgF: Object.assign({}, S().pgF0), pgE: {}, shDirty: false }), pgStaleKeep: () => this.setState({ pgStale: false, pgStaleOk: true }),
pgPr: { edit: editing, add: !editing, title: editing && ed ? 'Edit product · ' + ed.line : 'Add product', fixed, free: !fixed, lineOpts, many: empty.length > 1, one: empty.length === 1, lineT: empty.length === 1 ? empty[0].line : '', active: F.active !== false ? 'true' : 'false', activeT: F.active !== false ? 'Active' : 'Not active',
unitT: ed ? ed.unit : '', covT: ed ? ed.covT : '' }, pgActTog: () => this.setState({ pgF: Object.assign({}, S().pgF, { active: S().pgF.active === false }), shDirty: true }), pgProdSave,
pgEntered: PRICEBOOK.entered, pgRates: rates, pgRateNote: sales ? 'Customer base rates, and the pitch step and its bound. Labor rates and costs are internal.' + (propose ? ' A change you make is sent to Carson for approval; the rate in use stays until he accepts it.' : '') : gc ? 'Labor rates. The pitch step and its bound set where the customer’s pitch add-on starts, so only Carson changes them.' : 'Every rate line with its default. A custom value keeps who set it and when.',
pgR: rs ? { title: 'Change a rate · ' + rs.name, def: 'Default: ' + (this.kitIsSet(rs) ? (rs.id === 'LAB-3' ? '+' : '') + this.pgSv(rs) : 'unknown') + ' · ' + rs.id + ' · on the signed list', unit: ru === 'pct' ? 'percent' : ru === 'pitch' ? 'rise per 12' : 'dollars per square',
label: ru === 'pct' ? 'New value, percent' : ru === 'pitch' ? 'New value, rise per 12' : 'New value, dollars per square', notPrice: rs.id === 'LAB-2' || rs.id === 'LAB-4',
notPriceT: rs.id === 'LAB-4' ? 'Not a price: it sets where the first steep band ends, so it moves the customer’s price.' : 'Not a price: it sets where the customer’s pitch add-on starts, so it moves the customer’s price.',
propose, go: propose ? busy('Send for approval', 'Sending…') : busy('Save', 'Saving…') } : {}, pgRateSave,
pgImp: { file: imp.file || '', fileLine: (imp.file || '') + ' · 11 rows', hasFile: !!imp.file, noFile: !imp.file, read: !!imp.read, canRead: !!imp.file && !imp.read, kinds, prev: prev || { changed: [], added: [], same: [], none: [], bad: [] },
nC: prev ? prev.changed.length : 0, nA: prev ? prev.added.length : 0, nS: prev ? prev.same.length : 0, nN: prev ? prev.none.length : 0, nB: prev ? prev.bad.length : 0,
goLabel: st.kitBusy ? 'Importing…' : nImp ? 'Import ' + nImp + ' prices' : 'Nothing to import', goOff: !nImp || !!st.kitBusy || off, nothing: !!prev && !nImp },
pgImpPick: () => setImp({ file: 'prices-nov.csv', read: false }), pgImpRead: () => setImp({ read: true }), pgImpGo,
pgTarp: tarp ? { has: true, t: usd(tarp.amount), covers: tarp.covers, m: tarp.who + ' · ' + tarp.when } : { has: false }, pgTarpNone: !tarp,
pgTarpOpen: (e) => this.pgForm('PG-TARP', e, '', tarp ? { amount: String(tarp.amount), covers: tarp.covers } : { amount: '', covers: '' }), pgTarpLabel: tarp ? 'Change the standing price…' : 'Set the standing price…', pgTarpSave,
pgSups: sups, pgSupAdd: (e) => this.kitOpen('P-75', e, {}, { kitSup: {} }),
pgRecipe: recipe, pgRecipeJob: 'P-1036: ' + PICKLISTS['P-1036'].squares.toFixed(2) + ' squares, waste ' + PICKLISTS['P-1036'].waste + '% entered for this job' });
}
// PAGE:LOGIC end
}
Component.page = PAGE;

return Component;
}
