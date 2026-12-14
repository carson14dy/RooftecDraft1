// The sample build's Project materials board (logic rewrite, 2026-12-14). The design's own logic for the pinned Project-Materials.dc.html, relocated here from
// app/ui/legacy/Project-Materials.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no
// legacy file for this board any more). It is hand-owned from here: the live page (app/pages/project/materials/) shares nothing with it and never imported it, and the
// sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  story, NOW, person, role, own, PICKLISTS, STORY_TIMES, panel,
  may, usd, PRICEBOOK, JOBS, permit, word,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Project-Materials.dc.html', title: 'Project materials', nav: 'pipeline', frame: 'project', tab: 'materials', defaultJob: 'P-1036', area: null };
// PAGE end
export function sampleMaterials(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's and the company's names are the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Project materials (B13) on P-1036 (default), P-1039 (draft, held) and P-1032 (all delivered, one return): finding line, Order card
// (P-71 Place order, Confirm delivery, Move delivery P-76, pickup or delivery, readiness line, warnings), six fulfillment tiles, tabs
// Pick list / Order and deliveries / Returns / Costs (P-74, Owner and General contractor; the margin line Owner only), Line events and the small line sheets, receipt photo, timeline,
// supplier card. Kit sheets: P-72 waste, P-73 record delivery, P-75 supplier, P-76 reschedule, P-98 camera, K6 reason.
// Page facts (story keys, n = the job number): n.matEvents (every line event), n.order (P-71), n.fulfil, n.supplier, n.costs (P-74),
// n.receipts, n.deliveryConfirmed { by, how, for, tag }. Mark short on the shingle line writes 1036.short4; an office Record delivery
// withdraws the 1036.short4 the kit writes for a partial delivery (only Mark short or the crew check-in marks units short).
pageState() { return { pgF: {}, pgE: {}, pgMsg: '', pgFocus: '', pgFacts: {}, pgTab: '', pgLn: -1, pgRcAsk: false }; }
pgFactsNow() { return Object.assign({}, (this.state || {}).pgFacts || {}, story()); }
pgPut(o) { Object.keys(o).forEach((k) => story(k, o[k])); this.setState({ shStory: story(), pgFacts: Object.assign({}, (this.state || {}).pgFacts, o) }); }
pgStamp() { return NOW.short + ', ' + NOW.time; }
pgJob() { const st = this.state || {}; return st.kitJob || PAGE.defaultJob; }
pgN(job) { return job.slice(2); }
pgObj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
pgEvs(f, job) { const l = f[this.pgN(job) + '.matEvents']; return Array.isArray(l) ? l : []; }
pgEv(job, ev) { const f = this.pgFactsNow(), me = person((this.state || {}).shWho); this.pgPut({ [this.pgN(job) + '.matEvents']: this.pgEvs(f, job).concat(Object.assign({ id: 'e' + Date.now() + Math.floor(Math.random() * 1000), at: this.pgStamp(), by: me.name }, ev)) }); }
// Prices: the Owner and the General contractor; Sales only with "Sees internal costs" and only on an own job.
pgPrice(who, job) { const R = role(who); return R === 'owner' || R === 'gc' || (R === 'sales' && !!story()['grant.' + person(who).id + '.seesCosts'] && own(job, who)); }
pgDoer(who) { const R = role(who); return R === 'owner' || R === 'gc'; }
pgCosts(f, job) { const k = PICKLISTS['P-1032'].costs, base = job === 'P-1032' ? [{ id: 'c32i', kind: 'invoice', amount: k.invoice, ref: '', day: '' }, { id: 'c32c', kind: 'credit', amount: -k.credit, inv: 'c32i', note: '3 bundles returned Nov 12, photo of the slip' }, { id: 'c32p', kind: 'payment', amount: k.paid, ref: '', day: '' }] : []; const l = f[this.pgN(job) + '.costs']; return base.concat(Array.isArray(l) ? l : []); }
pgReceipts(f, job) { const base = job === 'P-1032' ? [{ id: 'r32', subject: 'Store receipt', state: 'uploaded' }] : []; const l = f[this.pgN(job) + '.receipts']; return base.concat(Array.isArray(l) ? l : []); }
// The delivery or pickup entry: the registry's, a P-71 purchase, P-76 moves (n.rescheduled) and the pickup or delivery choice.
pgDelivery(f, job) {
const n = this.pgN(job), ord = this.pgObj(f[n + '.order']), ful = this.pgObj(f[n + '.fulfil']);
const o = job === 'P-1036' ? { mode: 'Delivery', when: 'Wed Nov 18, 7:00 am', place: 'driveway' } : ord ? { mode: ord.mode, when: ord.date, place: 'driveway' } : { mode: 'Undecided', when: '', place: '' };
const rs = this.pgObj(f[n + '.rescheduled']);
if (rs && rs.line) rs.line.split(' · ').forEach((seg) => { const m = seg.match(/^Delivery (.*?)(, tentative)?$/); if (m) { o.when = m[1]; o.moved = rs.reason; } });
if (ful && ful.mode) o.mode = ful.mode;
const c = f[n + '.deliveryConfirmed'], co = this.pgObj(c);
o.conf = c ? (co ? (co.for === o.when ? co : null) : (o.when === 'Wed Nov 18, 7:00 am' ? { tag: STORY_TIMES['1036.deliveryConfirmed'], how: '' } : null)) : null;
return o;
}
pgSupName(f, job) { const n = this.pgN(job), s = f[n + '.supplier'], ord = this.pgObj(f[n + '.order']); return typeof s === 'string' && s ? s : job === 'P-1036' ? 'West store' : ord ? ord.supplier : null; }
// Lines with their counts. open = ordered + reordered − delivered − short − cancelled; reorderable = short + cancelled − reordered;
// returnable = delivered + delivered wrong − returned. Units marked short or cancelled that arrive after all come off short first.
pgModel(job, f) {
const n = this.pgN(job), PL = PICKLISTS['P-1036'].lines, evs = this.pgEvs(f, job), ord = this.pgObj(f[n + '.order']);
const bought = job !== 'P-1039' || !!ord, held = job === 'P-1039' && !f['1039.holdReleased'], waste = this.kitWasteOf(job);
let base;
if (job === 'P-1032') base = PICKLISTS['P-1032'].lines.map((l) => ({ name: l[0], unit: l[1], qty: l[2], price: null, ext: null, d: l[2], ret0: l[0] === 'Architectural shingle' ? 3 : 0 }));
else if (job === 'P-1036') { const kd = this.kitDelivLines('P-1036'); base = PL.map((l, i) => ({ name: l[0], unit: l[1], qty: l[2], price: l[3], ext: l[4], d: kd[i] ? kd[i].got : 0, ret0: 0 })); }
else { const b = waste ? Math.ceil(22.80 * (1 + waste.pct / 100) * 100 / 32.8) : null;
const pp = (i) => (ord && Array.isArray(ord.prices) && ord.prices[i] !== undefined ? ord.prices[i] : l0(i)), l0 = (i) => PL[i][3];
base = PL.map((l, i) => ({ name: l[0], unit: l[1], qty: i === 0 ? b : null, price: pp(i), paid: !!(ord && Array.isArray(ord.prices)), ext: i === 0 && b !== null && pp(i) !== null ? Math.round(b * pp(i) * 100) / 100 : null, d: 0, ret0: 0, why: waste ? 'unknown · Coverage per package · Carson' : 'unknown · Waste for this job · QTY-3 · Carson' })); }
if (job === 'P-1036' && f['1036.changeOrderAccepted']) { base.push({ name: 'Ridge vent', unit: 'ft', qty: 42, price: null, ext: null, d: 0, ret0: 0, co: '+42 ft ridge vent · change order v3', toOrder: true }); base[6].flag = 'Cancel with the supplier · change order v3'; }
const lines = base.map((l, i) => {
const mine = evs.filter((e) => e.line === l.name), sum = (k) => mine.filter((e) => e.kind === k).reduce((a, e) => a + (Number(e.units) || 0), 0);
let s = sum('short'); if (job === 'P-1036' && i === 0 && typeof f['1036.short4'] === 'number') s = Math.max(s, f['1036.short4']);
const c = sum('cancel'), ro = sum('reorder'), w = sum('wrong'), ret = l.ret0 + sum('return'), q = l.qty;
const subs = mine.filter((e) => e.kind === 'sub').map((e) => Object.assign({}, e, { state: (mine.filter((x) => x.kind === 'subDec' && x.ref === e.id).slice(-1)[0] || {}).state || 'proposed' }));
if (q === null) return Object.assign(l, { i, unk: true, s: 0, c: 0, ro: 0, w: 0, ret: 0, open: null, reo: 0, retable: 0, subs, mine });
const over = Math.max(0, l.d + s + c - q - ro), s2 = Math.max(0, s - over), c2 = Math.max(0, c - Math.max(0, over - s));
const open = l.toOrder || !bought ? q : Math.max(0, q + ro - l.d - s2 - c2);
return Object.assign(l, { i, unk: false, s: s2, c: c2, ro, w, ret, open, reo: Math.max(0, s2 + c2 - ro), retable: Math.max(0, l.d + w - ret), subs, mine });
});
const real = lines.filter((l) => !l.unk && !l.toOrder);
const complete = bought && real.length === lines.filter((l) => !l.toOrder).length && real.every((l) => l.open === 0 && l.reo === 0);
const subOpen = lines.some((l) => l.subs.some((s) => s.state !== 'accepted')), got = real.some((l) => l.d > 0);
return { lines, real, bought, held, ord, waste, complete, subOpen, got, evs };
}
pgLnWord(l, m, job) {
if (l.unk) return 'unknown';
if (m.held) return 'Held';
if (!m.bought) return 'Draft';
if (l.toOrder) return 'To order · change order v3';
const w = [l.open === 0 && l.reo === 0 ? (job === 'P-1032' ? 'Delivered Fri Nov 6' : 'Delivered') : l.d > 0 ? 'Part delivered' : job === 'P-1036' ? 'Ordered, acknowledged' : 'Ordered'];
if (l.s) w.push(l.s + ' short'); if (l.c) w.push(l.c + ' cancelled by the store'); if (l.ro) w.push(l.ro + ' reordered'); if (l.w) w.push(l.w + ' delivered wrong'); if (l.ret) w.push(l.ret + ' returned');
l.subs.forEach((s) => w.push(s.state === 'proposed' ? 'substitution not settled' : s.state === 'refused' ? 'substitution refused' : 'substitution accepted'));
if (l.flag) w.push(l.flag);
return w.join(' · ');
}
// The finding line, newest state first.
pgFind(job, m, dv) {
if (job === 'P-1039') { if (m.held) return ['Draft pick list from the agreement of Nov 13. Orders are held: cancellation windows open.', 'is-warn'];
if (!m.ord) return ['Draft pick list. The hold is released; the order is not placed yet.', 'is-warn'];
return ['Purchased ' + m.ord.day + ' by ' + m.ord.by + '. ' + (dv.mode === 'Pickup' ? 'Pickup ' + dv.when + '.' : dv.mode === 'Delivery' ? 'Delivery ' + dv.when + (dv.conf ? ' is confirmed.' : ' is not confirmed.') : 'Pickup or delivery not decided.'), 'is-warn']; }
if (job === 'P-1032') return ['Everything delivered Fri Nov 6. 3 bundles returned Thu Nov 12; supplier credit recorded.', 'is-ok'];
if (m.complete) return ['Everything ordered is delivered.', 'is-ok'];
if (!m.got) { const sc = m.real.filter((l) => l.s || l.c).map((l) => l.name + ': ' + [l.s ? l.s + ' short' : '', l.c ? l.c + ' cancelled by the store' : ''].filter(Boolean).join(', ')).join('; ');
return ['Purchased Nov 12. ' + (dv.mode === 'Pickup' ? 'Pickup at the West store ' + dv.when.replace(', 7:00 am', '') + '.' : dv.mode === 'Delivery' ? 'Delivery ' + dv.when + (dv.conf ? ' is confirmed.' : ' is not confirmed.') : 'Pickup or delivery not decided.') + (sc ? ' ' + sc + '.' : ''), 'is-warn']; }
const left = m.real.filter((l) => l.open > 0 || l.reo > 0 || l.s > 0), l = left[0];
if (!l) return ['Everything ordered is delivered.', 'is-ok'];
const t = l.s ? (l.i === 0 ? l.d + ' of ' + l.qty + ' bundles delivered, ' + l.s + ' short' : l.name + ': ' + l.d + ' of ' + l.qty + ' delivered, ' + l.s + ' short') + (l.ro ? ' (' + l.ro + ' reordered)' : '')
: l.name + ': ' + l.d + ' of ' + l.qty + ' delivered, ' + l.open + ' open';
return [t + (left.length > 1 ? ' · ' + (left.length - 1) + (left.length === 2 ? ' other line' : ' other lines') + ' open.' : '.'), 'is-warn'];
}
pgOpenSheet(pop, e, F, extra) {
const t = e && e.currentTarget ? e.currentTarget : (e && e.nodeType ? e : null);
this._pgF0 = Object.assign({}, F);
this.shOpen(pop, t, Object.assign({ pgF: Object.assign({}, F), pgE: {}, pgMsg: '', kitBusy: false, kitStale: false, kitStaleOk: false }, extra || {}));
}
pgBad(errs, msg) {
const keys = Object.keys(errs).filter((k) => errs[k]);
if (!keys.length) return false;
this.setState({ pgE: errs, pgMsg: msg || (keys.length > 1 ? 'Fix the ' + keys.length + ' marked fields. Nothing was recorded.' : ''), pgFocus: msg ? 'pg-msg' : 'pg-f-' + keys[0] });
return true;
}
pgSave(fn) { if (this.shOffline()) return; this.kitSave(() => this.kitRun(fn)); }
// Money as typed: "1,250.00" or "1250.5"; a comma for cents ("9.400,00") is refused.
pgAmt(v, zero) {
const s = String(v || '').trim().replace(/^\$/, '').replace(/\s/g, '');
if (!s) return { err: 'Enter the amount.' };
if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s) || /^\d+,\d{1,2}$/.test(s)) return { err: 'Use a point for cents, like 9,400.00.' };
if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(s)) return { err: 'Enter an amount like 1,250.00.' };
const n = Math.round(Number(s.replace(/,/g, '')) * 100) / 100;
return !zero && n <= 0 ? { err: 'Enter an amount above zero.' } : { n };
}
pgOpen(id) {
const st = this.state || {}, job = this.pgJob();
if (id === 'delivery' && job === 'P-1036' && this.pgDoer(st.shWho) && this.kitDelivLines('P-1036').some((l) => l.open > 0)) this.kitOpen('P-73', null, {}, { kitDeliv: { job: 'P-1036', mode: 'record' } });
}
pgReset() { this.setState({ pgTab: '' }); }
pgUpdate(p) {
const st = this.state || {};
if (st.pgFocus && st.pgFocus !== p.pgFocus) { setTimeout(() => { const el = this.shEl((this.state || {}).pgFocus); if (el) el.focus(); this.setState({ pgFocus: '' }); }, 0); }
if (st.kitJob !== p.kitJob || (st.kitHash || {}).tab !== (p.kitHash || {}).tab) { if (st.pgTab) this.setState({ pgTab: '' }); }
}
pgFrameActs() {
const st = this.state || {}, job = this.pgJob(), R = role(st.shWho), a = [];
if (job === 'P-1036' && this.pgDoer(st.shWho)) {
a.push({ label: 'Download pick list', popup: 'menu', go: (e) => this.shToggle('PG-DL', e) });
if (this.kitDelivLines('P-1036').some((l) => l.open > 0)) a.push({ label: 'Record delivery', popup: 'dialog', go: (e) => this.kitOpen('P-73', e, {}, { kitDeliv: { job: 'P-1036', mode: 'record' } }) });
}
if (job === 'P-1039' && R === 'owner') a.push({ label: 'Enter waste for this job', popup: 'dialog', go: (e) => this.kitOpen('P-72', e, {}, { kitFor: 'P-1039' }) });
return a;
}
// Kit hooks: a delivery, waste, a move and a photo become timeline events.
pgDelivered(job, got) {
const st = this.state || {}, rec = (st.kitDeliv || {}).mode !== 'checkin', P = PICKLISTS[job] || {};
const left = (P.lines || []).filter((l) => (Number(got[l[0]]) || 0) < l[2]).map((l) => l[0] + ': ' + (Number(got[l[0]]) || 0) + ' of ' + l[2] + ' delivered, ' + (l[2] - (Number(got[l[0]]) || 0)) + ' open');
if (rec && job === 'P-1036') this.pgPut({ '1036.short4': false });
this.pgEv(job, { kind: 'delivered', t: (rec ? 'Delivery recorded' : 'Delivery checked in') + (left.length ? ': ' + left.join(' · ') : ': every line in full') });
}
pgWaste(job, rec) { this.pgEv(job, { kind: 'waste', t: 'Waste ' + rec.pct + '% entered for this job: ' + rec.why }); }
pgRescheduled(job, rec) { const m = String(rec.line || '').match(/Delivery (.*?), tentative/); this.pgEv(job, { kind: 'moved', t: 'Delivery moved to ' + (m ? m[1] : 'a new date') + ': ' + rec.reason + (rec.note ? ', ' + rec.note : '') }); }
pgPhotoTaken(job, tile) { const f = this.pgFactsNow(), k = this.pgN(job) + '.receipts', l = Array.isArray(f[k]) ? f[k] : []; this.pgPut({ [k]: l.concat({ id: tile.id, subject: 'Store receipt', state: 'phone' }) }); this.pgEv(job, { kind: 'receipt', t: 'Receipt photographed' }); }
pgTabKey(e) {
const k = e && e.key, ids = this._pgTabs || []; if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].indexOf(k) < 0 || !ids.length) return;
const cur = ids.indexOf(this._pgTabNow), i = k === 'Home' ? 0 : k === 'End' ? ids.length - 1 : (cur + (k === 'ArrowRight' ? 1 : -1) + ids.length) % ids.length;
e.preventDefault(); this.setState({ pgTab: ids[i], pgFocus: 'pg-tab-' + ids[i] });
}
pgCsv() {
if (this.shOffline()) return;
const rows = [['Product', 'SKU', 'Unit', 'Quantity']].concat(PICKLISTS['P-1036'].lines.map((l) => [l[0], 'SKU unset', l[1], String(l[2])]));
const csv = rows.map((r) => r.map((c) => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
try { const b = new Blob([csv], { type: 'text/csv' }), u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = 'pick-list-P-1036.csv'; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); } catch (x) {}
this.shClose(true); this.shToast('Pick list saved as a table file: quantities and SKUs, no prices.');
}
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, R = role(who), owner = R === 'owner', gc = R === 'gc', sales = !owner && !gc, me = person(who), first = me.name.split(' ')[0];
const job = this.pgJob(), n = this.pgN(job), f = this.pgFactsNow(), pn = this.shPanel(), offline = this.shOffline(), F = st.pgF || {}, E = st.pgE || {}, busy = !!st.kitBusy;
const m = this.pgModel(job, f), dv = this.pgDelivery(f, job), price = this.pgPrice(who, job), doer = this.pgDoer(who) && !m.held;
const set = (o) => this.setState({ pgF: Object.assign({}, S().pgF, o), pgE: {}, pgMsg: '', shDirty: true });
const opts = (list, key) => list.map((v) => ({ label: v, pressed: F[key] === v ? 'true' : 'false', pick: () => set({ [key]: v }) }));
const inF = (k) => (e) => { const v = e && e.target ? e.target.value : e; this.setState({ pgF: Object.assign({}, S().pgF, { [k]: v }), pgE: Object.assign({}, S().pgE, { [k]: '' }), pgMsg: '', shDirty: true }); };
const qt = (v) => (v === null || v === undefined ? 'unknown' : String(v));
const [find, findCls] = pn.ready ? this.pgFind(job, m, dv) : [pn.loading ? 'The order is loading.' : pn.unavailable ? 'The order cannot be shown right now.' : 'No pick list yet.', 'pg-find'];
const out = { pgP: job, pgFind: find, pgFindCls: 'pg-find ' + findCls, pgAsOf: pn.offline, pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavail: pn.unavailable, pgRetry: pn.retry,
pgFirstText: (panel('Line table (Materials)') || {}).first || 'No pick list yet.', pgNotReady: !pn.ready };

// Order card: the purchase, Place order (P-71) while not bought, the hold and its reasons, the Owner override and mail grace.
const ordPill = m.held ? ['Held', 'kit-pill is-failed'] : !m.bought ? ['Draft', 'kit-pill is-draft'] : m.complete ? ['Delivered', 'kit-pill is-sent'] : m.got ? ['Part delivered', 'kit-pill is-draft'] : ['Purchased', 'kit-pill is-draft'];
const sup = this.pgSupName(f, job);
Object.assign(out, { pgOrPill: ordPill[0], pgOrPillCls: ordPill[1], pgBought: m.bought,
pgBoughtLine: job === 'P-1036' ? 'Purchased Nov 12 by Jaran · ref 4471' : job === 'P-1032' ? 'Order complete · everything delivered Fri Nov 6' : m.ord ? 'Purchased ' + m.ord.day + ' by ' + m.ord.by + ' · ref ' + m.ord.ref : '',
pgBoughtMeta: job === 'P-1036' ? 'Thu Nov 12 · ' + (sup || 'West store') + ' · supplier acknowledged Fri Nov 13' : job === 'P-1032' ? '3 bundles returned Thu Nov 12 with a photo of the slip' : m.ord ? m.ord.supplier + ' · ' + m.ord.mode.toLowerCase() + ' ' + m.ord.date : '',
// The drawn sample job's own text, as holes so the live page holds none of it (A35a P2): each returns exactly the design's old text.
pgPlaceReadText: 'Not ordered yet. Carson or Jaran places the order.', pgOvrNote: 'on the Agreement tab; it opens Wed Nov 18, 12:00 am',
pgWarnHead: 'Warnings from quote v2', pgWarnPrcText: 'Hidden-condition prices are unknown: ', pgWarnStrip: 'Starter strip rounds up to a full bundle.', pgAsOfText: 'As of 10:12 am',
pgPriceMetaText: 'Prices come from the stores’ online listings, captured Nov 15, before mail-in rebates and tax. Freshness: ',
pgStaleLine: 'This line changed since you opened it. ' + OWNER + ' recorded on it at 10:09 am.', pgStaleOrder: 'This order changed since you opened it. ' + OWNER + ' edited it at 10:09 am.',
pgStaleDel: 'The delivery changed since you opened this. ' + OWNER + ' edited it at 10:09 am.', pgStaleSup: 'The supplier changed since you opened this. ' + OWNER + ' edited it at 10:09 am.',
pgStaleCosts: 'The costs changed since you opened this. ' + OWNER + ' edited them at 10:09 am.', pgPlDate: 'Wed Nov 18', pgPlDay: 'Thu Nov 12',
pgPlaceOn: !m.bought && (owner || gc), pgPlaceRead: !m.bought && sales, pgHoldOn: m.held, pgOverride: m.held && owner, pgOverrideHref: 'Project-Agreement.dc.html#job=P-1039&s=hold', pgMailOn: m.held && owner });
const noWaste = !m.waste;
out.pgPlaceWhy = m.held ? 'Resolve the agreement hold first' : noWaste ? (owner ? 'Enter waste for this job first: order quantities are unknown.' : 'Carson enters waste for this job first: order quantities are unknown.') : offline ? 'Placing an order needs a connection.' : '';
out.pgPlaceOff = m.held || noWaste || offline;
out.pgPlaceGo = (e) => { if (S().kitBusy || this.pgModel(job, this.pgFactsNow()).held) return; const pp = {}; this.pgModel(job, this.pgFactsNow()).lines.forEach((l) => { pp[l.i] = l.price === null ? '' : l.price.toFixed(2); });
this.pgOpenSheet('PG-71', e, { sup: (this.kitSuppliers()[0] || {}).name || '', mode: '', date: '', ref: '', pp }); };
out.pgHoldReasons = [{ t: 'SD right to cancel ends Mon Nov 16, 2:10 pm' }, { t: 'FTC cooling-off ends Tue Nov 17, 11:59 pm (Sunday not counted)' }, { t: 'After both windows, the release time is unknown: mail grace is not set' }];

// Pickup or delivery: the Owner and the General contractor choose; Sales read it.
const modes = ['Pickup', 'Delivery', 'Undecided'];
out.pgFulOn = job !== 'P-1032'; out.pgFulDo = (owner || gc) && job !== 'P-1032' && !m.complete; out.pgFulRead = !out.pgFulDo && job !== 'P-1032';
out.pgFulWord = dv.mode === 'Pickup' ? 'Pickup' + (sup ? ' at ' + sup : '') : dv.mode === 'Delivery' ? 'Delivery to the ' + (dv.place || 'driveway') : 'Not decided';
out.pgFuls = modes.map((v) => ({ label: v, pressed: dv.mode === v ? 'true' : 'false', pick: () => {
const f2 = this.pgFactsNow(), d2 = this.pgDelivery(f2, job); if (d2.mode === v || this.shOffline()) return;
const old = f2[n + '.fulfil'] || false; this.pgPut({ [n + '.fulfil']: { mode: v } }); this.pgEv(job, { kind: 'fulfil', t: 'Pickup or delivery set to ' + v.toLowerCase() });
this.shToast('Set to ' + v.toLowerCase() + ' for ' + job, () => { this.pgPut({ [n + '.fulfil']: old }); this.pgEv(job, { kind: 'fulfil', t: 'Pickup or delivery set back to ' + d2.mode.toLowerCase() }); }); } }));
out.pgFulOff = offline;

// The delivery line: tentative (dashed) or confirmed (solid); Confirm delivery (O, GC) and Move delivery (P-76, Owner).
const delShown = m.bought && !m.complete && dv.mode === 'Delivery' && !!dv.when;
Object.assign(out, { pgDelOn: delShown, pgDelCls: 'pg-ent' + (dv.conf ? ' is-confirmed' : ''), pgDelLine: 'Delivery ' + dv.when + (dv.place ? ' · ' + dv.place : ''),
pgDelTag: dv.conf ? (dv.conf.tag || '') : 'tentative', pgDelTagCls: dv.conf ? 'kit-pill is-sent' : 'kit-pill is-draft pg-pu', pgDelNote: dv.conf && dv.conf.how ? 'How: ' + dv.conf.how : dv.moved ? 'Moved: ' + dv.moved + '. A move clears the confirmation.' : '',
pgConfOn: delShown && !dv.conf && (owner || gc), pgMoveOn: delShown && (owner || (gc && own(job, who))) && job === 'P-1036', pgDelOffOn: delShown && offline && (owner || gc),
pgPickOn: m.bought && !m.complete && dv.mode === 'Pickup', pgPickLine: 'Pickup at ' + (sup || 'the store') + (dv.when ? ' · ' + dv.when.replace(', 7:00 am', '') : ' · day not set'),
pgConfGo: (e) => this.pgOpenSheet('PG-CONF', e, { note: '', file: null }),
pgMoveGo: (e) => this.kitOpen('P-76', e, {}, { kitResch: { job: 'P-1036', what: 'delivery' } }) });

// Materials readiness, as Production reads it.
const rd = job === 'P-1039' ? ['Not ready', 'draft pick list; orders are held' + (m.waste ? '' : '; waste not entered for this job')] : job === 'P-1032' ? ['Ready', 'everything delivered Fri Nov 6']
: m.complete && !m.subOpen ? ['Ready', 'every line delivered'] : ['Not ready', !m.got ? 'nothing delivered yet' : m.subOpen ? 'a substitution is not settled' : m.real.filter((l) => l.open > 0 || l.reo > 0).length + ' of ' + m.real.length + ' lines still open'];
if (job === 'P-1039' && !m.held) rd[1] = (m.ord ? 'ordered, nothing delivered' : 'draft pick list') + (m.waste ? '' : '; waste not entered for this job');
Object.assign(out, { pgRdWord: rd[0], pgRdCls: rd[0] === 'Ready' ? 'kit-pill is-sent' : 'kit-pill is-failed', pgRdWhy: rd[1], pgRdHref: 'Project-Production.dc.html#job=' + job + '&s=readiness', pgRdLink: may(who, 'production') !== 'none' });

// Warnings frozen with quote v2 (P-1036). No acknowledge control. No money wording outside the Owner's view.
out.pgWarnOn = job === 'P-1036' && pn.ready; out.pgWarnPrc = owner;

// Fulfillment tiles: units over the lines whose quantity is known; unknown lines are left out and said so.
const sumK = (k) => m.real.reduce((a, l) => a + (Number(l[k]) || 0), 0);
out.pgTilesOn = pn.ready && m.bought; out.pgTilesWait = pn.ready && !m.bought;
out.pgTiles = [['Ordered', sumK('qty') + sumK('ro')], ['Delivered', sumK('d')], ['Open', sumK('open')], ['Short', sumK('s')], ['Cancelled', sumK('c')], ['Returned', sumK('ret')]].map((t) => ({ label: t[0], v: m.real.length ? String(t[1]) : 'unknown' }));
const left = m.lines.filter((l) => l.unk).length, todo = m.lines.filter((l) => l.toOrder).length;
out.pgTilesNote = 'Units across all lines' + (left ? '; ' + left + (left === 1 ? ' line' : ' lines') + ' with an unknown quantity left out' : '') + (todo ? '; the ridge vent from change order v3 is not on the purchase yet' : '') + '.';

// Tabs (&tab=): Pick list, Order and deliveries, Returns, Costs (Owner and General contractor; absent for Sales).
const tabs = [['picklist', 'Pick list'], ['deliveries', 'Order and deliveries'], ['returns', 'Returns']].concat(price ? [['costs', 'Costs']] : []);
let tab = st.pgTab || (st.kitHash || {}).tab || 'picklist'; if (!tabs.some((t) => t[0] === tab)) tab = 'picklist';
this._pgTabs = tabs.map((t) => t[0]); this._pgTabNow = tab;
out.pgTabs = tabs.map((t) => ({ id: 'pg-tab-' + t[0], label: t[1], sel: t[0] === tab ? 'true' : 'false', ti: t[0] === tab ? '0' : '-1', pick: () => { if ((this.state || {}).pgTab !== t[0]) this.setState({ pgTab: t[0] }); } }));
out.pgTabId = 'pg-tab-' + tab; out.pgTabKey = (e) => this.pgTabKey(e);
['picklist', 'deliveries', 'returns', 'costs'].forEach((t) => { out['pgT_' + t] = pn.ready && tab === t; });

// Pick list table. Row press opens Line events. Prices: Owner; Sales with the grant on own jobs.
const lineOpen = (i) => (e) => this.pgOpenSheet('PG-LINE', e, {}, { pgLn: i });
out.pgPrice = price;
out.pgRows = m.lines.map((l) => ({ name: l.name, aria: 'Line events: ' + l.name, open: lineOpen(l.i), unit: l.unit, sku: 'SKU unset',
unk: l.unk, known: !l.unk, unkT: l.why || 'unknown', qtyT: qt(l.qty), adj: l.co || '', adjOn: !!l.co,
delT: l.unk ? 'unknown' : !m.bought || l.toOrder ? 'not ordered' : l.d + ' of ' + l.qty, state: this.pgLnWord(l, m, job),
up: l.price === null ? 'unknown' : usd(l.price), ext: l.ext === null ? 'unknown' : usd(l.ext),
ps: job === 'P-1032' ? 'Totals only' : l.price === null ? 'No price' : l.paid ? 'Price paid' : PRICEBOOK.captured, psCls: l.price === null ? 'kit-pill is-draft pg-pu' : 'kit-pill is-draft' }));
const known = Math.round(m.lines.reduce((a, l) => a + (l.ext || 0), 0) * 100) / 100, allP = m.lines.every((l) => l.ext !== null);
out.pgKnownT = job === 'P-1032' ? 'Line prices were not typed. The supplier totals are on the Costs tab.'
: allP ? usd(known) : known > 0 ? 'Known so far ' + usd(known) + ' (order total unknown)' : 'unknown: no line has both a quantity and a price';
out.pgPlMeta = job === 'P-1036' ? 'Quantities from the accepted version’s measured takeoff: 28.00 squares, waste 10% entered for this job by Carson.' : job === 'P-1032' ? 'Quantities from the accepted version’s measured takeoff: 36.00 squares, waste 10% entered for this job.'
: m.waste ? 'Quantities from the measured takeoff: 22.80 squares, waste ' + m.waste.pct + '% entered for this job. Lines other than shingle wait on their coverage per package.' : 'Quantities from the measured takeoff: 22.80 squares. Waste is not entered for this job.';
out.pgPriceMeta = price && job !== 'P-1032';
out.pgWasteRow = job === 'P-1039'; out.pgWasteBtn = job === 'P-1039' && owner && !m.bought;
out.pgWasteGo = (e) => this.kitOpen('P-72', e, {}, { kitFor: 'P-1039' });
out.pgWasteT = m.waste ? m.waste.pct + '% entered for this job' : '';

// Order and deliveries tab.
const kitOpenNow = job === 'P-1036' && this.kitDelivLines('P-1036').some((l) => l.open > 0);
out.pgRecOn = job === 'P-1036' && doer && kitOpenNow; out.pgRecOff = offline;
out.pgRecGo = (e) => this.kitOpen('P-73', e, {}, { kitDeliv: { job: 'P-1036', mode: 'record' } });
out.pgRecNote = job === 'P-1032' ? 'Everything ordered is delivered.' : !m.bought ? (m.held ? 'Nothing is ordered while the hold stands.' : 'Nothing is ordered yet.') : job === 'P-1039' ? 'Nothing delivered yet.' : !kitOpenNow ? 'Every line is delivered in full or marked.' : sales ? 'Carson and Jaran record deliveries.' : '';
out.pgRecNoteOn = !!out.pgRecNote && !out.pgRecOn;
const lastEv = m.evs.filter((e) => e.kind === 'delivered').slice(-1)[0];
out.pgLastMat = 'Last material delivery: ' + ((JOBS[job] || {}).lastMaterialDay || (lastEv ? String(lastEv.at).split(',')[0] : m.got ? 'day not recorded' : 'not recorded yet')) + '. Used for the lien deadline.';
out.pgDRows = m.lines.filter((l) => !l.unk).map((l) => ({ name: l.name, d: l.toOrder ? 'not ordered' : String(l.d), open: String(l.open), s: String(l.s), c: String(l.c), reo: String(l.reo), open2: lineOpen(l.i), aria: 'Line events: ' + l.name }));
out.pgDNone = !out.pgDRows.length; out.pgDHas = out.pgDRows.length > 0;
const rc = this.pgReceipts(f, job);
out.pgRc = rc.map((r) => ({ subject: r.subject, word: r.state === 'uploaded' ? 'Uploaded · stored as a job document' : 'On this phone', icon: r.state === 'uploaded' ? 'kitg-tick' : 'kitg-photo', cls: 'kit-tile' + (r.state === 'uploaded' ? ' is-uploaded' : ''),
up: r.state === 'phone' && doer, upOff: offline, upGo: () => { if (this.shOffline()) return; const f2 = this.pgFactsNow(), k = n + '.receipts', l2 = (Array.isArray(f2[k]) ? f2[k] : []).map((x) => (x.id === r.id ? Object.assign({}, x, { state: 'uploaded' }) : x)); this.pgPut({ [k]: l2 }); this.pgEv(job, { kind: 'receipt', t: 'Receipt photo uploaded, stored as a job document' }); this.shToast('Receipt photo stored as a job document', null, true); } }));
out.pgRcNone = !rc.length; out.pgRcDo = doer && m.bought;
out.pgRcCam = (e) => this.kitOpen('P-98', e, {}, { kitCam: { job, stage: 'Before work', section: 'Site', shot: 'Store receipt', of: null } });
out.pgRcFile = (e) => { const f0 = e && e.target && e.target.files ? e.target.files[0] : null; if (!f0 || this.shOffline()) return; const f2 = this.pgFactsNow(), k = n + '.receipts', l2 = Array.isArray(f2[k]) ? f2[k] : [];
this.pgPut({ [k]: l2.concat({ id: 'f' + Date.now(), subject: 'Store receipt · ' + f0.name, state: 'uploaded' }) }); this.pgEv(job, { kind: 'receipt', t: 'Receipt file stored: ' + f0.name }); this.shToast('Receipt stored as a job document', null, true); };

// Returns tab.
const rets = (job === 'P-1032' ? [{ t: 'Architectural shingle · 3 bundles · Thu Nov 12 · photo of the slip' }] : []).concat(m.evs.filter((e) => e.kind === 'return').map((e) => ({ t: e.line + ' · ' + e.units + ' · ' + e.at + ' · ' + e.by + ' · with a photo' + (e.note ? ' · ' + e.note : '') })));
out.pgRets = rets; out.pgRetNone = !rets.length; out.pgRetDo = doer && m.bought;
const retLines = m.lines.filter((l) => !l.unk && l.retable > 0);
out.pgRetOff = !retLines.length || offline; out.pgRetWhy = !retLines.length ? 'Nothing delivered yet, so nothing to return.' : offline ? 'Recording a return needs a connection.' : '';
out.pgRetGo = (e) => { const r2 = this.pgModel(job, this.pgFactsNow()).lines.filter((l) => !l.unk && l.retable > 0); if (!r2.length) return; this.pgOpenSheet('PG-ACT', e, { mode: 'return', units: '', photo: false, note: '', line: r2.length === 1 ? r2[0].i : -1, pick: true }); };

// Costs tab (P-74), for whoever sees prices here (Sales with the grant read it; the Owner and the General contractor record): cost by state side by side, never summed; estimated against actual per line; the margin line (Owner only).
out.pgMarginOn = owner; out.pgCostDo = owner || gc;
if (price) {
const cs = this.pgCosts(f, job), sumC = (k) => cs.filter((c) => c.kind === k).reduce((a, c) => a + c.amount, 0), invs = cs.filter((c) => c.kind === 'invoice'), rcpt = cs.filter((c) => c.kind === 'receipt').slice(-1)[0];
const inv = sumC('invoice'), cr = sumC('credit'), paid = sumC('payment');
out.pgStates = [
{ k: 'Estimated', v: allP ? usd(known) : 'unknown', sub: allP ? 'From the pick list prices' : known > 0 ? 'Known so far, not a total: ' + usd(known) : job === 'P-1032' ? 'Line prices were not typed' : 'No line has both a quantity and a price' },
{ k: 'Committed', v: rcpt ? usd(rcpt.total) : 'Not recorded', sub: rcpt ? 'Receipt: subtotal ' + usd(rcpt.sub) + ', tax ' + usd(rcpt.tax) + (rcpt.rebate !== null && rcpt.rebate !== undefined ? ', rebate expected ' + usd(rcpt.rebate) : '') : m.bought ? 'Receipt totals not typed' : 'Nothing ordered yet' },
{ k: 'Invoiced', v: invs.length ? usd(inv - cr) : 'Not recorded', sub: invs.length ? 'Invoice ' + usd(inv) + (cr ? ' · credit ' + usd(-cr) + ' · net ' + usd(inv - cr) : '') : 'No supplier invoice yet' },
{ k: 'Paid', v: cs.some((c) => c.kind === 'payment') ? usd(paid) : 'Not recorded', sub: cs.some((c) => c.kind === 'payment') ? 'Supplier payments recorded' : 'No supplier payment yet' }];
const pl = (permit(job) ? [{ fee: permit(job).fee, cardFee: permit(job).cardFee }] : []).concat(Array.isArray(f[n + '.permits']) ? f[n + '.permits'] : []), pr = pl[pl.length - 1] || {};
out.pgPermitFee = typeof pr.fee === 'number' ? usd(pr.fee) + (typeof pr.cardFee === 'number' ? ' · card service fee ' + usd(pr.cardFee) : '') : 'not entered';
const word = { receipt: 'Receipt totals', invoice: 'Supplier invoice', credit: 'Supplier credit', payment: 'Supplier payment' };
out.pgCostRows = cs.map((c) => ({ t: word[c.kind] + ' · ' + (c.kind === 'credit' ? usd(-c.amount) : usd(c.kind === 'receipt' ? c.total : c.amount)) + (c.ref ? ' · ref ' + c.ref : '') + (c.day ? ' · ' + c.day : '') + (c.note ? ' · ' + c.note : '') + (c.by ? ' · ' + c.by + ', ' + c.at : '') }));
out.pgCostNone = !cs.length;
out.pgCrOff = !invs.length || offline; out.pgCrWhy = !invs.length ? 'A credit names its invoice. No supplier invoice yet.' : '';
out.pgCostOff = offline;
out.pgRcptGo = (e) => this.pgOpenSheet('PG-RCPT', e, { sub: '', tax: '', total: '', rebate: '' });
out.pgInvGo = (e) => this.pgOpenSheet('PG-COST', e, { mode: 'invoice', amount: '', day: '', ref: '' });
out.pgCrGo = (e) => this.pgOpenSheet('PG-COST', e, { mode: 'credit', amount: '', day: '', ref: '', inv: invs.length === 1 ? invs[0].id : '', note: '' });
out.pgPayGo = (e) => this.pgOpenSheet('PG-COST', e, { mode: 'payment', amount: '', day: '', ref: '' });
out.pgEva = m.lines.map((l) => { const act = !l.unk && m.bought && !l.toOrder && l.d > 0 ? l.d - l.ret : null, df = act === null || l.qty === null ? null : act - l.qty;
return { name: l.name, est: qt(l.qty), act: act === null ? (l.unk ? 'unknown' : 'not delivered yet') : String(act), diff: df === null ? 'unknown' : df > 0 ? '+' + df : df < 0 ? '−' + Math.abs(df) : 'none',
estC: l.ext === null ? 'unknown' : usd(l.ext), actC: 'unknown', why: l.co || (l.ret ? l.ret + ' returned' + (job === 'P-1032' ? ' Thu Nov 12' : '') : '') + (l.s ? (l.ret ? ' · ' : '') + l.s + ' short' : '') + (l.flag ? ' · ' + l.flag : '') }; });
}

// Supplier card.
const so = sup ? this.kitSuppliers().find((x) => x.name === sup) || { name: sup, kind: 'Other' } : null;
Object.assign(out, { pgSupOn: job !== 'P-1032', pgSupHas: !!so, pgSupNone: !so, pgSupName: so ? so.name : '', pgSupKind: so ? so.kind : '', pgSupId: !!(so && so.setting === 'MAT-4'),
pgSupOther: so ? this.kitSuppliers().filter((x) => x.name !== so.name).map((x) => x.name + ' · ' + x.kind).join('; ') : '',
pgSupMore: so && (so.phone || so.note) ? [so.phone, so.note].filter(Boolean).join(' · ') : '', pgSupMoreOn: !!(so && (so.phone || so.note)),
pgSupChange: (owner || gc) && !!so && !m.complete, pgSupAdd: owner || gc, pgSupLink: may(who, 'pricebook') !== 'none',
pgSupChangeGo: (e) => this.pgOpenSheet('PG-SUP', e, { sup: sup || '' }), pgSupAddGo: (e) => this.kitOpen('P-75', e, {}, { kitSup: {} }) });

// Timeline: newest first, append-only.
const baseT = { 'P-1036': [['Supplier acknowledged', 'Fri Nov 13', 'Jaran'], ['Purchased · West store, ref 4471 · delivery', 'Thu Nov 12', 'Jaran'], ['Hold released by Owner override', 'Wed Nov 4, 9:02 am', OWNER], ['Waste 10% entered for this job', '', OWNER], ['Draft pick list created from the agreement', 'Fri Oct 30, 3:30 pm', '']],
'P-1039': [['Orders held: cancellation windows open until Tue Nov 17, 11:59 pm', 'Fri Nov 13, 2:10 pm', ''], ['Draft pick list created from the agreement', 'Fri Nov 13, 2:10 pm', '']],
'P-1032': [['Supplier credit recorded for the 3 returned bundles', 'Thu Nov 12', ''], ['Returned 3 bundles of Architectural shingle, with a photo of the slip', 'Thu Nov 12', ''], ['Everything delivered', 'Fri Nov 6', ''], ['Hold released by Owner override', 'Fri Oct 30, 8:40 am', OWNER], ['Draft pick list created from the agreement', 'Mon Oct 26, 11:00 am', '']] }[job] || [];
out.pgTl = m.evs.slice().reverse().map((e) => ({ t: e.t, meta: [e.at, e.by].filter(Boolean).join(' · ') })).concat(baseT.map((b) => ({ t: b[0], meta: [b[1], b[2]].filter(Boolean).join(' · ') })));

// Line events sheet (PG-LINE) and its actions.
const L = m.lines[st.pgLn] || null;
if (L) {
const hist = (job === 'P-1036' ? [['Ordered ' + L.qty + ' · Thu Nov 12 · Jaran'], ['Acknowledged by the supplier · Fri Nov 13']] : job === 'P-1032' ? [['Ordered ' + L.qty], ['Delivered ' + L.qty + ' · Fri Nov 6']].concat(L.ret0 ? [['3 returned · Thu Nov 12 · photo of the slip']] : []) : [['Drafted from the agreement · Fri Nov 13, 2:10 pm']].concat(m.ord ? [['Ordered ' + qt(L.qty) + ' · ' + m.ord.day + ' · ' + m.ord.by]] : []))
.map((h) => ({ t: h[0] })).concat(job === 'P-1036' && L.d > 0 ? [{ t: 'Delivered so far: ' + L.d + ' of ' + L.qty }] : []).concat(L.mine.map((e) => ({ t: e.t + ' · ' + e.at + ' · ' + e.by })));
const can = doer && m.bought && !L.unk && !L.toOrder && !m.complete, act = (mode, label, off, why, extra) => ({ label, off: off || offline, why: off ? why : '', go: (e) => { if (off) return; this.pgOpenSheet('PG-ACT', e, Object.assign({ mode, units: '', photo: false, note: '', what: '', offer: '', line: L.i, pick: false }, extra || {})); } });
const noOpen = L.open === 0, acts = [];
if (can) { acts.push(act('wrong', 'Delivered wrong…', noOpen, 'Nothing open on this line.')); acts.push(act('short', 'Mark short…', noOpen, 'Nothing open on this line.', { units: String(L.open) }));
acts.push(act('cancel', 'Cancelled by the store…', noOpen, 'Nothing open on this line.', { units: String(L.open) })); acts.push(act('sub', owner || gc ? 'Substitution…' : 'Propose a substitution…', noOpen, 'Nothing open on this line.'));
acts.push(act('reorder', 'Reorder…', L.reo === 0, 'Nothing short or cancelled to reorder. Delivered units are never reordered.', { units: String(L.reo) })); }
if (doer && m.bought && !L.unk && !L.toOrder) acts.push(act('return', 'Record a return…', L.retable === 0, 'Nothing delivered on this line to return.'));
const decs = owner || gc ? L.subs.filter((s) => s.state === 'proposed').map((s) => ({ t: s.units + ' × ' + s.offer + ' · proposed by ' + s.by,
ok: () => { if (this.shOffline()) return; this.pgEv(job, { kind: 'subDec', ref: s.id, state: 'accepted', line: L.name, t: L.name + ': substitution accepted, ' + s.units + ' × ' + s.offer }); this.shToast('Substitution accepted on ' + L.name, null, true); },
no: (e) => this.kitReasonOpen({ title: 'Refuse the substitution', label: 'Why it is refused', confirm: 'Refuse', offAct: 'Refusing a substitution', hint: 'The units stay open on the line until the store sends the right product or they are cancelled.' }, e,
(r, t) => { this.pgEv(job, { kind: 'subDec', ref: s.id, state: 'refused', line: L.name, t: L.name + ': substitution refused: ' + t }); this.shToast('Substitution refused on ' + L.name, null, true); }) })) : [];
Object.assign(out, { pgLnName: L.name, pgLnFacts: [['Ordered', qt(L.qty)], ['Delivered', String(L.d)], ['Open', qt(L.open)], ['Short', String(L.s)], ['Cancelled by the store', String(L.c)], ['Reordered', String(L.ro)], ['Delivered wrong', String(L.w)], ['Returned', String(L.ret)]].map((x) => ({ k: x[0], v: x[1] })),
pgLnHist: hist.slice().reverse(), pgLnActs: acts, pgLnActsOn: acts.length > 0, pgLnDecs: decs, pgLnDecOn: decs.length > 0, pgLnRead: !acts.length,
pgLnReadT: sales ? 'Sales read the line. Carson and Jaran record what happens to it.' : L.unk ? 'The quantity is unknown, so nothing can be recorded on this line yet.' : !m.bought ? (m.held ? 'Nothing is recorded while the hold stands.' : 'Nothing is recorded until the order is placed.') : L.toOrder ? 'This line is added to the order from change order v3.' : 'Nothing more to record on this line.', pgLnFlag: L.flag || L.co || '', pgLnFlagOn: !!(L.flag || L.co) });
}

// Small line sheet (PG-ACT): units with a stepper, what happened, a photo where required, a note.
const A = F.mode ? F : null, AL = A ? m.lines[A.line] || null : null;
if (A) {
const T = { wrong: 'Delivered wrong', short: 'Mark short', cancel: 'Cancelled by the store', sub: owner || gc ? 'Substitution' : 'Propose a substitution', reorder: 'Reorder', return: 'Record a return' }[A.mode];
const cap = AL ? (A.mode === 'reorder' ? AL.reo : A.mode === 'return' ? AL.retable : AL.open) : null, u = Number(A.units) || 0;
Object.assign(out, { pgActTitle: T + (AL ? ' · ' + AL.name : ''), pgActPick: !!A.pick, pgActLines: m.lines.filter((l) => !l.unk && l.retable > 0).map((l) => ({ label: l.name + ' · ' + l.retable + ' can be returned', pressed: A.line === l.i ? 'true' : 'false', pick: () => set({ line: l.i, units: '' }) })),
pgActHint: !AL ? 'Choose the line first.' : A.mode === 'reorder' ? 'You can reorder up to ' + cap + '.' : A.mode === 'return' ? cap + ' delivered on this line can be returned.' : cap + ' open on this line.',
pgActWhat: A.mode === 'wrong', pgWhats: opts(['Color', 'Product', 'Damaged', 'Other'], 'what'), pgActOffer: A.mode === 'sub', pgActPhoto: A.mode === 'wrong' || A.mode === 'return',
pgPhotoLabel: A.photo ? 'Retake the photo' : 'Photograph it', pgPhotoOn: !!A.photo, pgPhotoGo: () => set({ photo: true }),
pgUnitsDown: () => set({ units: String(Math.max(0, u - 1)) }), pgUnitsUp: () => set({ units: String(u + 1) }),
pgActLabel: busy ? 'Saving…' : { wrong: 'Record', short: 'Mark short', cancel: 'Record', sub: owner || gc ? 'Record' : 'Send to Carson', reorder: 'Reorder', return: 'Record the return' }[A.mode],
pgActSub: A.mode === 'sub' && (owner || gc) ? 'Recorded as proposed; you accept or refuse it in Line events.' : A.mode === 'sub' ? 'Carson accepts or refuses it.' : '', pgActSubOn: A.mode === 'sub' });
}
out.pgActSave = () => this.pgActSave();

// Place order (P-71), Confirm delivery, Change supplier, receipt totals and the supplier-cost sheets (P-74).
out.pgSups = this.kitSuppliers().map((s) => ({ label: s.name + ' · ' + s.kind, pressed: F.sup === s.name ? 'true' : 'false', pick: () => set({ sup: s.name }) }));
out.pgModes = opts(['Pickup', 'Delivery'], 'mode');
// P-71 lines: quantity and the price paid per unit, filled from the pricebook and open to typing; an empty field stays unknown.
const pp71 = F.pp || {}, rows71 = job === 'P-1039' && st.shPop === 'PG-71' ? m.lines.map((l) => { const v = String(pp71[l.i] === undefined ? '' : pp71[l.i]).trim(), a = v ? this.pgAmt(v) : null, p = a && !a.err ? a.n : null, ek = 'pp' + l.i;
return { q: l.qty, p, name: l.name, qtyT: l.unk ? 'quantity unknown' : l.qty + ' × ' + l.unit, ps: l.price === null ? 'No price' : 'Pricebook · ' + PRICEBOOK.captured.replace(/^C/, 'c'), psCls: l.price === null ? 'kit-pill is-draft pg-pu' : 'kit-pill is-draft',
id: 'pg-f-' + ek, aria: 'Price paid per unit: ' + l.name, v, bad: E[ek] ? 'true' : 'false', err: E[ek] || '', errOn: !!E[ek],
in: (e) => { const x = e && e.target ? e.target.value : e, c = S().pgF || {}; this.setState({ pgF: Object.assign({}, c, { pp: Object.assign({}, c.pp, { [l.i]: x }) }), pgE: Object.assign({}, S().pgE, { [ek]: '' }), pgMsg: '', shDirty: true }); } }; }) : [];
const k71 = rows71.reduce((a, x) => a + (x.q !== null && x.p !== null ? x.q * x.p : 0), 0), all71 = rows71.length > 0 && rows71.every((x) => x.q !== null && x.p !== null);
out.pg71Lines = rows71; out.pg71Total = all71 ? usd(k71) : k71 > 0 ? 'Known so far ' + usd(Math.round(k71 * 100) / 100) + ' (order total unknown)' : 'unknown: no line has both a quantity and a price';
out.pgConfWhat = 'Delivery ' + dv.when + (dv.place ? ' · ' + dv.place : '');
out.pgFileHint = !!F.ask; out.pgFileAsk = () => { if (!(S().pgF || {}).ask) this.setState({ pgF: Object.assign({}, S().pgF, { ask: true }) }); };
out.pgRcHint = !!st.pgRcAsk; out.pgRcAsk = () => { if (!S().pgRcAsk) this.setState({ pgRcAsk: true }); };
out.pgFileName = F.file ? F.file.name + ' · ' + F.file.size : 'No file chosen';
out.pgFileIn = (e) => { const f0 = e && e.target && e.target.files ? e.target.files[0] : null; if (!f0) return; const ok = /^(application\/pdf|image\/jpeg|image\/png)$/.test(f0.type) || /\.(pdf|jpe?g|png)$/i.test(f0.name), mb = f0.size / 1048576, err = !ok ? 'This file is not a PDF or photo.' : mb > 50 ? 'Larger than 50 MB.' : '';
this.setState({ pgF: Object.assign({}, S().pgF, { file: err ? null : { name: f0.name, size: mb >= 1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(f0.size / 1024)) + ' KB' } }), pgE: Object.assign({}, S().pgE, { file: err }), shDirty: true }); };
const cs2 = owner || gc ? this.pgCosts(f, job) : [];
out.pgInvs = cs2.filter((c) => c.kind === 'invoice').map((c) => { const left2 = c.amount - cs2.filter((x) => x.kind === 'credit' && x.inv === c.id).reduce((a, x) => a + x.amount, 0);
return { label: 'Invoice ' + usd(c.amount) + (c.ref ? ' · ref ' + c.ref : '') + ' · ' + usd(left2) + ' left to credit', pressed: F.inv === c.id ? 'true' : 'false', pick: () => set({ inv: c.id }) }; });
out.pgCostTitle = { invoice: 'Add supplier invoice', credit: 'Add supplier credit', payment: 'Record supplier payment' }[F.mode] || 'Supplier cost';
out.pgCostCredit = F.mode === 'credit';
out.pgCostLabel = busy ? 'Saving…' : 'Save';

