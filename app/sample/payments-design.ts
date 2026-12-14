// The sample build's Project payments board (logic rewrite, 2026-12-14). The design's own logic for the pinned Project-Payments.dc.html, relocated here from
// app/ui/legacy/Project-Payments.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no
// legacy file for this board any more). It is hand-owned from here: the live page (app/pages/project/payments/) shares nothing with it and never imported it, and the
// sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  story, JOBS, ledgerRows, STORY_TIMES, contractNow, storeGet, moneyNow, DOCS,
  usd, person, moneyDocs, PEOPLE, COMMISSION, leadFrom, commissionLines, payGate,
  role, word, own, COMPANY, NOW,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Project-Payments.dc.html', title: 'Project payments', nav: 'pipeline', frame: 'project', tab: 'payments', defaultJob: 'P-1032', area: null };
// PAGE end
export function samplePayments(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's and the company's names are the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Project payments (B12a, B12b): the Owner's money record for one job: schedule, ledger, money states, invoices, receipts and credit memos,
// hand-overs and reminders, pay links, waiting entries, work days and the lien line, the refund card and the commission card.
// Sales see the schedule on their own jobs and Allen on every job (CY1, CY2); the ledger stays with the Owner (and an Admin).
// The page is drawn in the viewer's language (D97, D100): its words are DATA WORDS rows and a page walk turns them.
pageState() {
const baseW = this.shWords.bind(this); this.shWords = () => { baseW(); this.pgWalk(); };
return { pgRows: {}, pgSched: {}, pgFilter: '', pgF: {}, pgE: {}, pgMsg: '', pgFor: '', pgMode: '', pgFocus: '',
pgInv: {}, pgInvAmt: {}, pgCredits: {}, pgHand: {}, pgRem: {}, pgLinks: {}, pgCode: null, pgDocFor: '', pgRemFor: '', pgLinkFor: '',
pgClaimF: {}, pgClaimM: {}, pgFilesM: {}, pgPaperAsk: false, pgWdM: {}, pgComM: {} };
}
pgNowT() { return new Date(2026, 10, 14).getTime(); }
pgAt() { return 'Nov 14, 10:12 am'; }
// A typed day: "Sat Nov 14", "Nov 2", "Nov 2, 2026", "11/2" or "2026-11-02". Returns { t, label } or null.
pgDay(text) {
const M = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], s = String(text || '').trim().toLowerCase();
let m = -1, d = 0, y = 2026, r;
if ((r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +r[1]; m = +r[2] - 1; d = +r[3]; }
else if ((r = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) { m = +r[1] - 1; d = +r[2]; if (r[3]) y = r[3].length === 2 ? 2000 + +r[3] : +r[3]; }
else if ((r = s.match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/))) { m = M.indexOf(r[1]); d = +r[2]; if (r[3]) y = +r[3]; }
if (m < 0 || m > 11) return null;
const dt = new Date(y, m, d); if (dt.getMonth() !== m || dt.getDate() !== d) return null;
return { t: dt.getTime(), label: dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '') + (y !== 2026 ? ', ' + y : '') };
}
pgPlus(text, n) { const d = this.pgDay(text); if (!d) return ''; const x = new Date(d.t); x.setDate(x.getDate() + n); return this.kitDayText(x); }
// Dollars typed as "2,160.00", "$2160" or "2160.5"; null when it is not an amount.
pgMoney(text) { const s = String(text || '').replace(/[$,\s]/g, ''); return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) / 100 : null; }
pgCap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }
pgN(id) { return String(id).replace('P-', ''); }
// Fingerprint of a stored document: the same short hash the document viewer prints.
pgFp(s) { let a = 2166136261, b = 5381, o = ''; for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 16777619) >>> 0; b = (Math.imul(b, 33) + s.charCodeAt(i)) >>> 0; }
for (let i = 0; i < 12; i++) { a = Math.imul(a ^ (a >>> 13) ^ b, 2246822519) >>> 0; o += (a >>> 28).toString(16); } return o.slice(0, 4) + '…' + o.slice(-4); }
pgDocHref(id) { return 'Document.dc.html#doc=' + id + '&from=Project-Payments.dc.html'; }
// Pay links sent on a job: story <n>.payLinks = { <installment>: { how, by, at, amount } }, with a state mirror.
pgLinksOf(id) { const m = ((this.state || {}).pgLinks || {})[id], s = story()[this.pgN(id) + '.payLinks']; return Object.assign({}, s && typeof s === 'object' ? s : {}, m || {}); }
// The registry ledger for a job, then what the story store says happened on another artboard, then this session's rows,
// then the pay-page payments the customer page wrote: story <n>.payPage { <installment>: { how, amount, at, state } } (Customer-Link).
// The payPage tweak stands for the bank's answer: "cleared by …" clears a pending one. With no story payment it still draws one on the latest pay link.
pgLedger(id) {
const st = this.state || {}, j = JOBS[id] || {}, f = st.shStory || {}, AT = { 'P-1032-1': 'Mon Nov 2', 'P-1032-2': 'Nov 12, 3:40 pm' };
const rows = (j.ledger || []).map((r, i) => ({ id: id + '-' + (i + 1), on: r.on, kind: r.state, amount: r.amount, inst: this.pgCap(r.inst), payer: this.pgCap(r.payer), tender: r.tender, ref: r.ref, at: AT[id + '-' + (i + 1)] || r.on, reg: true }));
(j.schedule || []).forEach((s, i) => {
if (s.state === 'settled') { const on = String(s.at || '').split(',')[0]; rows.push({ id: id + '-s' + i, on, kind: 'Settled', amount: s.amount, inst: s.name, payer: j.funding === 'cash' ? 'Homeowner' : '', tender: s.tender, ref: s.ref, at: String(s.at || '').replace(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) /, ''), reg: true }); }
else if (!s.state && j.balance === 'Paid' && !(j.ledger || []).length) rows.push({ id: id + '-s' + i, on: 'date not entered', kind: 'Settled', amount: s.amount, inst: s.name, payer: '', tender: '', at: 'date not entered', reg: true });
});
const mine = (st.pgRows || {})[id] || ledgerRows(id), all = rows.concat(mine), has = (of, kind) => all.some((r) => r.of === of && r.kind === kind), setl = (inst) => all.some((r) => r.kind === 'Settled' && r.inst === inst);
// The older facts draw their rows only when the walk's ledger holds no Settled row for that installment (C2).
if (id === 'P-1032' && f['1032.progressSettled'] && !has('P-1032-2', 'Settled') && !setl('Progress')) {
if (!has('P-1032-2', 'Released')) rows.push({ id: 'P-1032-r', of: 'P-1032-2', on: 'Sat Nov 14', kind: 'Released', amount: 6480.00, inst: 'Progress', payer: 'Insurance company', at: 'Nov 14, 10:12 am' });
rows.push({ id: 'P-1032-p', of: 'P-1032-2', on: 'Sat Nov 14', kind: 'Settled', amount: 6480.00, inst: 'Progress', payer: 'Insurance company', tender: 'check', ref: '4502', at: 'Nov 14, 10:12 am' });
}
if (id === 'P-1032' && f['1032.finalSettled'] && !setl('Final')) rows.push({ id: 'P-1032-f', on: 'Sat Nov 14', kind: 'Settled', amount: 6480.00, inst: 'Final', payer: 'Insurance company', tender: 'check', at: 'Nov 14, 10:12 am' });
const pp = (this.props || {}).payPage, links = this.pgLinksOf(id), li = Object.keys(links).filter((k) => links[k] && links[k].amount).slice(-1)[0];
const sp = Object.assign({}, story(), f)[id.slice(2) + '.payPage'], ps = sp && typeof sp === 'object' ? sp : {}, cleared = /^cleared/.test(pp || '');
const extra = Object.keys(ps).filter((k) => ps[k] && typeof ps[k].amount === 'number').map((k, i) => { const r = ps[k], how = r.how === 'card' ? 'card' : 'bank';
return { id: id + '-pp' + (i ? i + 1 : ''), on: 'Sat Nov 14', kind: r.state === 'Pending' && !cleared ? 'Pending' : how === 'card' ? 'Paid by card' : 'Paid by bank', amount: r.amount, inst: k, payer: 'Homeowner', tender: 'pay page, by ' + how, pp: true, how, at: r.at || STORY_TIMES.payPage, by: 'the pay page' }; });
if (!extra.length && pp && pp !== 'none' && li) { const how = /card/.test(pp) ? 'card' : 'bank';
extra.push({ id: id + '-pp', on: 'Sat Nov 14', kind: pp === 'pending' ? 'Pending' : how === 'card' ? 'Paid by card' : 'Paid by bank', amount: links[li].amount, inst: li, payer: 'Homeowner', tender: 'pay page, by ' + how, pp: true, how, at: STORY_TIMES.payPage, by: 'the pay page' }); }
return rows.concat(mine, extra).map((r) => Object.assign({ t: (this.pgDay(r.on) || {}).t || 0 }, r));
}
// Claim facts and job files come from the registry (JOBS[<job>].claim, .files).
pgSeedClaim() { const claim = {}, files = {}; Object.keys(JOBS).forEach((k) => { if (JOBS[k].claim) claim[k] = JOBS[k].claim; if (JOBS[k].files) files[k] = JOBS[k].files; }); return { claim, files }; }
// Claim details (D41, D73), the same story keys as Overview: claim.<n> and the job file files.<n> (kind Insurance).
pgClaimOf(job) { const m = ((this.state || {}).pgClaimM || {})[job], s = story()['claim.' + this.pgN(job)]; return m || (s && typeof s === 'object' ? s : this.pgSeedClaim().claim[job] || {}); }
pgFilesOf(job) { const n = this.pgN(job), m = ((this.state || {}).pgFilesM || {})[job], s = story()['files.' + n]; const base = Array.isArray(m) ? m : Array.isArray(s) ? s : [];
return (this.pgSeedClaim().files[job] || []).filter((x) => !base.some((y) => y && y.name === x.name)).concat(base); }
// Everything the page shows for one job: execution, schedule, invoices, credits, ledger chains and the fourteen money states.
pgModel(id) {
const st = this.state || {}, j = this.kitJobOf(id) || {}, f = Object.assign({}, story(), st.shStory || {}), n = this.pgN(id);
const exText = (j.agreement && j.agreement.executed) || (f[n + '.executed'] ? 'Sat Nov 14' : null), ex = exText ? this.pgDay(exText) : null;
const after = ['materials', 'install', 'closeout', 'paid', 'follow-up'].indexOf(j.step) >= 0;
const UP = { Deposit: 'Signed agreement', Progress: 'Material delivery', Final: 'Completion' };
const sv = f[n + '.scheduleSaved'], mineS = (st.pgSched || {})[id] || (sv && typeof sv === 'object' && Array.isArray(sv.rows) ? sv : null);
let reg = (j.schedule || []).length ? j.schedule.map((s) => ({ name: s.name, amount: s.amount === undefined ? null : s.amount, upon: this.pgCap(s.due) || UP[s.name] || '', on: '' })) : null;
let regV = 1, regAt = j.scheduleEntered ? 'entered ' + j.scheduleEntered : '', was = null, coLast = null;
// The contract in force and its Final installment come from the shared reader (contractNow, Item 20); each applied change order writes a new
// schedule. was: the Final of the schedule it replaced (the registry Final plus every other applied change; unknown when one is unknown).
const cn = contractNow(j), ap = cn.cos.filter((c) => c.state === 'applied'), contract = cn.amount;
if (ap.length && reg) { const w = [(reg.find((s) => s.name === 'Final') || {}).amount].concat(ap.filter((c) => c.v !== cn.v).map((c) => c.change));
was = w.every((x) => typeof x === 'number') ? Math.round(w.reduce((a, x) => a + x, 0) * 100) / 100 : null;
reg = reg.map((s) => (s.name === 'Final' ? Object.assign({}, s, { amount: cn.final }) : s)); regV = 1 + ap.length; regAt = 'written with change order v' + cn.v; coLast = { v: cn.v, newFinal: cn.final, newContract: contract }; }
const sched = mineS ? mineS.rows : reg;
const md = this.pgMdList(id), wd = (x) => String(x || '').replace(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) /, ''), mInv = {};
md.filter((d) => d.kind === 'Invoice').forEach((d) => { mInv[d.inst] = wd(d.on); });
const inv = Object.assign({}, { 'P-1032': { Deposit: 'Oct 30', Progress: 'Nov 9' } }[id] || {}, f[n + '.depositInvoiced'] ? { Deposit: 'Nov 14' } : {}, mInv, (st.pgInv || {})[id] || {});
const credits = (st.pgCredits || {})[id] || md.filter((d) => d.kind === 'Credit memo').map((d) => ({ id: d.id, inst: d.inst, amount: d.amount, why: d.why || '', on: d.on || '', at: d.at || '' }));
const rows = this.pgLedger(id), chains = {}, r2 = (x) => Math.round(x * 100) / 100, sum = (a) => r2(a.reduce((x, y) => x + (y || 0), 0));
const ST = { Settled: 'settled', 'Paid by bank': 'settled', 'Paid by card': 'settled', Pending: 'pending', 'Held by mortgage company': 'held' };
rows.forEach((r) => {
if (!r.of) { chains[r.id] = { id: r.id, root: r, amount: r.amount, inst: r.inst, status: ST[r.kind], settled: ST[r.kind] === 'settled', settledOn: ST[r.kind] === 'settled' ? r.on : '', refunded: 0, reversed: 0, last: r.id }; return; }
const c = chains[r.of]; if (!c) return;
if (r.kind === 'Settled') { c.status = 'settled'; c.settled = true; c.settledOn = r.on; } else if (r.kind === 'Failed') c.status = 'failed'; else if (r.kind === 'Released') c.status = 'released';
else if (r.kind === 'Refund') c.refunded = r2(c.refunded + r.amount); else if (r.kind === 'Reversal') { c.reversed = r2(c.reversed + r.amount); c.status = 'reversed'; }
if (r.kind !== 'Refund') c.last = r.id;
});
const C = Object.keys(chains).map((k) => chains[k]);
C.forEach((c) => { c.got = c.settled ? r2(c.amount - c.refunded - c.reversed) : 0; c.left = c.status === 'settled' ? c.got : 0; });
// Money and installments come from the shared reader moneyNow (same math). The page's own sums stand only while a mirror holds what storage
// could not keep (storage blocked) or the payPage tweak stands for the bank's answer.
const pp = (this.props || {}).payPage, kit = (!pp || pp === 'none') && (storeGet('rooftec.story.v1') !== null || !['pgRows', 'pgCredits', 'pgInv', 'pgSched', 'pgMd'].some((k) => Object.keys(st[k] || {}).length)) ? moneyNow(j.id ? j : id) : null;
const cred = (name) => sum(credits.filter((c) => c.inst === name).map((c) => c.amount));
const I = (sched || []).map((s) => { const k = kit && kit.inst.find((x) => x.name === s.name), cs = C.filter((c) => c.inst === s.name), got = k ? k.got : sum(cs.map((c) => c.got)), cr = k ? k.credit : cred(s.name);
// Paid: a payment came in and, with its credit memos, covers the installment (an invoice that asks $0.00 reads Paid and offers no pay link).
return { name: s.name, amount: s.amount, upon: s.upon, on: s.on, inv: inv[s.name] || '', got, credit: cr, asks: k ? k.asks : s.amount === null ? null : Math.max(0, r2(s.amount - got - cr)),
paid: s.amount !== null && s.amount > 0 && got > 0 && got + cr >= s.amount - 0.004, over: s.amount !== null && got > s.amount + 0.004,
held: k ? k.held : cs.some((c) => c.status === 'held'), rel: k ? k.released : cs.some((c) => c.status === 'released'), pend: k ? k.pending : cs.some((c) => c.status === 'pending') }; });
const ok = !!sched && sched.every((s) => s.amount !== null), credited = sum(credits.map((c) => c.amount));
const collected = sum(C.map((c) => c.got));
const money = { contract, collected, credited,
pending: sum(C.filter((c) => c.status === 'pending' || c.status === 'released').map((c) => c.amount)), failed: sum(C.filter((c) => c.status === 'failed').map((c) => c.amount)),
held: sum(C.filter((c) => c.status === 'held').map((c) => c.amount)), refunded: sum(C.map((c) => c.refunded)), reversed: sum(C.map((c) => c.reversed)),
invoiced: ok ? sum(I.filter((i) => i.inv).map((i) => i.amount)) : null,
receivable: ok ? sum(I.filter((i) => i.inv).map((i) => i.asks)) : null,
notInv: ok ? sum(I.filter((i) => !i.inv).map((i) => Math.max(0, i.amount - i.got))) : null,
outstanding: contract === null ? null : Math.max(0, r2(contract - credited - collected)), overpaid: contract === null ? null : Math.max(0, r2(collected - (contract - credited))),
payout: C.some((c) => c.settled && c.root.pp) ? null : 0 };
if (kit) ['contract', 'collected', 'credited', 'held', 'pending', 'invoiced', 'outstanding'].forEach((k) => { money[k] = kit[k]; });
return { id, n, j, f, executed: !!ex || after, execT: ex ? ex.t : 0, sched, schedV: mineS ? mineS.v : regV, schedAt: mineS ? mineS.at : regAt, was, co: coLast,
inv, locked: Object.keys(inv).length > 0 || rows.length > 0, rows, chains, I, money, credits };
}
// Documents on a job (Owner): the registry's, the invoices made here, a receipt for each payment settled in the walk, the credit memos.
pgDocs(m) {
const id = m.id, n = m.n, st = this.state || {}, out = [], reg = DOCS.filter((d) => d.job === id && /^(Invoice|Receipt|Credit memo)$/.test(d.kind) && d.stored !== false), REG = { 'invoice-1032-deposit': 'Oct 30', 'receipt-1032-deposit': 'Nov 2', 'invoice-1032-progress': 'Nov 9', 'receipt-1036-deposit': 'Nov 13' };
reg.forEach((d) => out.push({ id: d.id, kind: d.kind, inst: this.pgCap(d.id.split('-')[2]), on: REG[d.id] || '' }));
Object.keys(m.inv).forEach((k) => { const did = 'invoice-' + n + '-' + k.toLowerCase(); if (!out.some((x) => x.id === did) && m.inv[k] !== 'on file') out.push({ id: did, kind: 'Invoice', inst: k, on: m.inv[k], made: true }); });
const seen = {}, mdr = {}; this.pgMdList(id).forEach((d) => { if (d.kind === 'Receipt' && d.row) mdr[d.row] = d.id; });
m.rows.filter((r) => !r.reg && (r.kind === 'Settled' || r.kind === 'Paid by bank' || r.kind === 'Paid by card')).forEach((r) => {
const base = 'receipt-' + n + '-' + String(r.inst).toLowerCase(); seen[base] = (seen[base] || 0) + 1; let did = mdr[r.id] || base + (seen[base] > 1 ? '-' + seen[base] : '');
if (!mdr[r.id] && out.some((x) => x.id === did)) did = base + '-' + (seen[base] + 1);
out.push({ id: did, kind: 'Receipt', inst: r.inst, on: String(r.on).replace(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) /, ''), made: true, auto: true }); });
m.credits.forEach((c) => out.push({ id: c.id, kind: 'Credit memo', inst: c.inst, on: c.on.replace(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) /, ''), made: true, amount: c.amount }));
return out;
}
pgDocLabel(d, id) { return (d.kind === 'Credit memo' ? 'Credit memo, ' + String(d.inst).toLowerCase() + ' invoice' : d.inst + ' ' + d.kind.toLowerCase()) + ', ' + id; }
pgDateErr(text, execT, afterT) {
if (!String(text || '').trim()) return 'Enter the date, like Sat Nov 14.';
const d = this.pgDay(text); if (!d) return 'Enter a date like Sat Nov 14.';
if (d.t > this.pgNowT()) return 'The date is in the future.';
if (execT && d.t < execT) return 'The date is before the agreement.';
if (afterT && d.t < afterT) return 'The date is before the entry it follows.';
return '';
}
// Field errors: the summary sits at the top; the first bad field takes focus (a whole-form refusal takes focus itself).
pgBad(errs, whole) {
const keys = Object.keys(errs).filter((k) => errs[k]);
if (!keys.length && !whole) return false;
const msg = whole || (keys.length === 1 ? errs[keys[0]] : 'Fix the ' + keys.length + ' marked fields. Nothing was recorded.');
this.setState({ pgE: errs, pgMsg: msg, pgFocus: whole ? 'pg-refuse' : 'pg-f-' + keys[0] });
return true;
}
pgOpenSheet(pop, e, f, extra) {
const t = e && e.currentTarget ? e.currentTarget : null;
this._pgF0 = Object.assign({}, f);
this.shOpen(pop, t, Object.assign({ pgF: Object.assign({}, f), pgE: {}, pgMsg: '', kitBusy: false, kitStale: false, kitStaleOk: false, pgCode: null }, extra || {}));
}
pgJob() { return (this.state || {}).kitJob || PAGE.defaultJob; }
pgPayOpen(e) { this.pgOpenSheet('PG-62', e, { what: '', inst: '', amt: '', payer: '', date: 'Sat Nov 14', tender: '', ref: '' }); }
pgInvOpen(e, inst) { this.pgOpenSheet('PG-65', e, { inst: inst || '' }); }
pgSchOpen(e) {
const m = this.pgModel(this.pgJob()), s = m.sched || [{ name: 'Deposit' }, { name: 'Progress' }, { name: 'Final' }], f = {};
s.forEach((x, i) => { f['a' + i] = x.amount === null || x.amount === undefined ? '' : usd(x.amount).replace('$', ''); f['u' + i] = x.upon || ''; f['o' + i] = x.on || ''; });
this.pgOpenSheet('PG-61', e, f);
}
pgFollowOpen(e, root, mode) { this.pgOpenSheet(mode === 'refund' || mode === 'reverse' ? 'PG-64' : 'PG-63', e, { date: 'Sat Nov 14', why: '', amt: '', tender: '' }, { pgFor: root, pgMode: mode }); }
// A walk row goes to story <n>.ledger (the shape payGate and the homeowner page read); pgRows is its mirror when storage is blocked.
pgAdd(id, row) {
const S = this.state || {}, list = ((S.pgRows || {})[id] || ledgerRows(id)).concat([Object.assign({ at: 'Nov 14, 10:12 am', by: person(S.shWho).name }, row)]);
story(this.pgN(id) + '.ledger', list);
this.setState({ pgRows: Object.assign({}, S.pgRows, { [id]: list }), shStory: story() });
}
// A money document made here: story moneyDoc.<doc id> (C2 shape), mirrored in pgMd.
pgMdPut(d) { const S = this.state || {}, x = Object.assign({ on: 'Sat Nov 14', at: this.pgAt(), by: person(S.shWho).name }, d); story('moneyDoc.' + x.id, x); this.setState({ pgMd: Object.assign({}, S.pgMd, { [x.id]: x }), shStory: story() }); }
pgMdList(id) { const mir = (this.state || {}).pgMd || {}, l = moneyDocs(id).filter((d) => !d.reg); Object.keys(mir).forEach((k) => { if (mir[k].job === id && !l.some((d) => d.id === k)) l.push(mir[k]); }); return l; }
// The receipt id a settled walk row gets: receipt-<n>-<inst>, then -2, -3 for later ones of the same installment (pgDocs uses the same rule).
pgRcptId(m, inst, rowId) {
const base = 'receipt-' + m.n + '-' + String(inst).toLowerCase(), byRow = this.pgMdList(m.id).find((d) => d.kind === 'Receipt' && d.row === rowId); if (byRow) return byRow.id;
const k = m.rows.filter((r) => !r.reg && String(r.inst) === String(inst) && /^(Settled|Paid by bank|Paid by card)$/.test(r.kind) && r.id !== rowId).length + 1;
let did = base + (k > 1 ? '-' + k : ''); if (DOCS.some((x) => x.id === did) || this.pgMdList(m.id).some((d) => d.id === did && d.row !== rowId)) did = base + '-' + (k + 1); return did;
}
// The receipt of a settled walk row, written beside the row.
pgRcptPut(m, row, paid) { this.pgMdPut(Object.assign({ id: this.pgRcptId(m, row.inst, row.id), kind: 'Receipt', job: m.id, inst: row.inst, on: row.on, amount: row.amount, payer: row.payer, tender: row.tender, row: row.id, paid, contract: m.money.contract, credited: m.money.credited }, row.pp ? { by: row.by, at: row.at } : {})); }
// Gap C2: a pay-page payment that cleared (Paid by bank, Paid by card) gets its receipt like a settle here; one per row.
pgPpRcpt() {
const pp = (this.props || {}).payPage, id = this.pgJob(); if ((!pp || pp === 'none') && !story()[this.pgN(id) + '.payPage']) return;
const m = this.pgModel(id), md = this.pgMdList(m.id);
m.rows.filter((r) => r.pp && (r.kind === 'Paid by bank' || r.kind === 'Paid by card') && !md.some((d) => d.kind === 'Receipt' && d.row === r.id)).forEach((r) => this.pgRcptPut(m, r, m.money.collected));
}
pgMount() { this.pgPpRcpt(); }
pgFact(k) { story(k, true); this.setState({ shStory: Object.assign({}, (this.state || {}).shStory, story(), { [k]: true }) }); }
// Commission (D91 to D95): a line for each payment that clears in the walk, a reversing line for a refund or a reversal,
// appended to the story list commission.<n> (People counts it) with a state mirror. A job without a Sales seller gets none.
pgComAdd(id, line) {
const j = JOBS[id] || {}, seller = PEOPLE[j.soldBy]; if (!seller || seller.role !== 'sales') return;
const n = this.pgN(id), k = 'commission.' + n, cur = story()[k], l = Object.assign({ id: 'c' + Date.now(), rate: COMMISSION.rates[leadFrom(id).value], amount: null, words: COMMISSION.unknown }, line);
story(k, (Array.isArray(cur) ? cur : []).concat([l]));
const S = this.state || {}; this.setState({ pgComM: Object.assign({}, S.pgComM, { [id]: ((S.pgComM || {})[id] || []).concat([l]) }), shStory: story() });
}
pgComLines(id, m) {
const base = commissionLines(id), mir = ((this.state || {}).pgComM || {})[id] || [], have = {}; base.forEach((l) => { if (l.id) have[l.id] = true; });
const out = base.concat(mir.filter((l) => !have[l.id]));
// A pay-page payment that cleared (tweak) adds its line at the moment it clears.
m.rows.filter((r) => r.pp && r.kind !== 'Pending').forEach((r) => out.push({ id: 'pp', inst: r.inst, payment: r.amount, cleared: r.on, rate: COMMISSION.rates[leadFrom(id).value], amount: null, words: COMMISSION.unknown, state: 'Earned' }));
// A reversing line sits under the line it reverses.
const res = []; out.filter((l) => !l.rev).forEach((l) => { res.push(l); out.filter((x) => x.rev && x.of === l.inst && res.indexOf(x) < 0).forEach((x) => res.push(x)); });
return res.concat(out.filter((x) => res.indexOf(x) < 0));
}
pgSchSave() {
const st = this.state || {}, id = this.pgJob(), m = this.pgModel(id), F = st.pgF || {}, E = {}, rows = [];
['Deposit', 'Progress', 'Final'].forEach((name, i) => {
const a = this.pgMoney(F['a' + i]);
if (!String(F['a' + i] || '').trim() || a === null) E['a' + i] = 'Enter the amount in dollars, like 2,160.00.'; else if (a <= 0) E['a' + i] = 'An installment needs an amount above $0.00.';
if (!String(F['u' + i] || '').trim()) E['u' + i] = 'Say what this installment is due upon.';
const o = String(F['o' + i] || '').trim(), od = o ? this.pgDay(o) : null; if (o && !od) E['o' + i] = 'Enter a date like Mon Nov 16, or leave it empty.';
rows.push({ name, amount: a, upon: String(F['u' + i] || '').trim(), on: od ? od.label : '' });
});
if (this.pgBad(E)) return;
const tot = Math.round(rows.reduce((x, r) => x + r.amount * 100, 0)) / 100;
if (m.money.contract === null) { this.pgBad({}, 'The contract amount is unknown, so a schedule cannot be checked against it.'); return; }
if (Math.abs(tot - m.money.contract) > 0.004) { this.pgBad({}, 'The three amounts must add up to ' + usd(m.money.contract) + '. They add up to ' + usd(tot) + '.'); return; }
if (m.locked) { this.pgBad({}, 'A schedule can be replaced only until its first invoice. Later changes come through a change order.'); return; }
const v = m.sched ? m.schedV + 1 : 1;
this.kitSave(() => this.kitRun(() => {
const S = this.state || {}, sv = { v, rows, at: 'entered Nov 14' }; story(m.n + '.scheduleSaved', sv); this.setState({ pgSched: Object.assign({}, S.pgSched, { [id]: sv }), pgFilter: '', shStory: story() });
this.kitDone('Schedule ' + v + ' saved for ' + id, null, true);
}));
}
pgPaySave() {
const st = this.state || {}, id = this.pgJob(), m = this.pgModel(id), F = st.pgF || {}, E = {};
if (!F.what) E.what = 'Choose what happened.';
if (!F.inst) E.inst = 'Choose the installment.';
const a = this.pgMoney(F.amt); if (!String(F.amt || '').trim() || a === null) E.amt = 'Enter the amount in dollars, like 6,480.00.'; else if (a <= 0) E.amt = 'A payment needs an amount above $0.00.';
if (!F.payer) E.payer = 'Choose who paid.';
E.date = this.pgDateErr(F.date, m.execT);
if (!String(F.tender || '').trim()) E.tender = 'Enter how it was paid, like check or cash.';
if (/\d{12,}/.test(String(F.ref || '').replace(/[\s-]/g, ''))) E.ref = 'Enter only the last four digits of a reference.';
if (this.pgBad(E)) return;
const kind = { settled: 'Settled', pending: 'Pending', held: 'Held by mortgage company' }[F.what], on = this.pgDay(F.date).label, ref = String(F.ref || '').replace(/\D/g, '').slice(-4);
this.kitSave(() => this.kitRun(() => {
const row = { id: id + '-n' + Date.now(), on, kind, amount: a, inst: F.inst, payer: F.payer, tender: String(F.tender).trim(), ref }, i = m.I.find((x) => x.name === F.inst) || {};
this.pgAdd(id, row);
// The older fact 1032.finalSettled means paid in full: written only when this row completes the installment (C2).
if (kind === 'Settled') { if (id === 'P-1032' && F.inst === 'Final' && i.amount !== null && i.got + a + i.credit >= i.amount - 0.004) this.pgFact('1032.finalSettled'); this.pgRcptPut(m, row, Math.round((m.money.collected + a) * 100) / 100); }
if (kind === 'Settled') this.pgComAdd(id, { inst: F.inst, payment: a, cleared: on, state: 'Earned' });
this.kitDone((kind === 'Settled' ? 'Payment settled · ' : kind === 'Pending' ? 'Payment recorded, not yet cleared · ' : 'Held by mortgage company · ') + usd(a) + ' · ' + F.inst.toLowerCase(), null, true);
}));
}
pgFollowSave() {
const st = this.state || {}, id = this.pgJob(), m = this.pgModel(id), F = st.pgF || {}, c = m.chains[st.pgFor], mode = st.pgMode, E = {};
if (!c) { this.shClose(true); return; }
const last = m.rows.find((r) => r.id === c.last) || c.root;
E.date = this.pgDateErr(F.date, m.execT, last.t);
if (mode === 'fail' && !String(F.why || '').trim()) E.why = 'Say what happened, like the check was returned unpaid.';
if (this.pgBad(E)) return;
const on = this.pgDay(F.date).label, kind = { settle: 'Settled', fail: 'Failed', release: 'Released' }[mode];
this.kitSave(() => this.kitRun(() => {
const row = { id: id + '-n' + Date.now(), of: c.id, on, kind, amount: c.amount, inst: c.inst, payer: c.root.payer, tender: mode === 'settle' ? c.root.tender : '', ref: mode === 'settle' ? c.root.ref : '', why: mode === 'fail' ? String(F.why).trim() : '' }, i = m.I.find((x) => x.name === c.inst) || {};
this.pgAdd(id, row);
// The older facts mean paid in full: written only when this settle completes the installment (C2).
const full = mode === 'settle' && i.amount !== null && i.amount !== undefined && i.got + c.amount + i.credit >= i.amount - 0.004;
if (id === 'P-1032' && full && c.inst === 'Progress') this.pgFact('1032.progressSettled');
if (id === 'P-1032' && full && c.inst === 'Final') this.pgFact('1032.finalSettled');
if (mode === 'settle') this.pgRcptPut(m, row, Math.round((m.money.collected + c.amount) * 100) / 100);
if (mode === 'settle') this.pgComAdd(id, { inst: c.inst, payment: c.amount, cleared: on, state: 'Earned' });
this.kitDone((mode === 'settle' ? 'Payment settled · ' : mode === 'fail' ? 'Payment failed · ' : 'Released by the mortgage company · ') + usd(c.amount) + ' · ' + c.inst.toLowerCase(), null, true);
}));
}
pgRefundSave() {
const st = this.state || {}, id = this.pgJob(), m = this.pgModel(id), F = st.pgF || {}, c = m.chains[st.pgFor], mode = st.pgMode, E = {};
if (!c) { this.shClose(true); return; }
const last = m.rows.filter((r) => r.of === c.id || r.id === c.id).slice(-1)[0] || c.root;
let a = c.left;
if (mode === 'refund') {
a = this.pgMoney(F.amt);
if (!String(F.amt || '').trim() || a === null) E.amt = 'Enter the refund in dollars, like 500.00.'; else if (a <= 0) E.amt = 'A refund needs an amount above $0.00.';
else if (a > c.left + 0.004) E.amt = 'A refund cannot be more than ' + usd(c.left) + ', the amount still settled on this payment.';
if (!String(F.tender || '').trim()) E.tender = 'Enter how it was paid back, like check.';
} else if (!String(F.why || '').trim()) E.why = 'Give the reason for the reversal.';
E.date = this.pgDateErr(F.date, m.execT, last.t);
if (this.pgBad(E)) return;
const on = this.pgDay(F.date).label;
this.kitSave(() => this.kitRun(() => {
this.pgAdd(id, { id: id + '-n' + Date.now(), of: c.id, on, kind: mode === 'refund' ? 'Refund' : 'Reversal', amount: a, inst: c.inst, payer: c.root.payer, tender: mode === 'refund' ? String(F.tender).trim() : '', why: mode === 'reverse' ? String(F.why).trim() : '' });
const i = m.I.find((x) => x.name === c.inst);
if (id === 'P-1032' && i && i.amount !== null && i.amount !== undefined && i.got - a + i.credit < i.amount - 0.004) { story('1032.' + String(c.inst).toLowerCase() + 'Settled', false); this.setState({ shStory: story() }); }
this.pgComAdd(id, { inst: (mode === 'refund' ? 'Refund of ' : 'Reversal of ') + String(c.inst).toLowerCase(), of: c.inst, rev: true, payment: -a, cleared: on, state: 'Reversed' });
this.kitDone((mode === 'refund' ? 'Refund recorded · ' : 'Reversal recorded · ') + usd(a) + ' · ' + c.inst.toLowerCase(), null, true);
}));
}
// P-65: one invoice per installment; a second try names the first and opens it.
pgInvSave() {
const st = this.state || {}, id = this.pgJob(), m = this.pgModel(id), F = st.pgF || {}, i = m.I.find((x) => x.name === F.inst);
if (!payGate(id).invoice) { this.pgBad({}, 'Cancelled by the customer: no invoice and no pay link.'); return; }
if (!i) { this.pgBad({ inst: 'Choose the installment.' }); return; }
if (i.inv) { this.pgBad({}, this.pgInvAgain(m, i)); return; }
this.kitSave(() => this.kitRun(() => {
const S = this.state || {};
this.pgMdPut({ id: 'invoice-' + m.n + '-' + i.name.toLowerCase(), kind: 'Invoice', job: id, inst: i.name, amount: i.amount, paid: m.money.collected, contract: m.money.contract, credited: m.money.credited, asks: i.asks });
this.setState({ pgInv: Object.assign({}, S.pgInv, { [id]: Object.assign({}, (S.pgInv || {})[id], { [i.name]: 'Nov 14' }) }), pgInvAmt: Object.assign({}, S.pgInvAmt, { [id]: Object.assign({}, (S.pgInvAmt || {})[id], { [i.name]: i.amount }) }) });
if (id === 'P-1039' && i.name === 'Deposit') this.pgFact('1039.depositInvoiced');
this.kitDone(i.name + ' invoice created for ' + id + ' · ' + usd(i.asks) + ' due now', null, true, { href: this.pgDocHref('invoice-' + m.n + '-' + i.name.toLowerCase()), label: 'Open the invoice' });
}));
}
pgInvAgain(m, i) {
const mi = (((this.state || {}).pgInvAmt || {})[m.id] || {})[i.name], sd = this.pgMdList(m.id).find((d) => d.kind === 'Invoice' && d.inst === i.name), amt = mi !== undefined ? mi : sd ? sd.amount : undefined;
return 'Already invoiced ' + i.inv + '.' + (amt !== undefined && Math.abs(amt - i.amount) > 0.004 ? ' The schedule changed after this invoice. No adjustment invoice is made here.' : '');
}
// P-66: a credit lowers the balance owed and never asks for more than the invoice still asks for.
pgCredSave() {
const st = this.state || {}, id = this.pgJob(), m = this.pgModel(id), F = st.pgF || {}, i = m.I.find((x) => x.name === st.pgDocFor), E = {};
if (!i) { this.shClose(true); return; }
const a = this.pgMoney(F.amt);
if (!String(F.amt || '').trim() || a === null) E.amt = 'Enter the credit in dollars, like 250.00.'; else if (a <= 0) E.amt = 'A credit needs an amount above $0.00.';
if (!String(F.why || '').trim()) E.why = 'Give the reason for the credit.';
if (this.pgBad(E)) return;
if (a > i.asks + 0.004) { this.pgBad({}, 'A credit cannot be more than what that invoice still asks for.'); return; }
this.kitSave(() => this.kitRun(() => {
const S = this.state || {}, list = m.credits, cid = 'creditmemo-' + m.n + '-' + (list.length + 1);
this.pgMdPut({ id: cid, kind: 'Credit memo', job: id, inst: i.name, amount: a, why: String(F.why).trim(), of: 'invoice-' + m.n + '-' + i.name.toLowerCase(), asks: Math.max(0, Math.round((i.asks - a) * 100) / 100) });
this.setState({ pgCredits: Object.assign({}, S.pgCredits, { [id]: list.concat([{ id: cid, inst: i.name, amount: a, why: String(F.why).trim(), on: 'Sat Nov 14', at: this.pgAt() }]) }) });
this.kitDone('Credit memo created · ' + usd(a) + ' off the ' + i.name.toLowerCase() + ' invoice', null, true);
}));
}
// Hand-overs (P-67): a draft the Owner approves, then marks handed. Each entry: { id, what, doc, inst, to, state, at, handedAt }.
// Hand-overs live in story <n>.handovers = { list, st }; pgHand is its mirror.
pgHandOf(id) { const s = story()[this.pgN(id) + '.handovers']; return ((this.state || {}).pgHand || {})[id] || (s && typeof s === 'object' && Array.isArray(s.list) ? { list: s.list, st: s.st || {} } : { list: [], st: {} }); }
pgHandSet(id, h) { story(this.pgN(id) + '.handovers', h); const S = this.state || {}; this.setState({ pgHand: Object.assign({}, S.pgHand, { [id]: h }), shStory: story() }); }
pgHandSave() {
const st = this.state || {}, id = this.pgJob(), F = st.pgF || {}, E = {}, to = Object.keys(F).filter((k) => k.indexOf('to:') === 0 && F[k]).map((k) => k.slice(3));
if (!F.what) E.what = 'Choose what is handed over.';
if (!to.length) E.to = 'Choose who receives it.';
if (this.pgBad(E)) return;
const opt = this.pgHandOpts(this.pgModel(id)).find((o) => o.v === F.what) || { label: F.what };
this.kitSave(() => this.kitRun(() => {
const h = this.pgHandOf(id);
this.pgHandSet(id, { list: h.list.concat([{ id: 'h' + Date.now(), what: opt.label, doc: opt.doc || '', inst: opt.inst || '', to: to.join(' and '), state: 'Draft', at: this.pgAt() }]), st: h.st });
this.kitDone('Hand-over saved as a draft · ' + opt.label, null, true);
}));
}
pgHandOpts(m) {
const docs = this.pgDocs(m).map((d) => ({ v: d.id, label: this.pgDocLabel(d, m.id).replace(/, P-\d+$/, ''), doc: d.id, inst: d.kind === 'Invoice' ? d.inst : '' }));
const rem = m.I.filter((i) => i.inv && !i.paid).map((i) => ({ v: 'rem-' + i.name, label: 'Payment reminder, ' + i.name.toLowerCase(), inst: i.name }));
return docs.concat(rem);
}
pgOpen(id) {
const st = this.state || {}, m = this.pgModel(this.pgJob());
if (role(st.shWho) !== 'owner' || !m.executed) return;
if (id === 'payment' && m.sched) this.pgPayOpen(null);
if (id === 'invoice' && payGate(this.pgJob()).invoice) this.pgInvOpen(null, m.sched ? ((m.I.find((i) => !i.inv) || {}).name || '') : '');
}
pgFrameActs() {
const st = this.state || {}, m = this.pgModel(this.pgJob());
if (role(st.shWho) !== 'owner' || !m.executed || !m.sched) return [];
const next = m.I.find((i) => !i.inv && !i.paid), acts = [{ label: 'Record payment…', go: (e) => this.pgPayOpen(e), popup: 'dialog' }];
if (next && !m.rows.length && payGate(this.pgJob()).invoice) acts.unshift({ label: 'Create invoice…', go: (e) => this.pgInvOpen(e, next.name), popup: 'dialog' });
return acts;
}
pgReset() { this.setState({ pgFilter: '' }); }
pgUpdate(p) {
const st = this.state || {};
this.pgPpRcpt();
if (st.pgFocus && st.pgFocus !== p.pgFocus) { const el = this.shEl(st.pgFocus); if (el) el.focus(); this.setState({ pgFocus: '' }); }
if (st.pgFilter && st.pgFilter !== p.pgFilter) { try { const el = document.querySelector('[data-s="ledger"]'), r = el && el.getBoundingClientRect(); if (r && (r.top < 0 || r.top > window.innerHeight - 80)) el.scrollIntoView({ block: 'start' }); } catch (e) {} }
}
// The page walk: the shell's word pass over this page's own content, which the shell walk leaves alone (page popups it walks itself).
pgWalk() {
const l = this.shLang(), f = story() || {}, on = l === 'Español' || Object.keys(f).some((k) => k.indexOf('words.') === 0);
if (!on && !this._pgWOn) return; this._pgWOn = on;
let roots = []; try { roots = [...document.querySelectorAll('.pg-root')]; } catch (e) {} const miss = (window.__pgMiss = window.__pgMiss || new Set());
const A = ['aria-label', 'placeholder', 'title', 'alt'];
roots.forEach((root) => { const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => (n.nodeType === 1 && (n.hasAttribute('data-sh-nw') || /^(SCRIPT|STYLE)$/i.test(n.tagName)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
for (let n = tw.currentNode; n; n = tw.nextNode()) {
if (n.nodeType === 3) { if (n.__w === undefined || n.nodeValue !== n.__w) n.__en = n.nodeValue; if (!n.__en.trim()) continue; const v = word(n.__en, l, f); if (l === 'Español' && v === n.__en && /[A-Za-z]{2}/.test(v)) miss.add(v.trim()); if (n.nodeValue !== v) n.nodeValue = v; n.__w = v; continue; }
if (n.nodeType !== 1) continue; n.__wa = n.__wa || {};
A.forEach((a) => { const cur = n.getAttribute(a); if (cur === null) return; const o = n.__wa[a]; if (!o || cur !== o.w) n.__wa[a] = { en: cur, w: cur }; const v = word(n.__wa[a].en, l, f); if (l === 'Español' && v === n.__wa[a].en && /[A-Za-z]{2}/.test(v)) miss.add(v.trim()); if (cur !== v) n.setAttribute(a, v); n.__wa[a].w = v; });
} });
}
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, R = role(who), me = person(who), owner = R === 'owner', pn = this.shPanel(), offline = this.shOffline();
const id = this.pgJob(), m = this.pgModel(id), j = m.j, M = m.money, F = st.pgF || {}, E = st.pgE || {}, open = st.shPop || '', busy = !!st.kitBusy, n = m.n;
const word = j.balance || (M.outstanding === null ? 'Unknown' : M.outstanding > 0.004 ? 'Outstanding' : 'Paid');
const full = owner && m.executed, filt = st.pgFilter || '', mine = own(id, who), seeSch = (R === 'sales' || R === 'pm') && mine && !!m.sched;
const setF = (o, k) => this.setState({ pgF: Object.assign({}, S().pgF, o), pgE: Object.assign({}, S().pgE, { [k]: '' }), pgMsg: '', shDirty: true });
const pgIn = {}, pgErr = {}, pgBadA = {};
['a0', 'a1', 'a2', 'u0', 'u1', 'u2', 'o0', 'o1', 'o2', 'amt', 'date', 'tender', 'ref', 'why', 'what', 'inst', 'payer', 'how', 'to', 'text'].forEach((k) => {
pgIn[k] = (e) => setF({ [k]: e && e.target ? e.target.value : e }, k); pgErr[k] = E[k] || ''; pgBadA[k] = E[k] ? 'true' : 'false'; });
const opts = (key, list) => list.map((x) => ({ label: x[1], pressed: F[key] === x[0] ? 'true' : 'false', pick: () => setF({ [key]: x[0] }, key) }));
const I = {}; m.I.forEach((x) => { I[x.name] = x; });
const links = this.pgLinksOf(id), docs = full ? this.pgDocs(m) : [], gate = payGate(id);
// The schedule card
const chosen = filt.indexOf('inst:') === 0 ? filt.slice(5) : '';
const schBase = m.sched || [{ name: 'Deposit', amount: null, upon: 'Signed agreement' }, { name: 'Progress', amount: null, upon: 'Material delivery' }, { name: 'Final', amount: null, upon: 'Completion' }];
const schRows = schBase.map((s) => {
const i = I[s.name] || {}, part = i.held ? 'held by mortgage company' : i.rel ? 'released, not yet settled' : i.pend ? 'not yet cleared' : i.got > 0 ? 'part paid' : '';
const status = !m.sched ? 'Unknown' : i.paid ? 'Paid' : i.inv ? 'Invoiced ' + i.inv + ', ' + (part || 'not paid') : part ? this.pgCap(part) : 'Not invoiced';
const has = m.rows.some((r) => r.inst === s.name), on = chosen === s.name, lk = links[s.name];
const canLink = full && !!m.sched && s.amount !== null && !i.paid && !i.held && !i.rel && !i.pend && gate.payLink;
return { name: s.name, amount: usd(s.amount), upon: s.upon + (s.on ? ' · due ' + s.on : ''), status, canFilter: has, noFilter: !has, on: on ? 'true' : 'false',
cls: 'kit-pill pg-chipb sv-f' + (i.paid ? ' is-sent' : ''), aria: s.name + ': ' + status + '. Show its ledger rows', waiver: s.name !== 'Deposit',
pick: () => this.setState({ pgFilter: on ? S().pgFilter : 'inst:' + s.name }),
link: canLink, linkLabel: lk ? 'Send the pay link again…' : 'Send a pay link…', linkAria: (lk ? 'Send the pay link again for the ' : 'Send a pay link for the ') + s.name.toLowerCase() + ' installment',
linkX: open === 'PG-PAY' && st.pgLinkFor === s.name ? 'true' : 'false', linkGo: (e) => this.pgOpenSheet('PG-PAY', e, { how: '' }, { pgLinkFor: s.name }),
linkRec: lk ? 'Pay link ' + (lk.how === 'code' ? 'shown as a code' : 'sent by ' + lk.how) + ' by ' + lk.by + ', ' + lk.at : '', hasRec: !!lk, recOnly: !canLink && !!lk && gate.cancelled };
});
const ws = this.kitSetting('WAIVER'), wset = ws ? this.kitIsSet(ws) : false, wword = wset ? 'set' : ws && ws.status === 'Provisional' ? 'provisional' : 'unknown';
const pgWaiver = { label: wword + ' · Lien waiver wording · counsel', cls: 'kit-chip sv-f' + (wword === 'provisional' ? ' is-prov' : wset ? ' is-set' : ''),
aria: 'Lien waiver wording, ' + wword + '. Counsel sets it. Open the setting', open: (e) => this.kitSetOpen('WAIVER', e, 'The lien waiver that goes with the progress and final payments has no approved wording yet.') };
const pgSch = { rows: schRows, none: !m.sched, lock: !!m.sched && m.locked, canEdit: !m.locked, btn: m.sched ? 'Replace the schedule…' : 'Enter the installment schedule…',
title: m.sched ? 'Replace the installment schedule' : 'Enter the installment schedule', x: open === 'PG-61' ? 'true' : 'false',
head: m.co ? 'Schedule ' + m.schedV + ' · schedule ' + (m.schedV - 1) + ' kept on file' : m.sched ? 'Schedule ' + m.schedV + (m.schedAt ? ' · ' + m.schedAt : '') + (m.schedV > 1 && !m.co ? ' · schedule ' + (m.schedV - 1) + ' kept on file' : '') : 'No schedule',
co: m.co ? 'Schedule ' + m.schedV + ' · Final ' + usd(m.co.newFinal) + ' (was ' + usd(m.was) + ') · written with change order v' + m.co.v : '',
intro: 'Contract ' + usd(M.contract) + '. The three amounts must add up to it.' };
// Sales on their own jobs and Allen on every job: the schedule as the customer's copy prints it (CY1, CY2).
const pgSalesSch = { show: seeSch, rows: schBase.map((s) => ({ name: s.name, amount: usd(s.amount), upon: s.upon })), contract: 'Contract ' + usd(M.contract), head: m.co ? 'Schedule ' + m.schedV + ' · written with change order v' + m.co.v : 'Schedule ' + m.schedV };
// The schedule sheet
const pgSchF = ['Deposit', 'Progress', 'Final'].map((name, i) => ({ name, aid: 'pg-f-a' + i, uid: 'pg-f-u' + i, oid: 'pg-f-o' + i, a: F['a' + i] || '', u: F['u' + i] || '', o: F['o' + i] || '',
ain: pgIn['a' + i], uin: pgIn['u' + i], oin: pgIn['o' + i], aerr: pgErr['a' + i], uerr: pgErr['u' + i], oerr: pgErr['o' + i], abad: pgBadA['a' + i], ubad: pgBadA['u' + i], obad: pgBadA['o' + i] }));
const typed = [0, 1, 2].map((i) => this.pgMoney(F['a' + i])), tot = Math.round(typed.reduce((x, v) => x + (v || 0) * 100, 0)) / 100;
const pgSumLine = typed.some((v) => v === null) ? 'Sum so far ' + usd(tot) + ' · enter all three amounts' : M.contract === null ? 'Sum ' + usd(tot) + ' · the contract amount is unknown'
: Math.abs(tot - M.contract) < 0.005 ? 'Sum ' + usd(tot) + ' · matches the contract' : 'Sum ' + usd(tot) + ' · does not match the contract (' + usd(M.contract) + ')';
// The ledger
const C = m.chains, inSet = (fn) => (r) => fn(C[r.of || r.id] || {});
const fee = (e) => this.kitSetOpen('MNY8', e, 'The processing fee on a pay-page payment is read from the payment account’s own pricing screen. It is not on file, so the fee and the payout read unknown.');
const STATS = [
['contract', 'Contract', M.contract, '', () => true],
['collected', 'Collected', M.collected, '', (r) => ['Settled', 'Paid by bank', 'Paid by card', 'Refund', 'Reversal'].indexOf(r.kind) >= 0],
['pending', 'Pending', M.pending, 'not yet cleared', inSet((c) => c.status === 'pending' || c.status === 'released')],
['failed', 'Failed', M.failed, '', inSet((c) => c.status === 'failed')],
['held', 'Held by mortgage company', M.held, 'not paid', inSet((c) => c.status === 'held')],
['refunded', 'Refunded', M.refunded, '', (r) => r.kind === 'Refund'],
['reversed', 'Reversed', M.reversed, '', (r) => r.kind === 'Reversal'],
['invoiced', 'Invoiced', M.invoiced, '', (r) => !!(I[r.inst] || {}).inv],
['receivable', 'Receivable', M.receivable, '', (r) => !!(I[r.inst] || {}).inv && !(I[r.inst] || {}).paid],
['notinv', 'Remaining not invoiced', M.notInv, 'not a receivable until invoiced', (r) => !(I[r.inst] || {}).inv],
['outstanding', 'Outstanding', M.outstanding, '', (r) => !(I[r.inst] || {}).paid],
['overpaid', 'Overpaid', M.overpaid, '', (r) => !!(I[r.inst] || {}).over],
['credited', 'Credited', M.credited, '', () => false],
['payout', 'Payout', M.payout, M.payout === null ? 'processing fee unknown' : 'pay page only; checks and cash go to the bank by hand', inSet((c) => c.settled && !!c.root.pp)]];
const pgStats = STATS.map((x) => { const on = filt === x[0], v = usd(x[2]);
return { label: x[1], value: v, note: x[2] === null && x[0] !== 'payout' ? 'no schedule yet' : x[3], vcls: 'pg-stat-v' + (x[2] === null ? ' is-word' : ''), on: on ? 'true' : 'false',
aria: x[1] + ', ' + v + (x[3] ? ', ' + x[3] : '') + '. Show the ledger rows behind it', pick: () => this.setState({ pgFilter: on ? S().pgFilter : x[0] }) }; });
const stat = STATS.find((x) => x[0] === filt), pred = stat ? stat[4] : chosen ? (r) => r.inst === chosen : () => true;
const shown = m.rows.filter(pred), label = stat ? stat[1] : chosen ? 'the ' + chosen.toLowerCase() + ' installment' : '';
const PILL = { Settled: 'kit-pill is-sent', 'Paid by bank': 'kit-pill is-sent', 'Paid by card': 'kit-pill is-sent', Failed: 'kit-pill is-failed', Reversal: 'kit-pill is-failed', Pending: 'kit-pill is-draft', Released: 'kit-pill is-draft', Refund: 'kit-pill is-draft', 'Held by mortgage company': 'kit-pill' };
const pgRowsList = shown.map((r) => {
const c = C[r.of || r.id] || {}, root = c.root || r, acts = [];
if (owner && c.last === r.id && r.kind !== 'Refund' && !r.pp) {
const ci = String(c.inst).toLowerCase(), ca = usd(c.amount), a = (lb, mode, aria) => acts.push({ label: lb, aria, go: (e) => this.pgFollowOpen(e, c.id, mode) });
if (c.status === 'pending') { a('Settled…', 'settle', 'Record that the ' + ci + ' payment of ' + ca + ' settled'); a('Failed…', 'fail', 'Record that the ' + ci + ' payment of ' + ca + ' failed'); }
if (c.status === 'held') a('Released…', 'release', 'Record that the mortgage company released the ' + ci + ' payment of ' + ca);
if (c.status === 'released') a('Settled…', 'settle', 'Record that the ' + ci + ' payment of ' + ca + ' settled');
}
if (owner && c.last === r.id && c.status === 'settled' && c.left > 0.004) { const ci = String(c.inst).toLowerCase(), ca = usd(c.amount);
acts.push({ label: 'Refund…', aria: 'Refund part or all of the ' + ci + ' payment of ' + ca, go: (e) => this.pgFollowOpen(e, c.id, 'refund') }); acts.push({ label: 'Reverse…', aria: 'Reverse the ' + ci + ' payment of ' + ca, go: (e) => this.pgFollowOpen(e, c.id, 'reverse') }); }
const meta = r.pp ? (r.kind === 'Pending' ? 'Pay page · by ' + r.how + ' · not yet cleared' : 'Pay page · by ' + r.how + ' · cleared')
: r.kind === 'Released' ? 'Released by the mortgage company · from the ' + String(r.payer || '').toLowerCase()
: r.kind === 'Refund' ? 'Refunded to the ' + String(r.payer || '').toLowerCase() + (r.tender ? ' · ' + r.tender : '')
: [r.payer ? 'from the ' + r.payer.toLowerCase() : '', r.tender, r.ref ? 'ref ' + r.ref : '', r.why ? '“' + r.why + '”' : ''].filter(Boolean).join(' · ');
return { kind: r.kind, pill: PILL[r.kind] || 'kit-pill', amount: usd(r.amount), inst: r.inst, on: r.on, meta: this.pgCap(meta), hasMeta: !!meta, by: r.pp ? 'Arrived from the pay page, ' + r.at : r.at === 'date not entered' ? 'Recorded by ' + (!r.by || r.by === 'Carson' ? PEOPLE.carson.name : r.by) + ', date not entered' : 'Recorded ' + r.at + ' by ' + (!r.by || r.by === 'Carson' ? PEOPLE.carson.name : r.by),
fee: !!r.pp && r.kind !== 'Pending', feeLabel: 'unknown · Processing fee · MNY-8 · Carson', feeAria: 'Processing fee, unknown. Carson reads it from the payment account’s pricing screen. Open the setting', feeGo: fee,
linked: r.of ? 'Follows the ' + root.on + ' entry: ' + root.kind.toLowerCase() + ' · ' + usd(root.amount) + ' · ' + String(root.inst).toLowerCase() : '', acts, hasActs: acts.length > 0 };
});
// The follow-up sheets
const fc = C[st.pgFor] || null, fmode = st.pgMode || '', fx = fc ? fc.root : null;
const pgFx = fc ? { line: [fx.on, fx.kind, usd(fc.amount), fc.inst, fx.payer ? fx.payer.toLowerCase() : '', fx.tender || '', fx.ref ? 'ref ' + fx.ref : ''].filter(Boolean).join(' · '),
title: { settle: 'Settled: ', fail: 'Failed: ', release: 'Released: ', refund: 'Refund: ', reverse: 'Reverse: ' }[fmode] + fc.inst.toLowerCase() + ' payment, ' + usd(fc.amount),
dateLabel: { settle: 'Date the money was received', fail: 'Date it failed', release: 'Date the mortgage company released it' }[fmode] || 'Date',
note: { settle: 'Adds a Settled row linked to this payment.', fail: 'Adds a Failed row linked to this payment. Nothing is collected.', release: 'Adds a Released row linked to this payment. It counts as collected once it is settled.' }[fmode] || '',
btn: busy ? 'Recording…' : { settle: 'Record settled', fail: 'Record failed', release: 'Record released', refund: 'Record refund', reverse: 'Record reversal' }[fmode] || 'Record',
closeAria: 'Close this follow-up', fail: fmode === 'fail', refund: fmode === 'refund', reverse: fmode === 'reverse', why: true, left: usd(fc.left), revLine: usd(fc.left) + ', the full amount still settled', most: 'At most ' + usd(fc.left) } : { closeAria: 'Close this follow-up', line: '', title: 'Payment', dateLabel: 'Date', note: '', btn: 'Record', fail: false, refund: false, reverse: false, why: true, left: '', revLine: '', most: '' };
const act = { 'PG-61': 'Saving the schedule', 'PG-62': 'Recording a payment', 'PG-63': 'Recording this entry', 'PG-64': fmode === 'reverse' ? 'Recording a reversal' : 'Recording a refund', 'PG-65': 'Creating an invoice', 'PG-66': 'Creating a credit memo',
'PG-67': 'Saving a hand-over', 'PG-69': 'Handing over a reminder', 'PG-PAY': 'Sending a pay link', 'PG-CLAIM': 'Saving the claim details' }[open];
const instHint = F.inst && I[F.inst] ? F.inst + ' is scheduled at ' + usd(I[F.inst].amount) + '; ' + usd(I[F.inst].got) + ' collected on it so far.' : '';
// P-65 Create invoice
const ii = I[F.inst], iiDoc = ii ? 'invoice-' + n + '-' + ii.name.toLowerCase() : '';
const pgIv = { opts: (m.I || []).map((i) => ({ label: i.name + ' · ' + usd(i.amount) + (i.inv ? ' · invoiced ' + i.inv : ''), pressed: F.inst === i.name ? 'true' : 'false', pick: () => setF({ inst: i.name }, 'inst') })),
pick: !!ii, again: !!ii && !!ii.inv, fresh: !(ii && ii.inv), againText: ii && ii.inv ? this.pgInvAgain(m, ii) : '', againHref: iiDoc ? this.pgDocHref(iiDoc) : 'Document.dc.html', againAria: ii ? 'Open the ' + ii.name.toLowerCase() + ' invoice' : 'Open the invoice',
lines: ii ? [['Contract', usd(M.contract)], ['Paid to date', usd(M.collected)], ['Credited on this installment', usd(ii.credit)], ['Due now, ' + ii.name.toLowerCase(), usd(ii.asks)]].map((x) => ({ k: x[0], v: x[1] })) : [],
x: open === 'PG-65' ? 'true' : 'false', can: full && !!m.sched && gate.invoice, no: full && !m.sched && !gate.cancelled, cut: full && gate.cancelled, label: busy ? 'Creating…' : 'Create invoice' };
// The documents card (rail): invoices, receipts and credit memos.
const pgDocRows = docs.map((d) => { const rec = this.kitDocRec(d.id), isInv = d.kind === 'Invoice', i = I[d.inst] || {};
return { title: this.pgDocLabel(d, id).replace(/, P-\d+$/, ''), line: d.kind + ' · ' + d.inst + (d.on ? ' · ' + d.on : '') + (d.amount ? ' · ' + usd(d.amount) : ''), href: this.pgDocHref(d.id), aria: 'Open the ' + this.pgDocLabel(d, id).replace(/, P-\d+$/, '').toLowerCase(),
fp: 'Fingerprint ' + this.pgFp(d.id), rec, hasRec: !!rec, sendE: true, sendT: true, email: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: d.id } }), text: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: d.id } }),
sendMail: 'Send the ' + this.pgDocLabel(d, id).replace(/, P-\d+$/, '').toLowerCase() + ' by email', sendText: 'Send the ' + this.pgDocLabel(d, id).replace(/, P-\d+$/, '').toLowerCase() + ' by text', credit: isInv, creditAria: 'Credit memo on the ' + d.inst.toLowerCase() + ' invoice', creditX: open === 'PG-66' && st.pgDocFor === d.inst ? 'true' : 'false',
creditGo: (e) => this.pgOpenSheet('PG-66', e, { amt: '', why: '' }, { pgDocFor: d.inst }), asks: isInv ? (i.asks === null || i.asks === undefined ? '' : 'Still asks for ' + usd(i.asks)) : '' }; });
const ci = I[st.pgDocFor] || null;
const pgCr = { title: ci ? 'Credit memo on the ' + ci.name.toLowerCase() + ' invoice' : 'Credit memo', asks: ci ? 'This invoice still asks for ' + usd(ci.asks) + '.' : '', label: busy ? 'Creating…' : 'Create credit memo' };
// Hand-overs (main): the reminder plan, receipts made in the walk, and drafts the Owner saved.
const h = this.pgHandOf(id), handRows = [], hs = (k, v) => this.pgHandSet(id, { list: this.pgHandOf(id).list, st: Object.assign({}, this.pgHandOf(id).st, { [k]: v }) });
const hAct = (k, state, doc, inst) => { const paid = inst && (I[inst] || {}).paid, s = paid && state !== 'Handed' ? 'Held back: already paid' : state;
const acts = s === 'Draft' ? [{ label: 'Approve', aria: 'Approve the hand-over', go: () => { hs(k, 'Approved'); this.shToast('Hand-over approved. Mark it handed once it is in the customer’s hands.', null, true); } }]
: s === 'Approved' ? [{ label: 'Mark handed', aria: 'Mark the hand-over handed', go: () => { hs(k, 'Handed'); this.shToast('Handed in person by Carson, ' + this.pgAt(), null, true); } }] : [];
return { state: s, pill: s === 'Handed' ? 'kit-pill is-sent' : /^Held/.test(s) ? 'kit-pill' : 'kit-pill is-draft', acts, hasActs: acts.length > 0 }; };
docs.filter((d) => d.auto).forEach((d) => { const k = d.id, s = (h.st[k] || 'Draft'), a = hAct(k, s, d.id, '');
handRows.push(Object.assign({ what: d.inst + ' receipt', to: j.customer || '', line: s === 'Handed' ? 'Handed in person by Carson, ' + this.pgAt() : 'Made when the payment settled, ' + d.on }, a)); });
h.list.forEach((x) => { const s = h.st[x.id] || x.state, a = hAct(x.id, s, x.doc, x.inst);
handRows.push(Object.assign({ what: x.what, to: x.to, line: s === 'Handed' ? 'Handed in person by Carson, ' + this.pgAt() : 'Draft saved by Carson, ' + x.at }, a)); });
const remRows = (m.I || []).filter((i) => i.inv && i.inv !== 'on file' && (!i.paid || m.rows.some((r) => !r.reg && r.inst === i.name))).map((i) => {
const k = 'rem-' + i.name, r = (st.pgRem || {})[id + ':' + i.name] || (m.f[n + '.reminders'] || {})[i.name] || {}, d7 = this.pgPlus(i.inv, 7), d21 = this.pgPlus(i.inv, 21), d45 = this.pgPlus(i.inv, 45);
const s = i.paid ? 'Held back: already paid' : i.held || i.rel ? 'Held back: a payment is held by the mortgage company' : i.pend ? 'Held back: a payment is not yet cleared' : r.state || 'Draft';
const can = s === 'Draft';
return { what: 'Payment reminder · ' + i.name, to: j.customer || '', line: r.state === 'Handed' ? 'Handed over by Carson, ' + this.pgAt() : r.state === 'Skipped' ? 'Skipped by Carson, ' + this.pgAt() : 'Drafted for ' + d7 + ', 7 days after the ' + i.inv + ' invoice; then ' + d21 + ' and ' + d45 + ', three at most',
state: s, pill: r.state === 'Handed' ? 'kit-pill is-sent' : /^Held|Skipped/.test(s) ? 'kit-pill' : 'kit-pill is-draft', hasActs: can,
acts: can ? [{ label: 'Review…', aria: 'Review the ' + i.name.toLowerCase() + ' payment reminder', popup: true, x: open === 'PG-69' && st.pgRemFor === i.name ? 'true' : 'false', go: (e) => this.pgOpenSheet('PG-69', e, { text: r.text || this.pgRemText(m, i) }, { pgRemFor: i.name }) }] : [] }; });
const allHand = remRows.concat(handRows);
const ri = I[st.pgRemFor] || null;
const remSet = (state) => { const t = String((S().pgF || {}).text || '').trim(); if (state === 'Handed' && !t) { this.pgBad({ text: 'The reminder needs its text.' }); return; }
if (state === 'Handed' && this.shOffline()) return;
this.kitSave(() => this.kitRun(() => { const SS = this.state || {}; story(n + '.reminders', Object.assign({}, story()[n + '.reminders'] || {}, { [SS.pgRemFor]: { state, text: t } })); this.setState({ pgRem: Object.assign({}, SS.pgRem, { [id + ':' + SS.pgRemFor]: { state, text: t } }), shStory: story() });
this.kitDone(state === 'Handed' ? 'Reminder handed over · ' + SS.pgRemFor.toLowerCase() : 'Reminder skipped · ' + SS.pgRemFor.toLowerCase(), null, true); })); };
// P-67 options
const hOpts = full ? this.pgHandOpts(m) : [], cts = this.kitContacts(id);
const pgHo = { what: hOpts.map((o) => ({ label: o.label, pressed: F.what === o.v ? 'true' : 'false', pick: () => setF({ what: o.v }, 'what') })), none: !hOpts.length,
to: cts.map((c) => ({ label: c.name, checked: F['to:' + c.name] ? 'true' : 'false', pick: () => this.setState({ pgF: Object.assign({}, S().pgF, { ['to:' + c.name]: !(S().pgF || {})['to:' + c.name] }), pgE: Object.assign({}, S().pgE, { to: '' }), shDirty: true }) })),
x: open === 'PG-67' ? 'true' : 'false', on: true, label: busy ? 'Saving…' : 'Save draft' };
// Pay link (P-PAY): text and email reach the customer only with consent on file; a code on this screen always works.
const li = I[st.pgLinkFor] || null, reach = (w) => cts.find((c) => (w === 'email' ? c.email : c.phone) && (c.consent || {})[w] === 'yes'), noWhy = (w) => { const c0 = cts[0] || { name: 'the customer', consent: {} };
return !cts.some((c) => (w === 'email' ? c.email : c.phone)) ? 'No ' + (w === 'email' ? 'email' : 'phone') + ' on file for ' + c0.name + '.' : 'No consent to ' + w + ' on file for ' + c0.name + '.'; };
const lHow = [['text', 'By text'], ['email', 'By email'], ['code', 'Show a code on this screen']].map((x) => { const c = x[0] === 'code' ? true : !!reach(x[0]);
return { label: x[0] === 'code' ? x[1] : x[1] + (reach(x[0]) ? ' to ' + reach(x[0]).name : ''), pressed: F.how === x[0] ? 'true' : 'false', off: !c, why: c ? '' : noWhy(x[0]), hasWhy: !c, pick: () => { if (c) setF({ how: x[0] }, 'how'); } }; });
const code = st.pgCode, cells = [];
if (code) { let a = 2166136261; const s = code.seed; for (let y = 0; y < 21; y++) for (let x = 0; x < 21; x++) { const fin = (x < 7 && y < 7) || (x > 13 && y < 7) || (x < 7 && y > 13);
const on = fin ? (x % 6 === 0 || y % 6 === 0 || (x % 14 >= 2 && x % 14 <= 4 && y % 14 >= 2 && y % 14 <= 4)) && !((x === 7) || (y === 7) || (x === 13) || (y === 13)) : ((a = Math.imul(a ^ s.charCodeAt((x + y * 21) % s.length) ^ (x * 31 + y), 16777619) >>> 0) & 3) === 0;
if (on) cells.push({ s: 'grid-column:' + (x + 2) + ';grid-row:' + (y + 2) }); } }
const pgPl = { title: li ? 'Send a pay link · ' + li.name + ' · ' + usd(li.amount) : 'Send a pay link', how: lHow, code: !!code, cells, codeAria: li ? 'Pay page code for ' + id + ', ' + li.name.toLowerCase() + ', ' + usd(li.amount) : 'Pay page code',
noCode: !code, label: busy ? 'Sending…' : F.how === 'code' ? 'Show the code' : 'Send the pay link', last: li && links[li.name] ? 'Pay link ' + (links[li.name].how === 'code' ? 'shown as a code' : 'sent by ' + links[li.name].how) + ' by ' + links[li.name].by + ', ' + links[li.name].at : '' };
const linkSend = () => { const f = S().pgF || {}; if (!f.how) { this.pgBad({ how: 'Choose how the pay link goes.' }); return; } if (this.shOffline()) return;
const ln = S().pgLinkFor, x = I[ln]; if (!x) return; if (!payGate(id).payLink) { this.pgBad({}, 'Cancelled by the customer: no invoice and no pay link.'); return; }
this.kitSave(() => this.kitRun(() => { const rec = { how: f.how, by: me.name.split(' ')[0], at: this.pgAt(), amount: x.amount }, all = Object.assign({}, this.pgLinksOf(id), { [ln]: rec });
story(n + '.payLinks', all); const SS = this.state || {}; this.setState({ pgLinks: Object.assign({}, SS.pgLinks, { [id]: all }), shStory: story(), kitBusy: false, shDirty: false });
if (f.how === 'code') { this.setState({ pgCode: { seed: id + ':' + ln + ':' + x.amount } }); return; }
if (f.how === 'text') { const c = reach('text'); try { const a = document.createElement('a'); a.href = 'sms:' + c.phone.replace(/[^\d+]/g, '') + '?body=' + encodeURIComponent(COMPANY.name + ': your pay page for ' + ln.toLowerCase() + ', ' + usd(x.amount) + ', on ' + j.addr + '.'); a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); } catch (e) {} }
this.kitDone('Pay link sent by ' + f.how + ' by ' + rec.by + ', ' + rec.at + ' · ' + ln + ' · ' + usd(x.amount), null, true); })); };
// Commission (D91 to D95): the seller, the Owner and an Admin; a job with a Sales seller and an executed agreement.
const seller = PEOPLE[j.soldBy], isSeller = R === 'sales' && seller && seller.id === me.id;
const comOn = !!seller && seller.role === 'sales' && m.executed && (owner || isSeller), lf = leadFrom(id), rate = COMMISSION.rates[lf.value];
const comLines = comOn ? this.pgComLines(id, m) : [];
const comRows = comLines.map((l) => { const inst = l.inst, rv = !!l.rev, stt = rv ? 'Reversed' : l.state || 'Earned';
if (!owner) return { t: inst + ' · ' + stt + ' · ' + l.words };
const pay = l.payment === null || l.payment === undefined ? '' : (l.payment < 0 ? '−' + usd(-l.payment) : usd(l.payment)) + ' ' + (l.cleared ? (rv ? 'returned ' : 'cleared ') + l.cleared : 'date not entered');
return { t: [inst, pay, l.rate + '%', l.words, stt].filter(Boolean).join(' · ') }; });
const heldRows = owner && comOn ? Object.keys(C).map((k) => C[k]).filter((c) => c.status === 'held' || c.status === 'released').map((c) => ({ t: c.inst + ', ' + usd(c.amount) + ': held by the mortgage company. No line until it clears.' })) : [];
const pgCom = { on: comOn, title: !comOn ? '' : owner ? seller.name + '’s commission on this job' : 'Your commission on this job',
lead: (isSeller ? (lf.value === 'rep' ? 'Lead you found' : 'Company lead') : lf.words) + ' · ' + rate + '% of this job’s profit', owner, seller: isSeller,
leadHref: 'Project-Lead.dc.html#job=' + id, costHref: 'Project-Materials.dc.html#job=' + id + '&tab=costs', rows: comRows, has: comRows.length > 0, none: !comRows.length, held: heldRows, hasHeld: heldRows.length > 0, profit: true, why: 'The amount is unknown.' };
// Work days and the lien line (P-68, P-70); a day the General contractor proposed (D65) waits for the Owner.
const wds = this.kitWorkDays(id), ln = this.kitLien(id), prop0 = m.f[n + '.workDayProposed'], wdm = (st.pgWdM || {})[id];
const prop = prop0 && typeof prop0 === 'object' && prop0.day && !wdm ? prop0 : null;
const pgWd = { rows: wds.map((w, i) => ({ day: w.day, note: w.note, hasNote: !!w.note, struck: !!w.struck, live: !w.struck, fix: owner && !w.struck && id === 'P-1032', fixAria: 'Correct the work day ' + w.day,
fixGo: (e) => this.kitOpen('P-68', e, {}, { kitWork: { job: 'P-1032', fix: i } }) })), none: !wds.length, add: owner && id === 'P-1032',
addGo: (e) => this.kitOpen('P-68', e, {}, { kitWork: { job: 'P-1032', fix: null } }),
unknown: !!ln.unknown, line: ln.unknown ? '' : 'Last day of work ' + (ln.last || 'not recorded') + ' · last material delivery ' + (ln.mat || 'not recorded') + ' · Lien deadline ' + ln.date,
used: ln.unknown ? '' : 'Counted from ' + ln.used + '.', howGo: (e) => this.kitOpen('P-70', e, {}, { kitFor: id }), howX: open === 'P-70' ? 'true' : 'false',
prop: !!prop, propLine: prop ? 'Proposed by ' + (prop.by || 'Jaran') + ', ' + (prop.at || 'Nov 14') + ': ' + prop.day : '', propNote: prop && prop.note ? '“' + prop.note + '”' : '', propHasNote: !!(prop && prop.note), propOwner: owner && !!prop,
propNot: !!prop, accept: () => { if (!prop || this.shOffline()) return; const list = this.kitWorkDays(id).concat([{ day: prop.day, note: 'proposed by ' + (prop.by || 'Jaran') + ', accepted by Carson', struck: false }]);
story(n + '.workdays', list); story(n + '.workDayProposed', false); const SS = this.state || {}; this.setState(Object.assign({ pgWdM: Object.assign({}, SS.pgWdM, { [id]: 'accepted' }), shStory: story() }, id === 'P-1032' ? { kitWorkDays: list } : {}));
const l2 = this.kitLien(id); this.shToast('Work day ' + prop.day + ' accepted. Lien deadline ' + (l2.date || 'unknown') + ', provisional.', null, true); },
ret: (e) => { if (!prop) return; this.kitReasonOpen({ title: 'Return the proposed day', label: 'Why it goes back to Jaran', confirm: 'Return', offAct: 'Returning a work day' }, e, (r, t) => {
story(n + '.workDayReturned', { day: prop.day, reason: t || r, by: 'Carson', at: 'Nov 14' }); story(n + '.workDayProposed', false); const SS = this.state || {}; this.setState({ pgWdM: Object.assign({}, SS.pgWdM, { [id]: 'returned' }), shStory: story() });
this.shToast('Proposed day ' + prop.day + ' returned to Jaran. The lien deadline does not move.', null, true); }); },
off: offline };
// Refund after cancellation (P-1039 on the Agreement walk).
const can = m.f[n + '.cancelled'], refundDue = can ? (typeof can === 'object' && can.refund) || (j.clocks || {}).refundIfCancelledToday || null : null;
const pgRf = { on: full && !!can, owed: usd(M.collected), due: refundDue || 'unknown', restock: (e) => this.kitSetOpen('NOTICE', e, 'Restocking and emergency-repair amounts kept from a refund have no approved rule. The refund owed is the full amount collected until counsel answers.') };
// Waiting entries: with the conflict tweak, an entry from another device that conflicts waits for a correcting entry.
const waitRows = (this.props || {}).conflict && full && m.rows.length ? [{ what: 'Settled · ' + usd(m.rows[0].amount) + ' · ' + String(m.rows[0].inst).toLowerCase() + ' · from Carson’s phone, Nov 14, 10:09 am', why: 'Conflicts with an earlier entry: needs a correcting entry.' }] : [];
// Claim details (insurance jobs): the Owner, Allen on every job, Sales on their own jobs; the General contractor reads the word only.
const ins = j.funding === 'insurance', claimMay = ins && R !== 'gc' && (owner || mine), cl = this.pgClaimOf(id), ne = (x) => (x && String(x).trim() ? String(x).trim() : 'not entered'), papers = this.pgFilesOf(id).filter((f) => f.kind === 'Insurance');
const CF = st.pgClaimF || {}, cField = (k, lb, hint) => ({ k, id: 'pg-cl-' + k, label: lb, hint: hint || '', val: CF[k] !== undefined ? CF[k] : (cl[k] || ''), inp: (e) => this.setState({ pgClaimF: Object.assign({}, S().pgClaimF, { [k]: e && e.target ? e.target.value : '' }), shDirty: true }) });
const pgCl = { on: claimMay, sum: 'Insurer ' + ne(cl.insurer) + ' · claim ' + ne(cl.number) + ' · ' + papers.length + (papers.length === 1 ? ' paper' : ' papers'), x: open === 'PG-CLAIM' ? 'true' : 'false',
fields: [cField('insurer', 'Insurer'), cField('number', 'Claim number'), cField('deductible', 'Deductible, as the customer gave it'), cField('loss', 'Date of loss', 'Like Oct 9, 2026'), cField('adjuster', 'Adjuster’s name'), cField('adjusterPhone', 'Adjuster’s phone')],
payer: CF.payer !== undefined ? CF.payer : (cl.payer || ''), payers: [{ v: '', label: 'not entered' }, { v: 'the insurer', label: 'The insurer' }, { v: 'the homeowner', label: 'The homeowner' }, { v: 'the mortgage company', label: 'The mortgage company' }],
view: [['Insurer', cl.insurer], ['Claim number', cl.number], ['Deductible, as the customer gave it', cl.deductible], ['Who pays', cl.payer], ['Date of loss', cl.loss], ['Adjuster’s name', cl.adjuster], ['Adjuster’s phone', cl.adjusterPhone]].map((r) => ({ k: r[0], v: ne(r[1]) })),
papers: papers.map((f) => ({ name: f.name, line: f.who + ', ' + f.when })), noPapers: !papers.length, paperOn: !offline, ask: !!st.pgPaperAsk };
const funding = j.fundingLine || (j.funding && j.funding !== 'not chosen' ? 'Funding: ' + j.funding : 'Funding: not chosen');
const fixFr = owner && !m.executed, frEmpty = this.kitFrMode(PAGE.file, id) === 'std-empty' && !fixFr;
const out = { pgGc: R === 'gc', pgSales: R === 'sales' || R === 'pm', pgOwnerOn: owner, pgPre: owner && !m.executed, pgFull: full, pgWord: word,
pgGcWord: word === 'Outstanding' ? 'Not paid' : word, pgGcIns: ins, pgGcFund: 'Funding: insurance',
pgSalesAmt: mine && !seeSch ? usd(M.contract) : '', pgSalesYours: R === 'sales', pgSalesSch, pgSalesFund: mine && R !== 'gc', pgOverHref: this.kitFrTabHref('overview', id), pgAgrHref: 'Project-Agreement.dc.html#job=' + id,
pgComAlone: owner && comOn && frEmpty,
pgFunding: funding, pgCl, pgClaimOpen: (e) => this.shOpen('PG-CLAIM', e.currentTarget, { pgClaimF: {}, pgPaperAsk: false }),
pgClaimPayerIn: (e) => this.setState({ pgClaimF: Object.assign({}, S().pgClaimF, { payer: e && e.target ? e.target.value : '' }), shDirty: true }),
pgClaimSave: () => { if (this.shOffline()) return; const f = Object.assign({}, this.pgClaimOf(id), S().pgClaimF || {}, { by: me.name, at: 'Nov 14, ' + NOW.time });
story('claim.' + n, f); this.setState({ pgClaimM: Object.assign({}, S().pgClaimM, { [id]: f }), pgClaimF: {}, shStory: story(), shDirty: false }, () => this.shClose(true)); this.shToast('Claim details saved for ' + id, null, true); },
pgPaperAskGo: () => { if (!S().pgPaperAsk) this.setState({ pgPaperAsk: true }); },
pgPaperAdd: (e) => { const f0 = e && e.target && e.target.files ? e.target.files[0] : null; if (!f0 || this.shOffline()) return;
const list = this.pgFilesOf(id).concat({ name: f0.name, kind: 'Insurance', note: '', who: me.name, whoId: me.id, when: 'Nov 14, ' + NOW.time }); story('files.' + n, list);
this.setState({ pgFilesM: Object.assign({}, S().pgFilesM, { [id]: list }), shStory: story(), pgPaperAsk: false }); this.shToast('Paper added: ' + f0.name, null, true); },
pgSch, pgSchF, pgSumLine, pgWaiver, pgSchOpen: (e) => this.pgSchOpen(e), pgCapOpen: (e) => this.kitSetOpen('MNY7', e, 'The deposit on this job is not checked against a cap.'),
pgPayTitle: 'Record payment · ' + id, pgIvTitle: 'Create invoice · ' + id, pgHoTitle: 'Hand over in person · ' + id, pgClTitle: 'Claim details · ' + id, pgCanPay: full && !!m.sched, pgNoPay: full && !m.sched, pgPayOpen: (e) => this.pgPayOpen(e), pgPayX: open === 'PG-62' ? 'true' : 'false',
pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgAsOf: pn.offline, pgRetry: pn.retry,
pgFiltered: !!label, pgFiltLabel: label, pgFiltCount: shown.length + ' of ' + m.rows.length + ' rows',
pgHowPay: 'How to pay, on every invoice: Pay now (bank or card) through the pay link, or by check to ' + COMPANY.name + '.', pgHowHeldOn: m.I.some((i) => i.held || i.rel), pgHowHeld: 'While the mortgage company holds a payment, its invoice offers no Pay now.', pgPreLine: 'Nothing is owed and nothing can be recorded on ' + id + ' until then.', pgFiltClear: () => this.setState({ pgFilter: '' }),
pgHasRows: shown.length > 0, pgEmpty: m.rows.length === 0, pgFiltNone: !!label && !shown.length && m.rows.length > 0,
pgFiltNoneText: filt === 'payout' ? 'No pay-page payment has cleared, so no rows sit behind Payout.' : filt === 'credited' ? (m.credits.length ? 'Credits are credit memos, not ledger rows. They are listed with the documents.' : 'Credits are credit memos, not ledger rows. None is on file.') : '', pgFiltNoneGen: filt !== 'payout' && filt !== 'credited',
pgRowsList, pgStats, pgF: F, pgIn, pgErr, pgBad: pgBadA, pgMsg: st.pgMsg || '',
pgOptWhat: opts('what', [['settled', 'Settled, money received'], ['pending', 'Pending, not yet cleared'], ['held', 'Held by mortgage company']]),
pgOptInst: opts('inst', (m.sched || []).map((s) => [s.name, s.name])), pgInstHint: instHint,
pgOptPayer: opts('payer', [['Homeowner', 'Homeowner'], ['Insurance company', 'Insurance company'], ['Mortgage company', 'Mortgage company']]),
pgFx, pgFollowSave: () => this.pgFollowSave(), pgRefundSave: () => this.pgRefundSave(), pgPaySave: () => this.pgPaySave(), pgSchSave: () => this.pgSchSave(),
pgHold: offline || busy, pgOffLine: offline && act ? act + ' needs a connection. Nothing was saved.' : '',
pgSaveLabel: busy ? 'Saving…' : 'Save schedule', pgRecLabel: busy ? 'Recording…' : 'Record',
pgStaleLine: 'This changed since you opened it. ' + OWNER + ' edited it at 10:09 am.', pgHandNote: 'Each hand-over starts as a draft Carson approves, then is marked handed. Reminders never go out by themselves.', pgHoNote: 'It is saved as a draft. Carson approves it, then marks it handed once it is in the customer’s hands.', pgWdPropRule: 'A proposed day does not move the lien deadline until Carson accepts it.', pgStaleReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgF: Object.assign({}, this._pgF0 || {}), pgE: {}, pgMsg: '', shDirty: false }),
pgIv, pgInvOpen: (e) => this.pgInvOpen(e, ''), pgInvSave: () => this.pgInvSave(),
pgDocRows, pgDocNone: !pgDocRows.length, pgCr, pgCredSave: () => this.pgCredSave(),
pgHandRows: allHand, pgHandNone: !allHand.length, pgHo, pgHandOpen: (e) => this.pgOpenSheet('PG-67', e, { what: '' }), pgHandSave: () => this.pgHandSave(), pgHoX: open === 'PG-67' ? 'true' : 'false',
pgRm: { title: ri ? 'Payment reminder · ' + ri.name.toLowerCase() : 'Payment reminder' }, pgRemHand: () => remSet('Handed'), pgRemSkip: () => remSet('Skipped'), pgRemLabel: busy ? 'Saving…' : 'Hand over',
pgPl, pgLinkSend: linkSend, pgLinkDone: () => this.shClose(true),
pgCom, pgWd, pgRf, pgWait: waitRows, pgWaitNone: !waitRows.length, pgWaitSome: waitRows.length > 0 };
// The Owner on a job not executed yet sees the page's "Nothing is owed" line, not the frame's first-use panel (the kit renders paid jobs itself).
if (fixFr) Object.assign(out, { kitFrFull: true, kitFrEmpty: false });
return out;
}
// pgRemText: the reminder the Owner reviews; it never goes out by itself.
pgRemText(m, i) { return 'Hello ' + String(m.j.customer || '').split(' ')[0] + ', this is a reminder from ' + COMPANY.name + ' that the ' + i.name.toLowerCase() + ' payment of ' + usd(i.asks) + ' on ' + m.j.addr + ' was invoiced on ' + i.inv + '. Thank you.'; }

// PAGE:LOGIC end
}
Component.page = PAGE;

return Component;
}