Object.assign(out, { pgF: Object.assign({ units: '', note: '', offer: '', date: '', ref: '', sub: '', tax: '', total: '', rebate: '', amount: '', day: '' }, F), pgErr: E,
pgBadA: ['units', 'what', 'offer', 'photo', 'note', 'line', 'sup', 'mode', 'date', 'ref', 'sub', 'tax', 'total', 'rebate', 'amount', 'day', 'inv', 'file'].reduce((o, k) => Object.assign(o, { [k]: E[k] ? 'true' : 'false' }), {}),
pgMsg: st.pgMsg || '', pgIn: ['units', 'note', 'offer', 'date', 'ref', 'sub', 'tax', 'total', 'rebate', 'amount', 'day'].reduce((o, k) => Object.assign(o, { [k]: inF(k) }), {}),
pgStaleReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgF: Object.assign({}, this._pgF0 || {}), pgE: {}, pgMsg: '', shDirty: false }),
pgSaveOff: offline || busy, pgBusyLabel: busy ? 'Saving…' : 'Save', pgPlaceLabel: busy ? 'Recording…' : 'Record the purchase', pgConfLabel: busy ? 'Confirming…' : 'Confirm',
pg71Save: () => this.pg71Save(), pgConfSave: () => this.pgConfSave(), pgSupSave: () => this.pgSupSave(), pgRcptSave: () => this.pgRcptSave(), pgCostSave: () => this.pgCostSave() });
const offAct = { 'PG-71': 'Recording the purchase', 'PG-CONF': 'Confirming the delivery', 'PG-SUP': 'Changing the supplier', 'PG-RCPT': 'Saving the receipt totals', 'PG-COST': 'Saving a supplier cost',
'PG-ACT': { wrong: 'Recording a wrong delivery', short: 'Marking units short', cancel: 'Recording a cancellation', sub: 'Recording a substitution', reorder: 'Reordering', return: 'Recording a return' }[F.mode] }[st.shPop];
out.pgOffLine = offline && offAct ? offAct + ' needs a connection. Nothing was saved.' : '';
out.pgDlOff = offline; out.pgDlHref = 'Document.dc.html#doc=picklist-1036&from=Project-Materials.dc.html'; out.pgCsvGo = () => this.pgCsv();
return out;
}
pgActSave() {
const st = this.state || {}, F = st.pgF || {}, job = this.pgJob(), who = st.shWho, owner = this.pgDoer(who);
if (this.shOffline() || !this.pgDoer(who)) return;
const m = this.pgModel(job, this.pgFactsNow()), L = m.lines[F.line], v = String(F.units || '').trim(), u = Number(v);
if (!L) { this.pgBad({ line: 'Choose the line.' }); return; }
const cap = F.mode === 'reorder' ? L.reo : F.mode === 'return' ? L.retable : L.open;
const errs = { units: !/^\d+$/.test(v) || u < 1 ? 'Enter a whole number of units, 1 or more.' : u > cap ? (F.mode === 'reorder' ? 'You can reorder up to ' + cap + '.' : F.mode === 'return' ? 'More than was delivered. ' + cap + ' can be returned.' : 'That is more than is open on this line.') : '' };
if (F.mode === 'wrong') errs.what = F.what ? '' : 'Say what was wrong.';
if (F.mode === 'sub') errs.offer = String(F.offer || '').trim() ? '' : 'Say what the store offered instead.';
if (F.mode === 'wrong' || F.mode === 'return') errs.photo = F.photo ? '' : F.mode === 'return' ? 'A return needs a photo of the slip or the items.' : 'Add a photo of what came.';
if (this.pgBad(errs)) return;
const note = String(F.note || '').trim(), offer = String(F.offer || '').trim();
const t = { wrong: L.name + ': ' + u + ' delivered wrong (' + String(F.what).toLowerCase() + '), with a photo', short: L.name + ': ' + u + ' marked short', cancel: L.name + ': ' + u + ' cancelled by the store',
sub: L.name + ': substitution proposed, ' + u + ' × ' + offer, reorder: L.name + ': ' + u + ' reordered', return: L.name + ': ' + u + ' returned, with a photo' }[F.mode] + (note ? ' · ' + note : '');
this.pgSave(() => {
this.pgEv(job, { kind: F.mode, line: L.name, units: u, what: F.what || '', offer, note, photo: !!F.photo, t });
if (F.mode === 'short' && job === 'P-1036' && L.i === 0) this.pgPut({ '1036.short4': L.s + u });
const msg = { wrong: u + ' delivered wrong on ' + L.name + '. The line stays open.', short: u + ' marked short on ' + L.name + '. You can reorder up to ' + (L.reo + u) + '.', cancel: u + ' cancelled by the store on ' + L.name + '. You can reorder up to ' + (L.reo + u) + '.',
sub: owner ? 'Substitution recorded on ' + L.name + '. Accept or refuse it in Line events.' : 'Substitution sent to Carson for ' + L.name + '.', reorder: u + ' reordered on ' + L.name + '.', return: u + ' returned on ' + L.name + '.' }[F.mode];
this.kitDone(msg, null, true);
});
}
pg71Save() {
const st = this.state || {}, F = st.pgF || {}, job = this.pgJob(), d = this.kitDay(F.date), me = person(st.shWho);
if (this.shOffline() || !this.pgDoer(st.shWho) || job !== 'P-1039') return;
const m = this.pgModel(job, this.pgFactsNow()); if (m.held || !m.waste) return;
const pp = F.pp || {}, prices = m.lines.map((l) => { const v = String(pp[l.i] === undefined ? '' : pp[l.i]).trim(); return v ? this.pgAmt(v) : { n: null }; });
const errs = { sup: F.sup ? '' : 'Choose the supplier.', mode: F.mode ? '' : 'Choose pickup or delivery.', date: !d ? 'Enter the day, like Wed Nov 18.' : d < this.kitToday() ? 'Pick today or a later day.' : '', ref: String(F.ref || '').trim() ? '' : 'Enter the store’s order reference.' };
prices.forEach((a, i) => { errs['pp' + i] = a.err || ''; });
if (this.pgBad(errs)) return;
this.pgSave(() => { const rec = { supplier: F.sup, mode: F.mode, date: this.kitDayText(d) + (F.mode === 'Delivery' ? ', 7:00 am' : ''), ref: String(F.ref).trim(), by: me.name.split(' ')[0], day: NOW.short, prices: prices.map((a) => a.n) };
this.pgPut({ '1039.order': rec }); this.pgEv(job, { kind: 'purchase', t: 'Purchased · ' + rec.supplier + ', ref ' + rec.ref + ' · ' + rec.mode.toLowerCase() + ' ' + rec.date });
this.kitDone('Purchase recorded for ' + job + ': ' + rec.supplier + ', ref ' + rec.ref, null, true); });
}
pgConfSave() {
const st = this.state || {}, F = st.pgF || {}, job = this.pgJob(), n = this.pgN(job), me = person(st.shWho), first = me.name.split(' ')[0], how = String(F.note || '').trim();
if (this.shOffline() || !this.pgDoer(st.shWho)) return;
if (this.pgBad({ note: how ? '' : 'Say who confirmed it and how.' })) return;
const dv = this.pgDelivery(this.pgFactsNow(), job);
this.pgSave(() => { const tag = job === 'P-1036' ? STORY_TIMES['1036.deliveryConfirmed'].replace(/· Carson$/, '· ' + first) : 'Confirmed ' + this.pgStamp() + ' · ' + first;
this.pgPut({ [n + '.deliveryConfirmed']: { by: first, how, for: dv.when, tag, file: F.file ? F.file.name : '' } }); this.pgEv(job, { kind: 'confirm', t: 'Delivery ' + dv.when + ' confirmed: ' + how });
this.kitDone('Delivery ' + dv.when + ' confirmed', null, true); });
}
pgSupSave() {
const st = this.state || {}, F = st.pgF || {}, job = this.pgJob(), n = this.pgN(job);
if (this.shOffline() || !this.pgDoer(st.shWho)) return;
const cur = this.pgSupName(this.pgFactsNow(), job);
if (this.pgBad({ sup: !F.sup ? 'Choose a supplier.' : F.sup === cur ? 'This is the supplier already on the order.' : '' })) return;
this.pgSave(() => { this.pgPut({ [n + '.supplier']: F.sup }); this.pgEv(job, { kind: 'supplier', t: 'Supplier changed to ' + F.sup }); this.kitDone('Supplier for ' + job + ': ' + F.sup, null, true); });
}
pgRcptSave() {
const st = this.state || {}, F = st.pgF || {}, job = this.pgJob(), n = this.pgN(job), me = person(st.shWho);
if (this.shOffline() || !this.pgDoer(st.shWho)) return;
const a = this.pgAmt(F.sub), b = this.pgAmt(F.tax, true), c = this.pgAmt(F.total), r = String(F.rebate || '').trim() ? this.pgAmt(F.rebate, true) : { n: null };
const errs = { sub: a.err || '', tax: b.err || '', total: c.err || '', rebate: r.err || '' };
if (!errs.sub && !errs.tax && !errs.total && Math.abs(a.n + b.n - c.n) > 0.004) errs.total = 'The total is not the subtotal plus tax.';
if (this.pgBad(errs)) return;
this.pgSave(() => { const f = this.pgFactsNow(), l = Array.isArray(f[n + '.costs']) ? f[n + '.costs'] : [];
this.pgPut({ [n + '.costs']: l.concat({ id: 'c' + Date.now(), kind: 'receipt', sub: a.n, tax: b.n, total: c.n, rebate: r.n, by: me.name, at: this.pgStamp() }) }); this.pgEv(job, { kind: 'cost', t: 'Receipt totals typed' });
this.kitDone('Receipt totals saved: ' + usd(c.n), null, true); });
}
pgCostSave() {
const st = this.state || {}, F = st.pgF || {}, job = this.pgJob(), n = this.pgN(job), me = person(st.shWho);
if (this.shOffline() || !this.pgDoer(st.shWho)) return;
const f = this.pgFactsNow(), cs = this.pgCosts(f, job), a = this.pgAmt(F.amount), d = String(F.day || '').trim(), dd = d ? this.kitDay(d) : null, errs = { amount: a.err || '', day: d && !dd ? 'Enter the day, like Thu Nov 12.' : '' };
if (F.mode === 'credit') { const inv = cs.find((c) => c.kind === 'invoice' && c.id === F.inv);
if (!inv) errs.inv = 'Choose the invoice this credit is for.';
else if (!errs.amount) { const left = inv.amount - cs.filter((c) => c.kind === 'credit' && c.inv === inv.id).reduce((x, c) => x + c.amount, 0); if (a.n > left + 0.004) errs.amount = 'A credit cannot be more than its invoice.'; } }
if (this.pgBad(errs)) return;
this.pgSave(() => { const l = Array.isArray(f[n + '.costs']) ? f[n + '.costs'] : [], rec = { id: 'c' + Date.now(), kind: F.mode, amount: a.n, ref: String(F.ref || '').trim(), day: dd ? this.kitDayText(dd) : '', inv: F.inv || '', note: String(F.note || '').trim(), by: me.name, at: this.pgStamp() };
this.pgPut({ [n + '.costs']: l.concat(rec) }); const w = { invoice: 'Supplier invoice', credit: 'Supplier credit', payment: 'Supplier payment' }[F.mode];
this.pgEv(job, { kind: 'cost', t: w + ' recorded' }); this.kitDone(w + ' recorded: ' + usd(F.mode === 'credit' ? -a.n : a.n) + '. Supplier costs never change the customer’s contract, invoices or payments.', null, true); });
}
// PAGE:LOGIC end
}
Component.page = PAGE;

return Component;
}
