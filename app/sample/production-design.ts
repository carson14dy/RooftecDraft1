// The sample build's Project production board (A36b, PR 4). The design's own logic for the pinned Project-Production.dc.html, relocated here from app/ui/legacy/Project-Production.logic.ts when
// the live page's logic was rewritten (tools/port REWRITTEN: the port writes no legacy file for this board any more). It is hand-owned from here: the live page (app/pages/project/production/)
// shares nothing with it, and the sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import
// the design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  story, word, NOW, role, person, JOBS, STORY_TIMES, PEOPLE,
  permit, CITY_DATA, moneyNow, moneyDocs, own, contractNow, usd, may,
  panel, READINESS_NOTES, READINESS, ledgerRows, OPEN_JOBS,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Project-Production.dc.html', title: 'Project production', nav: 'pipeline', frame: 'project', tab: 'production', defaultJob: 'P-1036', area: null };
// PAGE end

export function sampleProduction(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's name is the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Project production (B14a pass A, B14b pass B) on P-1036: the finding line, the eight readiness lines with sign-off (P-82) and history,
// Change orders (lineage, P-83, the change-order card with P-84 / P-41 / P-85 / P-86, impact tiles, the hidden-condition banner and quick entry),
// Crew and work order (P-87, P-80, P-81, P-96, P-97), Schedule (P-78, P-76), Work days (D65), Permit (P-77 with the City lookup, Check all
// open permits) and Site review (P-79). P-1039 and P-1032 show their 6.3a lines, their permit, the P-1039 crew, the P-1032 work days and a hidden condition.
// Story keys: 1036.sched { added, st }, <n>.permits (records after the registry's), <n>.crew, 1036.workOrders (v2 also 1036.workOrderV2),
// 1036.woDecisions, 1036.signoffs and 1036.readinessSigned, 1036.changeOrders (versions after v3), 1036.coFacts { <v>: { approved, until,
// price, signed, applied, superseded } } (v3 also writes 1036.changeOrderAccepted; the kit writes 1036.changeOrderApproved, 1036.validUntil and
// 1036.v<v>.returned), <n>.workDayProposed { day, by, at, note }, files.<n> (the B03b row shape).
pageState() { return { pgF: {}, pgE: {}, pgMsg: '', pgFocus: '', pgFacts: {}, pgRefuse: '', pgEnt: '', pgCityLine: false, pgCa: null }; }
pgFactsNow() { return Object.assign({}, (this.state || {}).pgFacts || {}, story()); }
// The readiness lines in the reader's language (name, state word, fact, checked-against line).
pgLinesWord(L) { const l = this.shLang(), f = story(), w = (t) => (t ? word(t, l, f) : t); return L.map((x) => Object.assign({}, x, { name: w(x.name), word: w(x.word), fact: w(x.fact), meta: w(x.meta) })); }
// Several facts at once; the state mirror keeps the page right when browser storage is blocked.
pgPut(o) { Object.keys(o).forEach((k) => story(k, o[k])); this.setState({ shStory: story(), pgFacts: Object.assign({}, (this.state || {}).pgFacts, o) }); }
pgStamp() { return NOW.short + ', ' + NOW.time; }
pgJob() { const st = this.state || {}; return st.kitJob || PAGE.defaultJob; }
// Readiness sign-off (delta 3.2, D17): the Owner and the Project manager; Sales with the grant; the General contractor on a job assigned to him.
pgMay(who, job) { const R = role(who), f = this.pgFactsNow(); if (R === 'owner' || R === 'pm') return true; if (R === 'gc') return this.pgCrew(f, job || this.pgJob()).who === person(who).id; return !!f['grant.' + person(who).id + '.signReadiness']; }
pgIns0() { return 'Wed Nov 18, 7:00 am to 5:00 pm'; }
// The assigned crew per job: <n>.crew, else the registry's crew.
pgCrew(f, job) { const c = f[job.slice(2) + '.crew']; return c && typeof c === 'object' ? c : { who: (JOBS[job] || {}).crew || null }; }
// Schedule entries: the registry's install and delivery, moved by P-76 (1036.rescheduled), plus entries added here; status per entry.
pgEntries(f) {
const sc = f['1036.sched'] || {}, ss = sc.st || {}, rs = f['1036.rescheduled'], moved = {};
if (rs && typeof rs === 'object' && rs.line) rs.line.split(' · ').forEach((seg) => { const m = seg.match(/^(Install|Delivery) (.*?)(, tentative)?$/); if (m) moved[m[1].toLowerCase()] = m[2]; });
const base = [{ id: 'install', kind: 'Install', when: this.pgIns0(), base: true }, { id: 'delivery', kind: 'Delivery', when: 'Wed Nov 18, 7:00 am', where: 'driveway', base: true }];
return base.map((e) => Object.assign(e, moved[e.id] ? { when: moved[e.id], moved: rs } : {})).concat(sc.added || []).map((e) => {
const s = ss[e.id] || {}, store = e.id === 'delivery' && !s.confirmedFor && f['1036.deliveryConfirmed'] && e.when === 'Wed Nov 18, 7:00 am';
const status = s.cancelled ? 'cancelled' : (s.confirmedFor === e.when || store) ? 'confirmed' : 'tentative';
return Object.assign({}, e, { status, s, how: store ? STORY_TIMES['1036.deliveryConfirmed'] : s.confirmedFor === e.when ? s.how : '' });
});
}
pgWos(f) { return [{ v: 1, basedOn: 'contract v2', published: 'Thu Nov 12, 2:30 pm', by: '' + OWNER + '', scope: this.pgScope1(), dates: 'Install Wed Nov 18, 7:00 am to 5:00 pm; dumpster swap 1:00 pm', notes: JOBS['P-1036'].notes.join(' ') }].concat(Array.isArray(f['1036.workOrders']) ? f['1036.workOrders'] : []); }
pgScope1() { return ['Tear off and replace 28.00 squares: Main north 9.80 at 5.00/12, Main south 9.80 at 5.00/12, Rear addition 5.60 at 4.00/12, Attached garage 2.80 at 5.00/12',
'Architectural shingle, Charcoal', 'Two skylight flashing kits', '6 box vents']; }
pgDec(f, v) {
if (v === 1) return { st: 'accepted', text: 'Accepted by Jaran, Thu Nov 12, 3:02 pm' };
const d = (f['1036.woDecisions'] || {})[v];
if (d) return { st: d.state, text: (d.state === 'accepted' ? 'Accepted' : 'Declined: ' + d.note) + ' · Recorded ' + d.at + ' by ' + (d.by || PEOPLE.carson.name) + ' on behalf of Jaran' };
const a = f['1036.workOrderAccepted'], x = f['1036.workOrderDeclined'];
if (a) return { st: 'accepted', text: typeof a === 'string' ? a : STORY_TIMES['1036.workOrderAccepted'] };
if (x) return { st: 'declined', text: 'Declined: ' + (typeof x === 'string' ? x : 'no reason on file') };
return { st: 'none', text: 'Jaran: no answer yet' };
}

// ---- Permit (D83, D84, D86, D102, D103, D106). The registry's record first, then the records saved here (<n>.permits), newest last.
pgPermitList(f, job) {
const p = permit(job), s = f[job.slice(2) + '.permits'], nn = (x) => (x === null || x === undefined ? null : x);
const base = p ? [{ req: p.required, status: p.status || '', authority: p.authority || '', number: p.number || '', fee: nn(p.fee), cardFee: nn(p.cardFee), applied: p.applied || '', issued: p.issued || '',
finaled: '', posted: p.posted || '', postedPhoto: !!p.postedPhoto, inspections: (p.inspections || []).slice(), reason: '', by: p.by || '', at: '', base: true }] : [];
return base.concat(Array.isArray(s) ? s : []);
}
pgPermitOrder() { return ['Drafted', 'Applied', 'Pulled', 'Posted', 'Inspection scheduled', 'Completed']; }
pgPermitSub(s) { return { Drafted: 'not applied for yet', Pulled: 'issued by the City', Posted: 'card in the window', Completed: 'final inspection passed' }[s] || ''; }
pgPulled(p) { return !!p && p.req === 'Yes' && this.pgPermitOrder().indexOf(p.status) >= 2; }
pgHoldText(job) { const J = JOBS[job] || {}, h = (J.agreement || {}).holdReleased; return h ? 'Hold: released ' + h.replace(/^by Owner override /, '') + '.' : J.clocks ? 'Hold: ' + J.clocks.hold + '.' : ''; }
// The City lookup: the stored copy (as of CITY_DATA.asOf) first, then the City. Values come from the job's registry record; no other permit is drawn.
pgLookup(job, typed) {
const p = permit(job) || {}, city = CITY_DATA, num = String(typed || '').trim(), first = p.applied || p.issued || '', d0 = this.kitDay(city.asOf), d1 = first ? this.kitDay(first) : null;
if (num && num !== (p.number || '')) return { mismatch: true, number: num, src: 'Checked the stored copy, then the City.' };
const cs = { Applied: 'Applied', Pulled: 'Issued', Posted: 'Issued', 'Inspection scheduled': 'Issued', Completed: 'Finaled' }[p.status];
if (!cs) return { none: true, src: 'Checked the stored copy, then the City.' };
const stored = !!(d1 && d0 && d1 <= d0);
return { src: stored ? 'From the stored City data, as of ' + city.asOf : 'Checked the stored copy, then the City. From the City, today', asOf: 'City data as of ' + (stored ? city.asOf : NOW.short),
number: p.number || '', status: cs, ours: cs === 'Applied' ? 'Applied' : cs === 'Issued' ? 'Pulled' : 'Completed', applied: p.applied || '', issued: p.issued || '', finaled: '' };
}
// What a lookup would change on the current record: a later status, or a number or date the record does not hold.
pgLookChanges(cur, r) {
const o = this.pgPermitOrder(), out = [];
if (!cur || !r || r.none || r.mismatch) return out;
if (o.indexOf(r.ours) > o.indexOf(cur.status) || cur.req !== 'Yes') out.push({ k: 'status', t: 'Status: ' + (cur.req === 'Yes' ? cur.status : 'required ' + cur.req) + ' → ' + r.ours });
[['number', 'Number'], ['applied', 'Applied'], ['issued', 'Issued'], ['finaled', 'Finaled']].forEach(([k, n]) => { if (r[k] && r[k] !== cur[k]) out.push({ k, t: n + ': ' + (cur[k] || 'not entered') + ' → ' + r[k] }); });
return out;
}
pgUseCity(job, r, who) {
const f = this.pgFactsNow(), pl = this.pgPermitList(f, job), cur = pl[pl.length - 1] || {}, o = this.pgPermitOrder(), me = person(who);
const rec = Object.assign({}, cur, { req: 'Yes', status: o.indexOf(r.ours) > o.indexOf(cur.status) ? r.ours : cur.status || r.ours, number: r.number || cur.number, applied: r.applied || cur.applied, issued: r.issued || cur.issued,
finaled: r.finaled || cur.finaled, fromCity: NOW.short, confirmedBy: me.name, by: me.name, at: this.pgStamp(), base: false });
const key = job.slice(2) + '.permits', s = f[key];
return { [key]: (Array.isArray(s) ? s : []).concat(rec) };
}

// ---- Change orders. v3 is the registry's; versions after it live in 1036.changeOrders. Money in dollars; null is unknown.
pgCoAll(f) {
const C = JOBS['P-1036'].changeOrder, extra = Array.isArray(f['1036.changeOrders']) ? f['1036.changeOrders'] : [];
return [{ v: C.v, amends: C.amends, base: JOBS['P-1036'].contract, by: C.by, byId: 'gabe', byRole: 'sales', at: C.prepared, kind: '', reason: C.reason, mid: '', lines: C.lines.map((l) => ({ t: l.t, amount: l.amount })), sent: 'sent' }].concat(extra);
}
pgCoFact(f, v) { const F = (f['1036.coFacts'] || {})[v] || {}; return v === 3 ? Object.assign({}, F, { approved: f['1036.changeOrderApproved'] || F.approved, until: f['1036.validUntil'] || F.until }) : F; }
pgCoLines(f, c) { const p = this.pgCoFact(f, c.v).price; return c.lines.map((l, i) => Object.assign({}, l, p ? { amount: p[i] } : {})); }
// Change, state and the contract in force come from the shared reader contractNow('P-1036') (Item 20): { v, amount, final, cos }, each cos
// entry { v, change, state }. An unknown change is unknown, never $0.
pgCoOpenStates() { return ['draft', 'sent', 'pricing', 'approved', 'signed']; }
// Why Apply is not open yet, one line each (B14b card, delta row 3).
pgCoBlocks(f, c, cur) {
// D113.10: every change order is a practice copy, so the first line always stands and Apply stays off.
const x = this.pgCoFact(f, c.v), ch = (cur.cos.find((o) => o.v === c.v) || { change: null }).change, J = JOBS['P-1036'], fin = J.schedule[2], nf = ch === null || cur.final === null ? null : cur.final + ch, out = ['Practice copy: it changes nothing until a real change order is allowed.'];
if (!x.approved) out.push('Carson approves it first.');
if (!x.signed) out.push('Upload the signed form first.');
if (!x.until) out.push('The change order has no valid-until date. It is set when a version is approved.');
if (c.amends !== cur.v) out.push('Another change was accepted meanwhile. Reload.');
const fi = (moneyNow('P-1036') || { inst: [] }).inst.find((i) => i.name === 'Final');
if ((/invoiced|settled/.test(fin.state || '') && fin.state !== 'not invoiced') || (fi && (fi.invoiced || fi.paid))) out.push('The final installment is already invoiced.');
if (J.credits || moneyDocs('P-1036').some((d) => d.kind === 'Credit memo')) out.push('A credit memo exists on this agreement.');
if (nf !== null && nf <= 0) out.push('The new final would not be above $0.00.');
if (nf !== null && nf < (fin.paid || 0)) out.push('The new final would be below what is already paid on it.');
return out;
}
pgCoMayPrep(who) { const R = role(who); return R === 'owner' || R === 'gc' || R === 'pm' || (R === 'sales' && own('P-1036', who)); }
pgCoOpen(e, F) {
const st = this.state || {}, who = st.shWho, R = role(who);
if (!this.pgCoMayPrep(who)) { this.setState({ pgRefuse: 'Change orders on this job are prepared by Carson, the Project manager, the General contractor or the job’s seller.', pgFocus: 'pg-refuse' }); return; }
const blank = { t: '', amount: '', qty: '', cost: '' };
this.pgOpenSheet('PG-83', e, Object.assign({ kind: '', reason: '', mid: '', lines: [Object.assign({}, blank)], photos: null, fromHc: false, again: 0 }, F || {}));
}
pgNum(v) { const t = String(v === null || v === undefined ? '' : v).replace(/[$,\s+]/g, '').replace('−', '-'); return t === '' || !/^-?\d*\.?\d+$/.test(t) ? null : Number(t); }
pgCoSave() {
const st = this.state || {}, F = st.pgF || {}, who = st.shWho, R = role(who), me = person(who), gc = R === 'gc';
if (this.shOffline() || !this.pgCoMayPrep(who)) return;
const lines = (F.lines || []).map((l) => ({ t: String(l.t || '').trim(), amount: this.pgNum(l.amount), qty: this.pgNum(l.qty), cost: this.pgNum(l.cost), raw: l })).filter((l) => l.t || String(l.raw.amount || l.raw.qty || l.raw.cost || '').trim());
const E = { kind: F.kind ? '' : 'Choose the kind.', reason: String(F.reason || '').trim() ? '' : 'Say why the job changes.', mid: F.mid ? '' : 'Say whether the install has started.' };
let lineErr = '', at = -1;
if (!lines.length) { lineErr = 'Enter at least one change line.'; at = 0; }
lines.forEach((l, i) => { if (lineErr) return; const n = 'Line ' + (i + 1) + ': ';
if (!l.t) { lineErr = n + 'say what changes.'; at = i; }
else if (gc && !(l.qty > 0)) { lineErr = n + 'enter the quantity, like 42.'; at = i; }
else if (gc && String(l.raw.cost || '').trim() && l.cost === null) { lineErr = n + 'enter the cost as a number, like 120.00.'; at = i; }
else if (!gc && l.amount === null) { lineErr = n + 'enter the amount, like 450.00 or -180.00.'; at = i; } });
const cur = contractNow('P-1036'), ch = gc || lineErr ? null : Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100;
if (!lineErr && ch !== null && cur.amount !== null && cur.amount + ch <= 0) { lineErr = 'The new contract would not be above $0.00.'; at = 0; }
const keys = Object.keys(E).filter((k) => E[k]);
if (keys.length || lineErr) { this.setState({ pgE: Object.assign(E, { lines: lineErr }), pgMsg: keys.length + (lineErr ? 1 : 0) > 1 ? 'Fix the ' + (keys.length + (lineErr ? 1 : 0)) + ' marked fields. Nothing was recorded.' : '', pgFocus: keys.length ? 'pg-f-' + keys[0] : 'pg-f-l' + at + (gc ? (lineErr.indexOf('quantity') > 0 ? 'q' : lineErr.indexOf('cost') > 0 ? 'c' : 't') : lineErr.indexOf('amount') > 0 ? 'a' : 't') }); return; }
this.pgSave(() => {
const f = this.pgFactsNow(), all = this.pgCoAll(f), v = all[all.length - 1].v + 1, c0 = contractNow('P-1036'), extra = Array.isArray(f['1036.changeOrders']) ? f['1036.changeOrders'] : [];
const rec = { v, amends: c0.v, base: c0.amount, by: me.name, byId: me.id, byRole: R, at: this.pgStamp(), kind: F.kind, reason: String(F.reason).trim().slice(0, 1000), mid: F.mid,
lines: lines.map((l) => (gc ? { t: l.t, qty: l.qty, cost: l.cost, amount: null } : { t: l.t, amount: l.amount })), sent: R === 'owner' ? 'draft' : gc ? 'pricing' : 'sent', photos: F.photos || null, fromHc: !!F.fromHc };
const o = { '1036.changeOrders': extra.concat(rec) };
if (F.again) { const cf = Object.assign({}, f['1036.coFacts'] || {}); cf[F.again] = Object.assign({}, cf[F.again], { superseded: v }); o['1036.coFacts'] = cf; }
if (R !== 'owner') o['notice.co.1036-v' + v] = { text: 'Change order v' + v + ' for P-1036 needs ' + (gc ? 'pricing and approval' : 'your approval'), where: 'Production', href: 'Project-Production.dc.html#job=P-1036&s=changes' };
this.pgPut(o);
this.kitDone(R === 'owner' ? 'Change order v' + v + ' prepared. Approve it next.' : gc ? 'Change order v' + v + ' sent for pricing and approval.' : 'Change order v' + v + ' sent to Carson for approval.', null, true); });
}
pgPriceSave() {
const st = this.state || {}, F = st.pgF || {}, v = F.v;
if (this.shOffline() || role(st.shWho) !== 'owner') return;
const am = (F.prices || []).map((x) => this.pgNum(x)), i = am.findIndex((x) => x === null);
if (i >= 0) { this.setState({ pgE: { prices: 'Line ' + (i + 1) + ': enter the customer price, like 120.00.' }, pgMsg: '', pgFocus: 'pg-f-p' + i }); return; }
this.pgSave(() => { const f = this.pgFactsNow(), cf = Object.assign({}, f['1036.coFacts'] || {}); cf[v] = Object.assign({}, cf[v], { price: am, pricedBy: person(st.shWho).name, pricedAt: this.pgStamp() });
this.pgPut({ '1036.coFacts': cf }); this.kitDone('Customer price set on change order v' + v + '. Approve it next.', null, true); });
}
pgSignedSave() {
const st = this.state || {}, F = st.pgF || {}, v = F.v;
if (this.shOffline() || role(st.shWho) !== 'owner') return;
if (this.pgBad({ file: F.file ? '' : 'Choose the signed form.', how: F.how ? '' : 'Choose how it came back.' })) return;
this.pgSave(() => { const f = this.pgFactsNow(), cf = Object.assign({}, f['1036.coFacts'] || {}); cf[v] = Object.assign({}, cf[v], { signed: { file: F.file, how: F.how, by: person(st.shWho).name, at: this.pgStamp() } });
this.pgPut({ '1036.coFacts': cf }); this.kitDone('Signed form recorded for change order v' + v, null, true); });
}
pgApplySave() {
const st = this.state || {}, v = (st.pgF || {}).v, f = this.pgFactsNow(), c = this.pgCoAll(f).find((x) => x.v === v), cur = contractNow('P-1036');
if (!c || this.shOffline() || role(st.shWho) !== 'owner' || this.pgCoBlocks(f, c, cur).length) return;
this.kitSave(() => this.kitRun(() => { const f2 = this.pgFactsNow(), cf = Object.assign({}, f2['1036.coFacts'] || {}), by = person(st.shWho).name, at = this.pgStamp();
cf[v] = Object.assign({}, cf[v], { applied: { by, at, seq: Date.now() } });
const o = { '1036.coFacts': cf }; if (v === 3) o['1036.changeOrderAccepted'] = 'Applied by ' + by + ', ' + at;
this.pgPut(o); const n = contractNow('P-1036');
this.kitDone('Change order v' + v + ' applied. Contract v' + n.v + ' is ' + usd(n.amount) + '; the final installment is ' + usd(n.final) + '.', null, true); }));
}
pgHcSave() {
const st = this.state || {}, F = st.pgF || {}, R = role(st.shWho), n = String(F.n || '').trim();
if (this.shOffline() || (R !== 'owner' && R !== 'gc')) return;
if (this.pgBad({ what: F.what ? '' : 'Choose what was found.', other: F.what === 'Other' && !String(F.other || '').trim() ? 'Say what it is.' : '', n: /^\d+$/.test(n) && Number(n) > 0 ? '' : 'Enter how many sheets, as a whole number like 2.', where: F.where ? '' : 'Choose where.' })) return;
this.pgSave(() => { const rec = { what: F.what === 'Other' ? String(F.other).trim() : F.what, n: Number(n), where: F.where, photos: 0, by: person(st.shWho).name };
this.pgPut({ '1036.hiddenCondition': rec }); this.kitDone('Recorded: ' + rec.n + (rec.n === 1 ? ' sheet' : ' sheets') + ', ' + rec.where, null, true); });
}

// The eight lines for P-1036 as they stand now. key is the same for every role; it is what a sign-off is compared with.
pgLines1036(f, R) {
const J = JOBS['P-1036'], ents = this.pgEntries(f), ins = ents.find((e) => e.kind === 'Install' && e.status !== 'cancelled'), del = ents.find((e) => e.id === 'delivery');
const dl = this.kitDelivLines('P-1036'), open = dl.filter((l) => l.open > 0), got = dl.some((l) => l.got > 0), sh = dl[0];
const wos = this.pgWos(f), wo = wos[wos.length - 1], dec = this.pgDec(f, wo.v), crew = this.pgCrew(f, 'P-1036'), cur = contractNow('P-1036'), curTxt = 'contract v' + cur.v;
const pl = this.pgPermitList(f, 'P-1036'), p = pl[pl.length - 1], rv = f['1036.siteReview'], rvFor = f['1036.siteReviewFor'] || this.pgIns0(), rs = f['1036.rescheduled'];
const L = [];
L.push({ name: 'Agreement', st: 'ready', fact: 'executed Fri Oct 30, signed returns on record', who: 'Executed by ' + OWNER + ', Fri Oct 30, 3:30 pm' });
L.push({ name: 'Pre-start payment', st: 'ready', fact: R === 'owner' ? 'deposit settled Fri Nov 13 · ' + usd(J.schedule[0].amount) : 'Paid', key: 'paid', who: R === 'owner' ? 'Recorded Fri Nov 13, 5:10 pm by ' + OWNER + '' : '' });
const dWhen = del && del.status !== 'cancelled' ? 'delivery ' + del.when + ', ' + del.status : 'delivery entry cancelled';
L.push(!open.length ? { name: 'Materials', st: 'ready', fact: 'all 9 lines delivered', who: 'Delivery recorded' }
: !got ? { name: 'Materials', st: 'not', fact: sh.qty + ' bundles and ' + (dl.length - 1) + ' other lines ordered, none delivered; ' + dWhen, who: 'Ordered by Jaran, Thu Nov 12; acknowledged Fri Nov 13', cause: 'nothing delivered yet' }
: { name: 'Materials', st: 'not', fact: (dl.length - open.length) + ' of ' + dl.length + ' lines delivered in full; open: ' + open.map((l) => l.name + ', ' + l.got + ' of ' + l.qty).join('; ') + (f['1036.short4'] ? '; 4 bundles marked short' : ''), who: 'Delivery recorded', cause: 'delivery recorded in part' });
// Line 4 (D84, D111): Ready only when the hold is released and the permit is Pulled or further, or recorded No with its reason.
const hold = this.pgHoldText('P-1036'), pBy = p && p.by ? 'Recorded ' + (p.at ? p.at + ' ' : '') + 'by ' + p.by : '';
L.push(!p || p.req === 'Unknown' ? { name: 'Permits and holds', st: 'unk', fact: 'Permit required: unknown. Unknown is not the same as no permit. ' + hold, who: pBy, cause: 'permit required is unknown' }
: p.req === 'No' ? { name: 'Permits and holds', st: 'ready', fact: 'permit recorded as not needed: ' + p.reason + '. ' + hold, who: pBy }
: this.pgPulled(p) ? { name: 'Permits and holds', st: 'ready', fact: 'permit issued ' + (p.issued || '(issue date not entered)') + (p.number ? ', No. ' + p.number : '') + '. ' + hold, who: pBy }
: p.status === 'Applied' ? { name: 'Permits and holds', st: 'not', fact: 'Permit applied ' + (p.applied || '(date not entered)') + '. Not issued yet. ' + hold, who: pBy, cause: 'permit not issued yet' }
: { name: 'Permits and holds', st: 'not', fact: 'permit not applied for yet. ' + hold, who: pBy, cause: 'permit not applied for yet' });
L.push(!crew.who ? { name: 'Crew', st: 'not', fact: 'no crew assigned', who: crew.at ? 'Assignment ended by ' + (crew.by || '' + OWNER + '') + ', ' + crew.at : '', cause: 'crew assignment ended' }
: wo.basedOn !== curTxt ? { name: 'Crew', st: 'not', fact: 'work order v' + (wo.v + 1) + ' needed; the contract changed to v' + cur.v, who: 'Change order v' + cur.v + ' applied', cause: 'work order v' + (wo.v + 1) + ' needed' }
: dec.st === 'accepted' ? { name: 'Crew', st: 'ready', fact: 'work order v' + wo.v + ' published ' + wo.published + '; ' + dec.text.charAt(0).toLowerCase() + dec.text.slice(1), who: 'Published by ' + wo.by }
: dec.st === 'declined' ? { name: 'Crew', st: 'not', fact: 'work order v' + wo.v + ' ' + dec.text.charAt(0).toLowerCase() + dec.text.slice(1), who: 'Published by ' + wo.by + ', ' + wo.published, cause: 'Jaran declined work order v' + wo.v }
: { name: 'Crew', st: 'not', fact: 'work order v' + wo.v + ' published ' + wo.published + '; Jaran: no answer yet', who: 'Published by ' + wo.by, cause: 'work order v' + wo.v + ' published; Jaran answers again' });
L.push(crew.who ? { name: 'Crew documents', st: 'ready', fact: 'insurance certificate through Mar 31, 2027; W-9 on file', who: 'Crew record: Jaran' }
: { name: 'Crew documents', st: 'unk', fact: 'no crew assigned, so nothing to check', who: '', cause: 'no crew assigned' });
const mv = rs && typeof rs === 'object' && ins && ins.moved ? ' · moved: ' + rs.reason + (rs.note ? ', ' + rs.note : '') : '';
L.push(!ins ? { name: 'Schedule', st: 'not', fact: 'no install entry; the install entry was cancelled', who: '', cause: 'install entry cancelled' }
: ins.status === 'confirmed' ? { name: 'Schedule', st: 'ready', fact: 'install ' + ins.when + ' confirmed with Chris Jensen: ' + ins.how, who: 'Confirmed by ' + ins.s.by + ', ' + ins.s.at }
: { name: 'Schedule', st: 'not', fact: 'install ' + ins.when + ' is tentative' + mv, who: '', cause: ins.moved ? 'install moved to ' + ins.when.split(',')[0] + ' (' + rs.reason + ')' : 'install is tentative' });
const rvOk = rv && typeof rv === 'object' && ins && rvFor === ins.when;
L.push(!ins ? { name: 'Site, weather and safety', st: 'not', fact: 'no install entry to review', who: '', cause: 'install entry cancelled' }
: rvOk && rv.weather && rv.site ? { name: 'Site, weather and safety', st: 'ready', fact: 'weather OK, site OK' + (rv.note ? '; safety note: ' + rv.note : ''), who: 'Reviewed by ' + rv.by + ', ' + NOW.short + ', ' + rv.at }
: rvOk ? { name: 'Site, weather and safety', st: 'not', fact: (rv.weather ? 'weather OK' : 'weather not OK') + ', ' + (rv.site ? 'site OK' : 'site not OK') + ': ' + rv.note, who: 'Reviewed by ' + rv.by + ', ' + NOW.short + ', ' + rv.at, cause: 'the site review found a problem' }
: rv && typeof rv === 'object' ? { name: 'Site, weather and safety', st: 'not', fact: 'the reschedule cleared the review' + (rs && rs.reason ? ' (' + rs.reason + ')' : '') + '; review the new install date', who: '', cause: 'the reschedule cleared the site review' }
: { name: 'Site, weather and safety', st: 'not', fact: 'no review on this install date; dumpster spot not set', who: '', cause: 'no site review' });
return { L: L.map((l, i) => Object.assign(l, { n: i + 1, key: l.key || l.st + '|' + l.fact })), ents, ins, del, wos, wo, dec, crew, pl, p, cur, curTxt, rv: rvOk ? rv : null, rvGone: !rvOk && rv && typeof rv === 'object' };
}
// Hidden condition on any job (crew phone, Measure or the entry here): story <n>.hiddenCondition { what, n, where, photos, by }.
pgHcOf(f, job, gc) {
const hc = f[job.slice(2) + '.hiddenCondition'], on = !!hc && typeof hc === 'object', n = on ? Number(hc.n) || 0 : 0, ph = on ? Number(hc.photos) || 0 : 0;
const what = on ? (n === 1 ? '1 sheet' : n + ' sheets') + ' of ' + String(hc.what || '').toLowerCase() + ', ' + hc.where : '';
return { hc, on, n, ph, what, text: on ? (gc ? 'Scope change: ' + what + '.' : hc.by + ' recorded ' + what + ' with ' + (ph === 1 ? '1 photo' : ph + ' photos') + '. Hidden-condition prices are unknown (PRC-10), so this needs a change order.') : '' };
}
pgSigns(f) { const l = f['1036.signoffs']; return Array.isArray(l) ? l : []; }
pgOpenSheet(pop, e, F, extra) {
const t = e && e.currentTarget ? e.currentTarget : (e && e.nodeType ? e : null);
this._pgF0 = JSON.parse(JSON.stringify(F || {}));
this.shOpen(pop, t, Object.assign({ pgF: JSON.parse(JSON.stringify(F || {})), pgE: {}, pgMsg: '', pgCityLine: false, kitBusy: false, kitStale: false, kitStaleOk: false }, extra || {}));
}
pgBad(errs, msg) {
const keys = Object.keys(errs).filter((k) => errs[k]);
if (!keys.length) return false;
this.setState({ pgE: errs, pgMsg: msg || (keys.length > 1 ? 'Fix the ' + keys.length + ' marked fields. Nothing was recorded.' : ''), pgFocus: msg ? 'pg-msg' : 'pg-f-' + keys[0] });
return true;
}
pgHasMoney(F) { return ['scope', 'dates', 'notes'].some((k) => String(F[k] || '').indexOf('$') >= 0); }
pgSave(fn) { if (this.shOffline()) return; this.kitSave(() => this.kitRun(fn)); }
pgSignOpen(e) {
const st = this.state || {}, f = this.pgFactsNow(), job = this.pgJob(), m = this.pgLines1036(f, role(st.shWho)), k = m.L.filter((l) => l.st !== 'ready').length;
if (!this.shPanel().ready) { this.setState({ pgRefuse: 'The readiness lines are not shown right now, so sign-off is not open.', pgFocus: 'pg-refuse' }); return; }
if (!this.pgMay(st.shWho, job)) { this.setState({ pgRefuse: role(st.shWho) === 'gc' ? 'This job is not assigned to you.' : 'Carson signs off readiness. A sign-off by Sales needs the grant “May sign readiness”.', pgFocus: 'pg-refuse' }); return; }
if (job !== 'P-1036') { this.setState({ pgRefuse: job === 'P-1032' ? 'This job is already signed off.' : 'Sign-off opens once all eight lines are Ready.', pgFocus: 'pg-refuse' }); return; }
const sg = this.pgSigns(f), last = sg[sg.length - 1];
if (last && last.snap === m.L.map((l) => l.key).join('#')) { this.setState({ pgRefuse: 'Already signed off by ' + last.by + ', ' + last.at + '. A change to any line asks for a new sign-off.', pgFocus: 'pg-refuse' }); return; }
if (k) { this.setState({ pgRefuse: 'Sign-off opens once all eight lines are Ready. ' + (k === 1 ? '1 line is' : k + ' lines are') + ' not ready.', pgFocus: 'pg-refuse' }); return; }
this._pgSnap = m.L.map((l) => l.key).join('#');
this.pgOpenSheet('PG-82', e, {});
}
pgOpen(id) {
if (this.pgJob() !== 'P-1036') return;
if (id === 'signoff') this.pgSignOpen({ currentTarget: this.shEl('pg-sign-b') });
if (id === 'change') this.pgCoOpen({ currentTarget: this.shEl('pg-co-prep') });
}
pgReset() { this.setState({ pgRefuse: '' }); }
pgSiteReview() { const f = this.pgFactsNow(), m = this.pgLines1036(f, 'owner'); if (m.ins) this.pgPut({ '1036.siteReviewFor': m.ins.when }); }
pgUpdate(p) {
const st = this.state || {};
if (st.pgFocus && st.pgFocus !== p.pgFocus) { setTimeout(() => { const el = this.shEl((this.state || {}).pgFocus); if (el) el.focus(); this.setState({ pgFocus: '' }); }, 0); }
if (st.kitJob !== p.kitJob && st.pgRefuse) this.setState({ pgRefuse: '' });
}
// Counts only while the lines show: loading, unavailable and first use make no count claim (unknown is never a number).
pageVals() {
const r = this.pgVals0(), pn = this.shPanel();
if (pn.ready) return Object.assign(r, { pgCountOn: true });
const t = pn.loading ? ['Readiness is loading.', 'Sign-off waits for the lines to load.'] : pn.unavailable ? ['Readiness cannot be shown right now.', 'Sign-off waits until the lines can be shown.'] : ['Readiness has not started.', 'Sign-off opens once the agreement is executed.'];
return Object.assign(r, { pgCountOn: false, pgFind: t[0], pgFindCls: 'pg-find', pgSignOff: true, pgSignWhy: t[1] });
}
pgVals0() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, R = role(who), owner = R === 'owner', sales = R === 'sales', gc = R === 'gc', me = person(who);
const job = this.pgJob(), f = this.pgFactsNow(), pn = this.shPanel(), offline = this.shOffline(), F = st.pgF || {}, E = st.pgE || {}, busy = !!st.kitBusy;
const signer = this.pgMay(who, job), notMine = gc && !signer, grant = sales && signer, link = (area) => may(who, area) !== 'none';
const am = may(who, 'amounts'), seeAmt = am === 'do' || am === 'read' || (am === 'own' && own(job, who)), seeCost = may(who, 'cost') !== 'none' || (sales && !!f['grant.' + me.id + '.seesCosts']);
const tabHref = (file) => file + '#job=' + job, chips = {};
const pill = (s) => ({ ready: 'kit-pill is-sent', not: 'kit-pill is-failed', unk: 'kit-pill is-draft pg-pu' })[s], word = (s) => ({ ready: 'Ready', not: 'Not ready', unk: 'Unknown' })[s];
const set = (o) => this.setState({ pgF: Object.assign({}, S().pgF, o), pgE: {}, pgMsg: '', shDirty: true });
const opts = (list, key, subs) => list.map((v) => ({ label: v, sub: subs ? subs(v) : '', hasSub: !!(subs && subs(v)), pressed: F[key] === v ? 'true' : 'false', pick: () => set({ [key]: v }) }));
const inF = (k) => (e) => { const v = e && e.target ? e.target.value : e, o = Object.assign({}, S().pgF, { [k]: v }), money = (S().shPop === 'PG-80') && this.pgHasMoney(o);
this.setState({ pgF: o, pgE: Object.assign({}, S().pgE, { [k]: money && String(v).indexOf('$') >= 0 ? 'Remove the amount.' : '' }), pgMsg: money ? 'Remove the amount: work orders carry no money.' : '', shDirty: true }); };
const crew = this.pgCrew(f, job), cKey = job.slice(2) + '.crew', crewer = owner || gc;
const out = { pgTrue: true, pgFull: job === 'P-1036', pgP: job, pgAsOf: pn.offline, pgRail: ['P-1036', 'P-1039', 'P-1032'].indexOf(job) >= 0, pgSkelCls: 'pg-lines pg-skel' + (job === 'P-1036' ? '' : ' is-noact'), pgNoWo: job === 'P-1039',
pgCrewCard: job === 'P-1036' || job === 'P-1039', pgCrewOn: !!crew.who, pgCrewOff: !crew.who, pgCrewLine: 'Jaran · General contractor', pgCrewDocs: 'Insurance certificate through Mar 31, 2027 · W-9 on file',
pgCrewEnded: crew.at ? 'Assignment ended by ' + (crew.by || '' + OWNER + '') + ', ' + crew.at + ': ' + crew.why : '', pgCrewEndedOn: !crew.who && !!crew.at,
pgCrewEnd: crewer && !!crew.who, pgCrewAssign: crewer && !crew.who,
pgEndGo: (e) => this.kitReasonOpen({ title: 'End Jaran’s assignment on ' + job, label: 'Why it ends', confirm: 'End assignment', offAct: 'Ending the assignment', hint: 'Ending stops uploads from that phone for this job; photos already on it stay there.' }, e,
(r, t) => { this.pgPut({ [cKey]: { who: null, at: this.pgStamp(), why: t, by: me.name } }); this.shToast('Assignment ended: Jaran, ' + job, null, true); }),
pgCrews: [{ id: 'jaran', label: 'Jaran · roofing', docs: 'Insurance certificate through Mar 31, 2027 · W-9 on file · Subcontract on file · Workers’ comp exemption on file' }].map((c) => ({ label: c.label, docs: c.docs, pressed: F.pick === c.id ? 'true' : 'false', pick: () => set({ pick: c.id }) })),
pgAssignLabel: busy ? 'Assigning…' : 'Assign', pgAssignSave: () => this.pgAssignSave(),
pgAssignGo: (e) => this.pgOpenSheet('PG-87', e, { pick: '' }), pgEntCrew: this.pgCrew(f, 'P-1036').who ? 'Jaran' : 'Not assigned',
pgAsOfText: 'As of 10:12 am', pgDecGoText: 'Record a decision for Jaran…', pgVersionNote: 'Published versions never change. A change is a new version, and Jaran answers again.', pgLienNote: 'Only a day Carson accepts counts toward the lien date.', pgStaleLine: 'This changed since you opened it. ' + OWNER + ' edited it at 10:09 am.', pgDecTitle: 'Record a decision for Jaran', pgDecLegend: 'What Jaran answered', pgNoNote: 'Only Carson or an Admin records No, with a reason.', pgCoPriceNote: 'Carson sets the customer price before he approves it.', pgCoAmendNote: 'It amends the contract and never changes it. Carson approves every change order before it goes anywhere.', pgWdCountNote: 'It counts once Carson accepts it. A proposed day never moves the lien date.', pgSignTitle: 'Sign off: ready to start · P-1036', pgHcTitle: 'Add what the crew found · P-1036', pgPlApplied: 'Thu Nov 12', pgPlIssued: 'Mon Nov 16', pgPlFinaled: 'Fri Nov 20', pgPlIReq: 'Thu Nov 12', pgPlIDay: 'Mon Nov 16', pgPlIWin: '8:00 am to 12:00 pm', pgPlWoDay: 'Thu Nov 19', pgPlWoTime: '7:00 am to 5:00 pm', pgPlWdDay: 'Thu Nov 12', pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavail: pn.unavailable, pgRetry: pn.retry, pgFirstText: (panel('Readiness table (Production)') || {}).first || 'Readiness starts when the agreement is executed.',
pgAgrHref: tabHref('Project-Agreement.dc.html'), pgAgrLink: link('agreement'),
pgRefuse: st.pgRefuse || '', pgRefuseOn: !!st.pgRefuse, pgRefuseX: () => this.setState({ pgRefuse: '' }),
pgF: Object.assign({ scope: '', dates: '', notes: '', note: '', authority: '', number: '', fee: '', cardFee: '', applied: '', issued: '', finaled: '', day: '', time: '', why: '', reason: '', other: '', n: '',
iReq: '', iDay: '', iWin: '' }, F), pgErr: E,
pgBadA: ['scope', 'dates', 'notes', 'note', 'fee', 'cardFee', 'applied', 'issued', 'finaled', 'day', 'req', 'status', 'state', 'kind', 'reason', 'pick', 'file', 'mid', 'how', 'what', 'other', 'n', 'where', 'photo', 'iReq', 'iDay', 'iRes', 'pfile'].reduce((m, k) => Object.assign(m, { [k]: E[k] ? 'true' : 'false' }), {}),
pgMsg: st.pgMsg || '', pgIn: ['scope', 'dates', 'notes', 'note', 'authority', 'number', 'fee', 'cardFee', 'applied', 'issued', 'finaled', 'day', 'time', 'reason', 'other', 'n', 'iReq', 'iDay', 'iWin'].reduce((m, k) => Object.assign(m, { [k]: inF(k) }), {}),
pgStaleReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgF: JSON.parse(JSON.stringify(this._pgF0 || {})), pgE: {}, pgMsg: '', shDirty: false }),
pgSaveOff: offline || busy,
pgFileName: F.file ? F.file.name + ' · ' + F.file.size : 'No file chosen', pgFileIn: (e) => this.pgFile(e), pgFileHint: !!F.ask, pgFileAsk: () => { if (!(S().pgF || {}).ask) this.setState({ pgF: Object.assign({}, S().pgF, { ask: true }) }); } };
const offAct = { 'PG-77': 'Recording a permit', 'PG-78': F.mode === 'confirm' ? 'Confirming the entry' : 'Saving the entry', 'PG-80': 'Publishing a work order', 'PG-81': 'Recording a decision', 'PG-82': 'Signing off', 'PG-87': 'Assigning the crew',
'PG-83': gc ? 'Sending for pricing' : 'Preparing a change order', 'PG-PR': 'Setting the price', 'PG-85': 'Recording the signed form', 'PG-86': 'Applying the change order', 'PG-HC': 'Recording what the crew found', 'PG-WD': 'Proposing a work day', 'PG-CA': 'Checking the City' }[st.shPop];
out.pgOffLine = offline && offAct ? offAct + ' needs a connection. Nothing was saved.' : '';
Object.assign(out, this.pgPermitVals(f, job, { who, R, owner, gc, sales, me, seeCost, offline, busy, F, set, opts, chips, pn }), this.pgWdVals(f, job, { owner, gc, signer, offline, busy, tabHref }));
if (job !== 'P-1036') {
// 6.3a lines for P-1039 (Nov 14) and P-1032 (at sign-off), from the registry.
const c = job === 'P-1039' ? 1 : 2, d39 = (READINESS_NOTES['P-1039.deposit'] || {})[R === 'pm' ? 'sales' : R];
const L = READINESS.map((r, i) => {
const t = c === 1 && crew.who && i === 4 ? 'Not ready · Jaran assigned; no work order' : c === 1 && crew.who && i === 5 ? 'Ready · insurance certificate through Mar 31, 2027; W-9 on file' : r[c]; let st0 = /^Ready/.test(t) ? 'ready' : /^Unknown/.test(t) ? 'unk' : 'not';
let fact = t.replace(/^(Ready|Not ready|Unknown) · /, ''), chip = false, href = '', lab = '';
if (c === 1 && i === 1) { fact = owner ? 'deposit not invoiced · ' + d39 : d39; href = 'Project-Payments.dc.html'; lab = 'Open Payments';
// The deposit as the walk left it (moneyNow): paid reads Ready; invoiced and not paid names it for the Owner. A settle date is the Owner's.
const d = (moneyNow('P-1039') || { inst: [] }).inst.find((x) => x.name === 'Deposit');
if (d && d.paid) { const sr = ledgerRows('P-1039').filter((x) => /^(Settled|Paid by bank|Paid by card)$/.test(x.kind) && String(x.inst).toLowerCase() === 'deposit').slice(-1)[0], pp = (story()['1039.payPage'] || {}).Deposit;
  const on = sr && sr.on ? sr.on : pp && typeof pp.amount === 'number' ? 'Sat Nov 14' : ''; st0 = 'ready'; fact = owner ? 'deposit settled ' + (on ? on + ' · ' : '· ') + usd(d.amount) : 'Paid'; }
else if (d && d.invoiced && owner) fact = 'deposit invoiced, not paid · ' + usd(d.asks); }
if (c === 2 && i === 1 && !owner) fact = 'Paid';
if (c === 1 && i === 2) { href = 'Project-Materials.dc.html'; lab = 'Open Materials'; }
if (c === 1 && i === 3) { chip = /CLK-6/.test(fact); fact = fact.replace(/ · Mail grace · CLK-6 · counsel/, ''); href = 'Project-Agreement.dc.html'; lab = 'Open Agreement'; }
const show = !!href && link({ 'Project-Payments.dc.html': 'payments', 'Project-Materials.dc.html': 'materials', 'Project-Agreement.dc.html': 'agreement' }[href]) && !(gc && href === 'Project-Payments.dc.html');
return { n: i + 1, name: r[0], cls: pill(st0), word: word(st0), fact, chip, meta: 'Checked against contract ' + (c === 1 ? 'v3' : 'v1'), hasLink: show, href: show ? tabHref(href) : '', linkLabel: lab, hasBtn: false, go: () => {}, btnLabel: '', popup: 'false', changed: '' };
});
const k = L.filter((l) => l.word !== 'Ready').length;
const H = this.pgHcOf(f, job, gc);
return Object.assign(out, { pgHcElse: H.on, pgHcText: H.text, pgHcChip: !gc, pgLines: this.pgLinesWord(L), pgFind: c === 1 ? 'Not ready to start: ' + k + ' of 8 lines.' : READINESS_NOTES['P-1032'].split('; ')[1].replace(/[“”]/g, ''), pgFindCls: 'pg-find is-' + (c === 1 ? 'warn' : 'ok'),
pgNotCount: c === 1 ? k + ' of 8 not ready' : 'All 8 Ready', pgNotCls: c === 1 ? 'kit-pill is-failed' : 'kit-pill is-sent', pgSignBtn: c === 1 && (signer || notMine), pgSignOff: true, pgSignWhy: c === 1 ? (notMine ? 'This job is not assigned to you.' : k + ' lines are not ready.') : '', pgSignGo: () => {}, pgSignX: 'false',
pgSignNone: c === 1 && !signer && !notMine, pgSignNoneText: 'Carson signs off readiness.', pgDoneLine: c === 2 ? 'Signed off; work recorded Nov 9 to 11.' : '',
pgHist: c === 2 ? [{ t: 'Signed by ' + OWNER + ', Fri Nov 6, 4:20 pm · contract v1 · work order v2 · install entry Mon Nov 9 to Wed Nov 11' }] : [], pgHistNone: c === 1 });
}
const m = this.pgLines1036(f, R), signs = this.pgSigns(f), last = signs[signs.length - 1] || null, keys = m.L.map((l) => l.key).join('#');
const changed = !!last && last.snap !== keys, notR = m.L.filter((l) => l.st !== 'ready'), k = notR.length;
const lastKeys = last ? String(last.snap).split('#') : [];
const siteOk = owner || gc || grant;
const actFor = (l) => {
const n = l.n, a = { hasLink: false, href: '', linkLabel: '', hasBtn: false, btnLabel: '', go: () => {}, popup: 'dialog' };
const btn = (label, go) => Object.assign(a, { hasBtn: true, btnLabel: label, go });
if (n === 1 && link('agreement')) Object.assign(a, { hasLink: true, href: tabHref('Project-Agreement.dc.html'), linkLabel: 'Open Agreement' });
if (n === 2 && link('payments') && !gc) Object.assign(a, { hasLink: true, href: tabHref('Project-Payments.dc.html'), linkLabel: 'Open Payments' });
if (n === 3) { Object.assign(a, { hasLink: true, href: tabHref('Project-Materials.dc.html'), linkLabel: 'Open Materials' }); if (l.st !== 'ready' && (owner || gc)) btn(owner ? 'Record delivery…' : 'Delivery check-in…', (e) => this.kitOpen('P-73', e, {}, { kitDeliv: { job: 'P-1036', mode: owner ? 'record' : 'checkin' } })); }
if (n === 4 && l.st !== 'ready' && (owner || gc)) btn('Record permit…', (e) => this.pgPermitOpen(e));
if (n === 5 && l.st !== 'ready') { if (crewer && !m.crew.who) btn('Assign crew…', (e) => this.pgOpenSheet('PG-87', e, { pick: '' })); else if (crewer && m.wo.basedOn !== m.curTxt) btn('Publish work order…', (e) => this.pgWoOpen(e)); else if (owner && m.dec.st === 'none') btn('Record a decision for Jaran…', (e) => this.pgOpenSheet('PG-81', e, { state: '', note: '' })); else if (owner) btn('Publish work order…', (e) => this.pgWoOpen(e)); else if (gc && m.dec.st === 'none' && m.crew.who) btn('Accept the work order…', (e) => this.kitOpen('P-96', e)); }
if (n === 6 && l.st !== 'ready' && crewer) btn('Assign crew…', (e) => this.pgOpenSheet('PG-87', e, { pick: '' }));
if (n === 7 && l.st !== 'ready' && crewer) { if (m.ins) btn('Confirm with the customer…', (e) => this.pgConfirmOpen(e, m.ins)); else btn('Add entry…', (e) => this.pgAddOpen(e)); }
if (n === 8 && l.st !== 'ready' && m.ins && siteOk) btn('Record site review…', (e) => this.kitOpen('P-79', e));
return a;
};
const lines = m.L.map((l, i) => Object.assign({ n: l.n, name: l.name, cls: pill(l.st), word: word(l.st), fact: l.fact, chip: false, meta: (l.who ? l.who + ' · checked' : 'Checked') + ' against ' + m.curTxt,
changed: changed && lastKeys[i] !== l.key ? 'Changed since sign-off: ' + (l.st === 'ready' ? 'recorded again, Ready now' : l.cause || 'not ready') + '.' : '' }, actFor(l)));
const firstChg = changed ? (m.L.find((l, i) => lastKeys[i] !== l.key && l.st !== 'ready') || m.L.find((l, i) => lastKeys[i] !== l.key)) : null;
const find = last && !changed ? ['ok', 'Ready to start. Signed by ' + last.by + ', ' + last.at + '.'] : changed ? ['warn', 'Changed since sign-off: ' + (firstChg.st === 'ready' ? firstChg.name.toLowerCase() + ' recorded again. All lines are Ready; sign off again' : firstChg.cause || firstChg.name.toLowerCase()) + '.']
: k ? ['warn', 'Not ready to start: ' + k + ' of 8 lines.'] : ['plain', 'All 8 lines are Ready. The sign-off is next.'];
const liveCrew = m.crew.who ? 'Jaran' : 'Not assigned';
const ents = m.ents.map((e) => {
const conf = e.status === 'confirmed', can = e.status === 'cancelled', base = e.id === 'install' || e.id === 'delivery';
return { kind: e.kind, when: e.when + (e.where ? ', ' + e.where : ''), crew: e.kind === 'Install' ? 'Crew: ' + liveCrew : '', cls: 'pg-ent is-' + e.status, tag: { tentative: 'Tentative', confirmed: 'Confirmed', cancelled: 'Cancelled' }[e.status],
tagCls: conf ? 'kit-pill is-sent' : can ? 'kit-pill is-failed' : 'kit-pill is-draft', note: can ? 'Cancelled by ' + e.s.by + ', ' + e.s.at + ': ' + e.s.why : conf ? (e.how || '') + (e.s.by ? ' · ' + e.s.by + ', ' + e.s.at : '') : e.moved ? 'Moved: ' + e.moved.reason + (e.moved.note ? ', ' + e.moved.note : '') : '',
hasNote: can || conf || !!e.moved, acts: crewer && !can, canConfirm: crewer && !can && !conf && e.id !== 'delivery', canMove: crewer && !can && base, deliv: crewer && !can && !conf && e.id === 'delivery', delivHref: tabHref('Project-Materials.dc.html'),
confirm: (ev) => this.pgConfirmOpen(ev, e), move: (ev) => this.kitOpen('P-76', ev, {}, { kitResch: { job: 'P-1036', what: e.id } }), cancel: (ev) => this.pgCancelEntry(ev, e),
aria: e.kind + ', ' + e.when + ', ' + e.status };
});
const wos = m.wos, wo = m.wo;
const rvTxt = m.rv ? 'Weather ' + (m.rv.weather ? 'OK' : 'not OK') + ' · site ' + (m.rv.site ? 'OK' : 'not OK') + (m.rv.note ? ' · ' + m.rv.note : '') : '';
Object.assign(out, this.pgCoVals(f, m, { who, R, owner, sales, gc, me, seeAmt, seeCost, offline, busy, F, E, set, opts, chips, tabHref, S }));
return Object.assign(out, { pgLines: this.pgLinesWord(lines), pgFind: find[1], pgFindCls: 'pg-find is-' + find[0],
pgNotCount: k ? k + ' of 8 not ready' : 'All 8 Ready', pgNotCls: k ? 'kit-pill is-failed' : 'kit-pill is-sent',
pgSignBtn: (signer || notMine) && (!last || changed), pgSignOff: k > 0 || offline || notMine, pgSignWhy: notMine ? 'This job is not assigned to you.' : k ? (k === 1 ? '1 line is' : k + ' lines are') + ' not ready.' : offline ? 'Signing off needs a connection.' : grant ? 'You sign with the grant “May sign readiness”.' : '',
pgSignGo: (e) => this.pgSignOpen(e), pgSignX: st.shPop === 'PG-82' ? 'true' : 'false',
pgSignNone: !signer && !notMine && (!last || changed), pgSignNoneText: 'Carson signs off readiness.', pgDoneLine: last && !changed ? 'Signed off. A change to any line asks for a new sign-off.' : '',
pgHist: signs.map((s) => ({ t: 'Signed by ' + s.by + ', ' + s.at + ' · contract ' + (s.contract || 'v2') + ' · work order v' + s.wo + ' · install entry ' + s.install })), pgHistNone: !signs.length,
// P-82
pgSignFacts: m.L.map((l) => ({ t: l.n + ' ' + l.name + ': ' + l.fact })), pgSignAgainst: 'Contract v' + m.cur.v + ' · work order v' + wo.v + ' · install entry ' + (m.ins ? m.ins.when : 'none'),
pgSignLabel: busy ? 'Signing…' : 'Sign off', pgSignStale: !!st.kitStale && st.shPop === 'PG-82',
pgSignReload: () => { this._pgSnap = this.pgLines1036(this.pgFactsNow(), R).L.map((l) => l.key).join('#'); this.setState({ kitStale: false, kitStaleOk: true }); },
pgSignSave: () => this.pgSignSave(),
// Crew and work order
pgWoHead: 'Work order v' + wo.v + ' · based on ' + wo.basedOn + ' · published ' + wo.published, pgWoScope: wo.scope.map((t) => ({ t })), pgWoDates: wo.dates, pgWoNotes: wo.notes, pgWoHasNotes: !!wo.notes,
pgWoBanner: wo.basedOn !== m.curTxt ? 'Contract changed to v' + m.cur.v + '. Publish a new work order.' : '', pgWoBased: 'No prices or amounts belong in a work order. Based on ' + m.curTxt + '.',
pgDecText: m.dec.text, pgDecCls: 'pg-dec is-' + m.dec.st, pgWoOld: wos.slice(0, -1).reverse().map((w) => ({ t: 'v' + w.v + ' · based on ' + w.basedOn + ' · published ' + w.published + ' · ' + this.pgDec(f, w.v).text })), pgWoHasOld: wos.length > 1,
pgWoPub: crewer, pgWoGo: (e) => this.pgWoOpen(e), pgWoX: st.shPop === 'PG-80' ? 'true' : 'false',
pgDecRec: owner && m.dec.st === 'none' && wo.v > 1, pgDecGo: (e) => this.pgOpenSheet('PG-81', e, { state: '', note: '' }),
pgGcAnswer: gc && m.dec.st === 'none' && wo.v > 1 && !!m.crew.who && wo.basedOn === m.curTxt, pgAccGo: (e) => this.kitOpen('P-96', e), pgDecl: (e) => this.kitWoDecline(e),
// Schedule
pgEnts: ents, pgEntAdd: crewer, pgAddGo: (e) => this.pgAddOpen(e),
// Site review
pgSiteFor: m.ins ? 'Install ' + m.ins.when + ', ' + m.ins.status : 'No install entry', pgSiteDone: !!m.rv, pgSiteText: rvTxt, pgSiteBy: m.rv ? 'Reviewed by ' + m.rv.by + ', ' + NOW.short + ', ' + m.rv.at : '',
pgSiteNone: !m.rv, pgSiteNoneText: m.rvGone ? 'The reschedule cleared the review. Review the new install date.' : m.ins ? 'No review on this install date. Dumpster spot not set.' : 'No install entry to review.',
pgSiteRec: !!m.ins && siteOk, pgSiteGo: (e) => this.kitOpen('P-79', e),
// Sheets: P-78 entry, P-80 work order, P-81 decision, P-87 crew
pgEntConfirm: F.mode === 'confirm', pgEntAdd2: F.mode !== 'confirm', pgEntWhat: F.what || '', pgEntH: F.mode === 'confirm' ? 'Confirm with the customer · P-1036' : 'Add a schedule entry · P-1036',
pgKinds: opts(['Install', 'Delivery', 'Dumpster drop', 'Permit inspection', 'Other'], 'kind'), pgStatOpts: opts(['Tentative', 'Confirmed'], 'stat'),
pgEntLabel: busy ? 'Saving…' : F.mode === 'confirm' ? 'Confirm' : 'Add entry', pgEntSave: () => this.pgEntSave(),
pgWoNext: 'v' + (wo.v + 1), pgWoPublishLine: 'Publishing makes work order v' + (wo.v + 1) + ' and asks Jaran to answer again. Earlier versions stay as they were.', pgWoLabel: busy ? 'Publishing…' : 'Publish v' + (wo.v + 1), pgWoSave: () => this.pgWoSave(),
pgStates: opts(['Accepted', 'Declined'], 'state'), pgDecWhat: 'Work order v' + wo.v + ' · published ' + wo.published, pgDecHint: 'The row reads “Recorded ' + this.pgStamp() + ' by ' + me.name + ' on behalf of Jaran”. This is recorded and cannot be edited later. A correction is a new entry.', pgDecLabel: busy ? 'Recording…' : 'Record', pgDecSave: () => this.pgDecSave() });
}
// Change orders section, P-83, P-84 (after v3), P-85, P-86, the price sheet and the hidden-condition entry (P-1036).
pgCoVals(f, m, x) {
const { who, R, owner, sales, gc, me, seeAmt, seeCost, offline, busy, F, E, S, opts } = x, st = this.state || {}, cur = m.cur, all = this.pgCoAll(f), J = JOBS['P-1036'];
const word = { draft: 'Draft', sent: 'Sent for approval', pricing: 'Sent for pricing and approval', approved: 'Approved', signed: 'Signed form on file', applied: 'Applied', returned: 'Returned', superseded: 'Superseded' };
const cls = { draft: 'kit-pill is-held', sent: 'kit-pill is-held', pricing: 'kit-pill is-held', approved: 'kit-pill is-handed', signed: 'kit-pill is-handed', applied: 'kit-pill is-sent', returned: 'kit-pill is-failed', superseded: 'kit-pill is-not' };
const sgn = (n) => (n === null ? 'unknown' : (n > 0 ? '+' : '') + usd(n)), mayPrep = this.pgCoMayPrep(who), openS = this.pgCoOpenStates();
const lineText = (c, l) => [l.t, typeof l.qty === 'number' ? 'quantity ' + l.qty : '', seeCost && c.byRole === 'gc' ? 'cost ' + (typeof l.cost === 'number' ? usd(l.cost) : 'not entered') : '',
seeAmt ? (typeof l.amount === 'number' ? sgn(l.amount) : 'price not set') : ''].filter(Boolean).join(' · ');
const cards = all.slice().reverse().map((c) => {
const co = cur.cos.find((o) => o.v === c.v) || { change: null, state: c.sent === 'draft' ? 'draft' : 'sent' }, s = co.state, fx = this.pgCoFact(f, c.v), ch = co.change, live = openS.indexOf(s) >= 0, stale = live && c.amends !== cur.v, blocks = live ? this.pgCoBlocks(f, c, cur) : [];
const mine = c.byId === me.id, sentLine = mine && s === 'sent' ? 'Sent to Carson for approval · ' + c.at : mine && s === 'pricing' ? 'Sent for pricing and approval · ' + c.at : '';
const doc = 'changeorder-1036-v' + c.v, rec = this.kitDocRec(doc);
const ret = f['1036.v' + c.v + '.returned'];
const to = c.byRole === 'owner' ? '' : c.by.split(' ')[0];
return { v: c.v, id: 'pg-co-h-' + c.v, why: 'pg-co-why-' + c.v, head: 'Change order v' + c.v + ' · amends ' + (c.amends === 2 ? 'v2 (the contract)' : 'contract v' + c.amends), word: word[s], cls: cls[s],
prep: 'Prepared by ' + c.by + ', ' + c.at + (c.kind ? ' · ' + c.kind : '') + (c.mid ? ' · mid-install: ' + c.mid.toLowerCase() : ''), reason: c.reason,
lines: this.pgCoLines(f, c).map((l) => ({ t: lineText(c, l) })), photos: c.photos ? c.photos.n + (c.photos.n === 1 ? ' photo' : ' photos') + ' attached from ' + c.photos.by + '’s phone' : '', hasPhotos: !!c.photos,
totals: seeAmt ? 'Old contract ' + usd(c.base) + ' · This change ' + sgn(ch) + ' · New contract ' + (ch === null ? 'unknown' : usd(c.base + ch)) : '', hasTotals: seeAmt,
priceLine: seeAmt && s === 'pricing' ? 'Jaran sent the scope, quantities and costs. Carson sets the customer price before approving it.' : '', hasPriceLine: seeAmt && s === 'pricing',
sentLine, hasSent: !!sentLine, gcScope: gc && c.byRole !== 'gc' && live ? 'Scope change. No amounts are shown here.' : '', hasGcScope: gc && c.byRole !== 'gc' && live,
approved: fx.approved && s !== 'superseded' ? fx.approved + (fx.until ? ' · price valid until ' + fx.until : '') : '', hasApproved: !!fx.approved && s !== 'superseded',
signed: fx.signed ? 'Signed form on file: ' + fx.signed.file.name + ' · ' + fx.signed.how + ' · recorded ' + fx.signed.at + ' by ' + fx.signed.by : '', hasSigned: !!fx.signed && owner,
applied: fx.applied ? 'Accepted, locked. Applied by ' + fx.applied.by + ', ' + fx.applied.at + '.' + (seeAmt ? ' Contract v' + c.v + ' became ' + usd(c.base + (ch || 0)) + '.' : '') : '', hasApplied: !!fx.applied,
returned: ret ? 'Returned to ' + (to || 'the preparer') + ': ' + ret : '', hasReturned: s === 'returned',
superseded: fx.superseded ? 'Superseded by change order v' + fx.superseded + '.' : '', hasSuperseded: s === 'superseded',
sendRec: rec, hasSendRec: !!rec,
stale: stale ? 'Another change was accepted meanwhile. Reload.' : '', hasStale: stale,
// Owner controls, in order: price (a General contractor's version), Approve and Return, Open, Upload, Apply.
own: owner && live, canPrice: owner && s === 'pricing', canApprove: owner && (s === 'draft' || s === 'sent'), apOff: stale || ch === null || offline, apWhy: stale ? '' : ch === null ? 'This change has no price yet.' : offline ? 'Approving needs a connection.' : '',
canReturn: owner && !!to && (s === 'sent' || s === 'pricing'), retLabel: 'Return to ' + to + '…',
canOpen: c.v === 3 && seeAmt && !gc && s !== 'superseded', openHref: 'Document.dc.html#doc=' + doc + '&from=Project-Production.dc.html', openLabel: fx.approved ? 'Open the change order' : 'Open the change order (preview)',
noSend: owner && (s === 'approved' || s === 'signed') && !rec,
canUpload: owner && live && !stale && s !== 'signed' && s !== 'pricing', upOff: s !== 'approved' || offline, upWhy: s === 'approved' && offline ? 'Recording the signed form needs a connection.' : '',
canApply: owner && live && !stale, applyOff: blocks.length > 0 || offline, applyWhy: blocks.concat(offline && !blocks.length ? ['Applying needs a connection.'] : []).map((t) => ({ t })), hasApplyWhy: owner && live && !stale && (blocks.length > 0 || offline),
canAgain: (owner || mine) && stale,
price: (e) => this.pgOpenSheet('PG-PR', e, { v: c.v, prices: c.lines.map(() => '') }),
approve: (e) => this.kitOpen('P-84', e, {}, { kitAppr: { job: 'P-1036', v: c.v, kind: 'co', total: ch, after: ch === null ? null : c.base + ch, amends: c.amends, stale } }),
ret: (e) => this.kitReturnOpen({ job: 'P-1036', v: c.v, kind: 'co', to }, e),
upload: (e) => this.pgOpenSheet('PG-85', e, { v: c.v, file: null, how: '' }),
apply: (e) => this.pgOpenSheet('PG-86', e, { v: c.v }),
again: (e) => this.pgCoOpen(e, { kind: c.kind || 'Scope', reason: c.reason, mid: c.mid || '', lines: c.lines.map((l) => ({ t: l.t, amount: typeof l.amount === 'number' ? String(l.amount) : '', qty: typeof l.qty === 'number' ? String(l.qty) : '', cost: typeof l.cost === 'number' ? String(l.cost) : '' })), again: c.v }) };
});
// Lineage: v1, v2 (the contract), then each change order.
const qHref = 'Survey2-Quote.dc.html#job=P-1036&s=versions';
const lin = [{ t: 'v1 · Superseded', href: qHref, isLink: true, btn: false, lock: false }, { t: 'v2 · Accepted (contract)', href: qHref, isLink: true, btn: false, lock: true }].concat(all.map((c) => { const s = (cur.cos.find((o) => o.v === c.v) || { state: c.sent === 'draft' ? 'draft' : 'sent' }).state;
return { t: 'v' + c.v + ' · Change order · ' + (s === 'applied' ? 'Accepted (contract v' + c.v + ')' : word[s]), isLink: false, btn: true, lock: s === 'applied', go: () => this.setState({ pgFocus: 'pg-co-h-' + c.v }) }; }));
// Hidden condition (crew phone or the entry here): the banner starts a change order with the photos attached.
const H = this.pgHcOf(f, 'P-1036', gc), hc = H.hc, hcOn = H.on, hcCo = all.find((c) => c.fromHc), hcN = H.n, hcWhat = H.what, hcPh = H.ph;
// Impact of the latest applied change order.
const lastAp = cur.cos.some((c) => c.state === 'applied') ? all.find((c) => c.v === cur.v) || null : null, tiles = !lastAp ? [] : [
{ k: 'Materials', t: lastAp.v === 3 ? 'Add 42 ft ridge vent (new line, open). 6 roof vents ordered, not delivered: cancel with the supplier.' : 'Check the order against change order v' + lastAp.v + '.', who: 'Jaran', href: x.tabHref('Project-Materials.dc.html'), lab: 'Open Materials', show: true },
{ k: 'Crew', t: 'Work order v' + (m.wo.basedOn === m.curTxt ? m.wo.v : m.wo.v + 1) + (m.wo.basedOn === m.curTxt ? ' published; Jaran answers again.' : ' needed; Jaran answers again.'), who: 'Carson or Jaran', go: () => this.pgGoTo('pg-crew-h'), lab: 'Go to the work order', show: true },
{ k: 'Dates', t: 'No change.', who: 'Carson or Jaran', go: () => this.pgGoTo('pg-sch-h'), lab: 'Go to the schedule', show: true },
{ k: 'Readiness', t: 'Crew line cleared by the change: work order v' + (m.wo.basedOn === m.curTxt ? m.wo.v : m.wo.v + 1) + ' needed.', who: 'Carson', go: () => this.pgGoTo('pg-rd-h'), lab: 'Go to readiness', show: !sales },
{ k: 'Invoices', t: 'None issued for the final; nothing to correct.', who: 'Carson', href: x.tabHref('Project-Payments.dc.html'), lab: 'Open Payments', show: owner }].filter((t) => t.show).map((t) => Object.assign({ isLink: !!t.href, btn: !t.href, href: '', go: () => {}, whoLine: 'Who acts: ' + t.who }, t));
const kinds = owner ? ['Scope', 'Price', 'Hidden condition', 'Credit'] : ['Scope', 'Hidden condition'];
const lns = (F.lines || []).map((l, i) => ({ i, tLab: 'Line ' + (i + 1) + ': what changes', delLab: 'Remove line ' + (i + 1), idT: 'pg-f-l' + i + 't', idA: 'pg-f-l' + i + 'a', idQ: 'pg-f-l' + i + 'q', idC: 'pg-f-l' + i + 'c', t: l.t || '', amount: l.amount || '', qty: l.qty || '', cost: l.cost || '', n: 'Line ' + (i + 1),
canDel: (F.lines || []).length > 1, del: () => { const L = (S().pgF.lines || []).slice(); L.splice(i, 1); this.setState({ pgF: Object.assign({}, S().pgF, { lines: L }), shDirty: true }); },
inT: this.pgLineIn(i, 't'), inA: this.pgLineIn(i, 'amount'), inQ: this.pgLineIn(i, 'qty'), inC: this.pgLineIn(i, 'cost') }));
const pSum = (F.lines || []).map((l) => this.pgNum(l.amount)), pCh = !pSum.length || pSum.some((n) => n === null) ? null : Math.round(pSum.reduce((s, n) => s + n, 0) * 100) / 100;
const coV = all.find((c) => c.v === F.v) || all[0], coCh = (cur.cos.find((o) => o.v === coV.v) || { change: null }).change, coFx = this.pgCoFact(f, coV.v), fin = J.schedule;
return { pgCoCards: cards, pgLin: lin, pgCoPrep: mayPrep, pgCoPrepGo: (e) => this.pgCoOpen(e), pgCoX: st.shPop === 'PG-83' ? 'true' : 'false',
pgCoContract: 'Contract v' + cur.v + (seeAmt ? ' · ' + usd(cur.amount) : '') + (owner || ((sales || R === 'pm') && seeAmt && own('P-1036', who)) ? ' · final installment ' + usd(cur.final) : ''), pgCoPrepNote: !mayPrep ? '' : gc ? 'You enter the scope, quantities and costs. Carson sets the customer price, approves and applies it.' : sales ? 'You prepare and submit. Carson approves, sends and applies every change order.' : R === 'pm' ? 'You prepare and submit. Carson or an Admin approves a change order.' : '',
pgHcOn: hcOn, pgHcText: H.text,
pgHcChip: !gc, pgHcStart: hcOn && !hcCo && mayPrep, pgHcStarted: hcCo ? 'Change order v' + hcCo.v + ' was started from this.' : '', pgHcHasStarted: !!hcCo,
pgHcGo: (e) => this.pgCoOpen(e, { kind: 'Hidden condition', reason: hc.by + ' found ' + hcWhat + '.', mid: '', lines: [{ t: 'Replace ' + hcWhat, amount: '', qty: gc ? String(hcN) : '', cost: '' }], photos: hcPh ? { n: hcPh, by: hc.by } : null, fromHc: true }),
pgHcAdd: (owner || gc) && !hcOn, pgHcAddGo: (e) => this.pgOpenSheet('PG-HC', e, { what: '', other: '', n: '', where: '' }), pgQuick: owner,
pgTiles: tiles, pgTilesOn: tiles.length > 0, pgTilesNone: !tiles.length,
// P-83
pgCoKinds: opts(kinds, 'kind'), pgCoMids: opts(['Yes', 'No'], 'mid'), pgCoLines: lns, pgCoGc: gc, pgCoAmt: !gc, pgCoMore: (F.lines || []).length < 50,
pgCoAdd: () => { const L = (S().pgF.lines || []).concat({ t: '', amount: '', qty: '', cost: '' }); this.setState({ pgF: Object.assign({}, S().pgF, { lines: L }), shDirty: true, pgFocus: 'pg-f-l' + (L.length - 1) + 't' }); },
pgCoAmends: 'contract v' + cur.v + (seeAmt ? ' · ' + usd(cur.amount) : ''), pgCoLive: seeAmt ? 'Old contract ' + usd(cur.amount) + ' · This change ' + (pCh === null ? 'unknown until every line has an amount' : sgn(pCh)) + ' · New contract ' + (pCh === null ? 'unknown' : usd(cur.amount + pCh)) : '', pgCoLiveOn: seeAmt && !gc,
pgCoPhotos: F.photos ? F.photos.n + (F.photos.n === 1 ? ' photo' : ' photos') + ' from ' + F.photos.by + '’s phone attached' : '', pgCoHasPhotos: !!F.photos,
pgCoMeasure: x.tabHref('Project-Measure.dc.html'), pgCoErrLines: E.lines || '', pgCoSave: () => this.pgCoSave(),
pgCoLabel: busy ? (gc ? 'Sending…' : owner ? 'Preparing…' : 'Submitting…') : gc ? 'Send for pricing and approval' : owner ? 'Prepare' : 'Submit for approval',
pgCoH: F.again ? 'Prepare change order v' + F.again + ' again, as v' + (all[all.length - 1].v + 1) + ' · P-1036' : 'Prepare a change order · P-1036',
pgKindsBad: E.kind ? 'true' : 'false',
// Price sheet (Owner, a General contractor's version)
pgPrLines: coV.lines.map((l, i) => ({ id: 'pg-f-p' + i, label: l.t + (typeof l.qty === 'number' ? ' · quantity ' + l.qty : '') + (typeof l.cost === 'number' ? ' · cost ' + usd(l.cost) : ' · cost not entered'), v: (F.prices || [])[i] || '', inP: (e) => { const P = (S().pgF.prices || []).slice(); P[i] = e && e.target ? e.target.value : e; this.setState({ pgF: Object.assign({}, S().pgF, { prices: P }), pgE: {}, shDirty: true }); } })),
pgPrH: 'Set the customer price · change order v' + coV.v, pgPrLabel: busy ? 'Saving…' : 'Set the price', pgPrSave: () => this.pgPriceSave(), pgPrErr: E.prices || '',
// P-85 signed form
pgSgH: 'Upload the signed form · change order v' + coV.v, pgHows: opts(['Signed PDF returned', 'Photo of the signed form', 'Paper signed in person'], 'how'), pgSgLabel: busy ? 'Recording…' : 'Record', pgSgSave: () => this.pgSignedSave(),
// P-86 apply
pgApH: 'Apply change order v' + coV.v + ' · P-1036', pgApVer: 'Change order v' + coV.v + ', amends ' + (coV.amends === 2 ? 'v2' : 'contract v' + coV.amends),
pgApOld: usd(coV.base), pgApChg: sgn(coCh), pgApNew: coCh === null ? 'unknown' : usd(coV.base + coCh),
pgApSched: [{ t: fin[0].name + ' ' + usd(fin[0].amount) + ' · unchanged, ' + (fin[0].state === 'settled' ? 'paid' : fin[0].state) }, { t: fin[1].name + ' ' + usd(fin[1].amount) + ' · unchanged' },
{ t: fin[2].name + ' ' + usd(cur.final) + ' → ' + (coCh === null ? 'unknown' : usd(cur.final + coCh)) }],
pgApUntil: coFx.until ? 'Price valid until ' + coFx.until + ', set when it was approved.' : 'No valid-until date on this version.',
pgApImpact: (coV.v === 3 ? ['Materials: add 42 ft ridge vent; cancel the 6 roof vents with the supplier.'] : ['Materials: check the order against the new lines.']).concat(['Crew: a new work order is needed; Jaran answers again.', 'Dates: no change.', 'Readiness: the Crew line goes Not ready until the new work order is accepted.', 'Invoices: none issued for the final; nothing to correct.']).map((t) => ({ t })),
pgApBlocks: this.pgCoBlocks(f, coV, cur).map((t) => ({ t })), pgApBlocked: this.pgCoBlocks(f, coV, cur).length > 0, pgApOff: offline || busy || this.pgCoBlocks(f, coV, cur).length > 0,
pgApLabel: busy ? 'Applying…' : 'Apply', pgApSave: () => this.pgApplySave(),
// Hidden-condition entry
pgHcWhats: opts(['Soft decking', 'Extra layer', 'Other'], 'what'), pgHcOther: F.what === 'Other', pgHcWheres: opts(J.sections.map((s) => s.name), 'where'), pgHcLabel: busy ? 'Recording…' : 'Record', pgHcSave: () => this.pgHcSave() };
}
pgGoTo(id) { const el = this.shEl(id); if (!el) return; try { el.scrollIntoView({ block: 'start' }); } catch (e) {} if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1'); el.focus(); }
pgLineIn(i, k) { return (e) => { const S = this.state || {}, v = e && e.target ? e.target.value : e, L = (S.pgF.lines || []).slice(); L[i] = Object.assign({}, L[i], { [k]: v }); this.setState({ pgF: Object.assign({}, S.pgF, { lines: L }), pgE: Object.assign({}, S.pgE, { lines: '' }), shDirty: true }); }; }
// Permit card and P-77 for P-1036, P-1039 and P-1032 (D83, D84, D86, D102, D103, D106).
pgPermitVals(f, job, x) {
const { who, owner, gc, seeCost, offline, busy, F, set, opts, chips, pn } = x, st = this.state || {}, S = () => this.state || {}, me = person(who);
const pl = this.pgPermitList(f, job), cur = pl[pl.length - 1] || null, rec = owner || gc, isSF = /Sioux Falls/.test(((cur || {}).authority || ''));
const files = (Array.isArray(f['files.' + job.slice(2)]) ? f['files.' + job.slice(2)] : []).filter((r) => r && r.kind === 'Permit');
const insp = (i) => (i.kind || 'Inspection') + ' inspection: requested ' + (i.requested || 'not entered') + ' for ' + (i.day || 'a day not entered') + (i.window ? ', ' + i.window : '') + ' · result ' + (i.result || 'Not yet') + (i.by ? ' · recorded by ' + i.by : '');
const recs = pl.map((p, i) => { const last = i === pl.length - 1, yes = p.req === 'Yes';
return { cls: 'pg-prec' + (last ? ' is-cur' : ''), head: (last ? 'Current · ' : 'Earlier · ') + 'Permit required: ' + p.req + (yes && p.status ? ' · ' + p.status : ''), sub: yes ? this.pgPermitSub(p.status) : '', hasSub: yes && !!this.pgPermitSub(p.status),
rows: !last ? '' : [p.authority ? 'Authority: ' + p.authority : '', yes ? 'Number: ' + (p.number || 'not entered') : '', yes && p.applied ? 'Applied ' + p.applied + (p.base && p.by ? ' by ' + p.by : '') : '', yes && this.pgPermitOrder().indexOf(p.status) >= 1 ? 'Issued: ' + (p.issued || 'not entered') : '',
p.posted ? 'Posted ' + p.posted + (p.postedPhoto ? ', photo of the card on file' : '') : '', p.finaled ? 'Finaled ' + p.finaled : '', p.req === 'No' ? 'Reason: ' + p.reason : '', p.req === 'Unknown' ? 'Unknown is not the same as no permit.' : ''].filter(Boolean).join(' · '),
fees: last && yes && seeCost ? 'Permit fee: ' + (typeof p.fee === 'number' ? usd(p.fee) : 'not entered') + ' · Card service fee: ' + (typeof p.cardFee === 'number' ? usd(p.cardFee) : 'not entered') : '', hasFees: last && yes && seeCost,
insp: last ? (p.inspections || []).map((i) => ({ t: insp(i) })) : [], city: last && p.fromCity ? 'From the City, ' + p.fromCity + ', confirmed by ' + p.confirmedBy : '', hasCity: last && !!p.fromCity,
by: p.base ? (p.by ? 'On the job record · ' + p.by : 'On the job record') : 'Recorded ' + p.at + ' by ' + p.by, rowsOn: last, expires: last && yes }; });
// Lookup (in P-77) and Check all open permits.
const look = st.pgF && st.shPop === 'PG-77' ? F.look : null, lc = look ? this.pgLookChanges(cur, look) : [];
const openNum = OPEN_JOBS.map((j) => { const l = this.pgPermitList(f, j); return { j, p: l[l.length - 1] }; }), withNum = openNum.filter((o) => o.p && o.p.number), noNum = openNum.filter((o) => !(o.p && o.p.number));
const ca = st.pgCa;
const caRows = ca ? withNum.map((o) => { const r = this.pgLookup(o.j, ''), ch = this.pgLookChanges(o.p, r), done = (ca.used || {})[o.j];
return { job: o.j, head: o.j + ' · No. ' + o.p.number, src: r.src || '', ch: ch.map((c) => ({ t: c.t })), hasCh: ch.length > 0 && !done, none: !ch.length && !done, used: !!done,
use: () => this.pgCaUse([o.j]) }; }) : [];
const caWith = caRows.filter((r) => r.hasCh).map((r) => r.job);
return { pgPermitCard: ['P-1036', 'P-1039', 'P-1032'].indexOf(job) >= 0, pgPermits: recs, pgPermitNone: !pl.length, pgHold: this.pgHoldText(job), pgPermitRec: rec, pgPermitGo: (e) => this.pgPermitOpen(e), pgPermitX: st.shPop === 'PG-77' ? 'true' : 'false',
pgPermitFiles: files.map((r) => ({ t: 'Permit file: ' + r.name + ' · added by ' + r.who + ', ' + r.when })), pgPermitHasFiles: files.length > 0,
pgPermitRead: !rec ? 'Carson and Jaran record the permit. You read it.' : '', pgPermitReadOn: !rec,
pgCaOn: rec, pgCaGo: (e) => this.pgOpenSheet('PG-CA', e, {}, { pgCa: { used: {} } }), pgCaRows: caRows, pgCaNone: noNum.length ? 'No permit number yet on ' + noNum.length + ' open ' + (noNum.length === 1 ? 'job' : 'jobs') + ' (' + noNum.map((o) => o.j).join(', ') + '). Look each one up on its own permit.' : '',
pgCaAll: () => this.pgCaUse(caWith), pgCaAllOff: !caWith.length || offline || busy || pn.unavailable, pgCaAllWhy: !caWith.length ? 'No changes to use.' : offline ? 'Using City data needs a connection.' : '', pgCaCredit: CITY_DATA.credit, pgCaUnavail: pn.unavailable, pgCaReady: !pn.unavailable,
// P-77
pgPmH: 'Record permit · ' + job, pgReqs: opts(owner ? ['Yes', 'No', 'Unknown'] : ['Yes', 'Unknown'], 'req'), pgReqYes: F.req === 'Yes', pgReqUnk: F.req === 'Unknown', pgReqNo: F.req === 'No', pgReqGcNote: gc,
pgStats: opts(this.pgPermitOrder(), 'status', (s) => this.pgPermitSub(s)), pgFeeOn: rec && F.req === 'Yes', pgPhotoNeed: F.req === 'Yes' && this.pgPermitOrder().indexOf(F.status) >= 3 && !(cur && cur.postedPhoto),
pgPhotoName: F.photo ? F.photo.name + ' · ' + F.photo.size : 'No photo chosen', pgPhotoIn: (e) => this.pgFile(e, 'photo'), pgPfileName: F.pfile ? F.pfile.name + ' · ' + F.pfile.size : 'No file chosen', pgPfileIn: (e) => this.pgFile(e, 'pfile'),
pgInspOld: cur ? (cur.inspections || []).map((i) => ({ t: insp(i) })) : [], pgInspHasOld: !!cur && (cur.inspections || []).length > 0, pgInspRes: opts(['Passed', 'Corrections needed', 'Not yet'], 'iRes'),
pgSearchGo: () => this.setState({ pgCityLine: true }), pgSearchOn: !!st.pgCityLine,
pgLookGo: () => { if (this.shOffline()) return; const r = this.shPanel().unavailable ? { unavail: true } : this.pgLookup(job, (S().pgF || {}).number); this.setState({ pgF: Object.assign({}, S().pgF, { look: r }) }); },
pgLookOff: offline, pgLookOffLine: offline ? 'Looking up at the City needs a connection.' : '', pgLookOn: !!look, pgLookUnavail: !!look && !!look.unavail, pgLookNone: !!look && !!look.none, pgLookMis: !!look && !!look.mismatch,
pgLookRes: !!look && !look.unavail && !look.none && !look.mismatch, pgLook: look || {}, pgLookRows: look && !look.unavail && !look.none && !look.mismatch ? [['Number', look.number || 'not listed'], ['Status', look.status], ['Applied', look.applied || 'not listed'], ['Issued', look.issued || 'not listed'], ['Finaled', look.finaled || 'not listed']].map((r) => ({ k: r[0], v: r[1] })) : [],
pgLookChg: lc.map((c) => ({ t: c.t })), pgLookHasChg: lc.length > 0, pgLookSame: !!look && !look.unavail && !look.none && !look.mismatch && !lc.length, pgLookCredit: CITY_DATA.credit, pgLookAsOf: look && look.asOf ? look.asOf + ' · ' + CITY_DATA.credit : '', pgLookMisText: look && look.mismatch ? 'No. ' + look.number + ' · Address does not match.' : '',
pgLookUse: () => this.pgUseSave(job), pgLookUseLabel: busy ? 'Saving…' : 'Use these',
pgPermitLabel: busy ? 'Recording…' : 'Record', pgPermitSave: () => this.pgPermitSave(), pgPmAuthHint: isSF || !cur ? '' : 'Outside Sioux Falls the authority is typed.' };
}
pgUseSave(job) {
const st = this.state || {}, F = st.pgF || {}, r = F.look, R = role(st.shWho);
if (!r || r.unavail || r.none || r.mismatch || this.shOffline() || (R !== 'owner' && R !== 'gc')) return;
this.pgSave(() => { this.pgPut(this.pgUseCity(job, r, st.shWho)); this.kitDone('Saved from the City: ' + job + ', ' + r.ours, null, true); });
}
pgCaUse(jobs) {
const st = this.state || {}, R = role(st.shWho);
if (!jobs.length || this.shOffline() || (R !== 'owner' && R !== 'gc')) return;
let o = {}; jobs.forEach((j) => { o = Object.assign(o, this.pgUseCity(j, this.pgLookup(j, ''), st.shWho)); });
this.pgPut(o); const used = Object.assign({}, (st.pgCa || {}).used); jobs.forEach((j) => { used[j] = true; });
this.setState({ pgCa: { used } }); this.shToast('Saved from the City: ' + jobs.join(', '), null, true);
}
// Work days (D65): the General contractor proposes a day on a job assigned to him; it counts only once Carson accepts it on Payments.
pgWdVals(f, job, x) {
const { owner, gc, signer, offline, busy, tabHref } = x, n = job.slice(2), on = job === 'P-1036' || job === 'P-1032';
const days = on ? this.kitWorkDays(job).filter((w) => !w.struck) : [], prop = f[n + '.workDayProposed'], back = f[n + '.workDayReturned'];
const p = prop && typeof prop === 'object' && prop.day ? prop : null, b = !p && back && typeof back === 'object' ? back : null;
return { pgWdH: 'Propose a work day · ' + job, pgWdOn: on, pgWdDays: days.map((w) => ({ t: w.day + (w.note ? ' · ' + w.note : '') })), pgWdNone: !days.length, pgWdProp: p ? 'Proposed by ' + p.by + ', ' + p.at + ': ' + p.day + '. Counts once Carson accepts it.' : '', pgWdHasProp: !!p,
pgWdNote: p && p.note ? '“' + p.note + '”' : '', pgWdHasNote: !!(p && p.note), pgWdBack: b ? 'Carson returned the proposed day ' + b.day + ': ' + b.reason : '', pgWdHasBack: !!b,
pgWdAsk: gc && signer && !p, pgWdAskGo: (e) => this.pgOpenSheet('PG-WD', e, { day: '', note: '' }), pgWdDrop: gc && signer && !!p, pgWdDropOff: offline, pgWdDropGo: () => this.pgWdDrop(job),
pgWdOwner: owner && !!p, pgWdHref: tabHref('Project-Payments.dc.html') + '&s=lien', pgWdLabel: busy ? 'Sending…' : 'Propose', pgWdSave: () => this.pgWdSave(job) };
}
pgWdSave(job) {
const st = this.state || {}, F = st.pgF || {}, d = this.kitDay(F.day);
if (this.shOffline() || role(st.shWho) !== 'gc' || !this.pgMay(st.shWho, job)) return;
if (this.pgBad({ day: !d ? 'Enter the day, like Thu Nov 12.' : d > this.kitToday() ? 'A work day cannot be in the future.' : '' })) return;
this.pgSave(() => { const rec = { day: this.kitDayText(d), by: 'Jaran', at: 'Nov 14', note: String(F.note || '').trim() }, n = job.slice(2);
this.pgPut({ [n + '.workDayProposed']: rec, [n + '.workDayReturned']: false, ['notice.workday.' + n]: { text: 'Jaran proposed a work day for ' + job + ': ' + rec.day, where: 'Payments', href: 'Project-Payments.dc.html#job=' + job + '&s=lien' } });
this.kitDone('Work day ' + rec.day + ' proposed. It counts once Carson accepts it.', null, true); });
}
pgWdDrop(job) { if (this.shOffline() || role((this.state || {}).shWho) !== 'gc') return; const n = job.slice(2); this.pgPut({ [n + '.workDayProposed']: false, ['notice.workday.' + n]: false }); this.shToast('Proposed work day withdrawn.', null, true); }
pgPermitOpen(e) { const f = this.pgFactsNow(), job = this.pgJob(), pl = this.pgPermitList(f, job), p = pl[pl.length - 1] || {}, ns = (v) => (typeof v === 'number' ? String(v) : '');
this.pgOpenSheet('PG-77', e, { req: p.req || 'Unknown', reason: '', status: p.status || '', authority: p.authority || '', number: p.number || '', fee: ns(p.fee), cardFee: ns(p.cardFee), applied: p.applied || '', issued: p.issued || '', finaled: p.finaled || '', photo: null, pfile: null, iReq: '', iDay: '', iWin: '', iRes: '', look: null }); }
pgWoOpen(e) { const f = this.pgFactsNow(), w = this.pgWos(f).slice(-1)[0], ins = this.pgLines1036(f, 'owner').ins; this.pgOpenSheet('PG-80', e, { scope: w.scope.join('\n'), dates: ins && ins.when !== this.pgIns0() && w.v === 1 ? 'Install ' + ins.when : w.dates, notes: w.notes }); }
pgConfirmOpen(e, ent) { this.pgOpenSheet('PG-78', e, { mode: 'confirm', id: ent.id, what: ent.kind + ' ' + ent.when, note: '', file: null }); }
pgAddOpen(e) { this.pgOpenSheet('PG-78', e, { mode: 'add', kind: '', day: '', time: '', stat: 'Tentative', note: '' }); }
pgSched(f) { const sc = f['1036.sched'] || {}; return { added: (sc.added || []).slice(), st: Object.assign({}, sc.st || {}) }; }
pgCrewer() { const R = role((this.state || {}).shWho); return R === 'owner' || R === 'gc'; }
pgCancelEntry(e, ent) {
const me = person((this.state || {}).shWho);
this.kitReasonOpen({ title: 'Cancel the ' + ent.kind.toLowerCase() + ' entry, ' + ent.when.split(',')[0], label: 'Why it is cancelled', confirm: 'Cancel the entry', offAct: 'Cancelling the entry', hint: 'The entry stays on the schedule, struck through, with your reason.' }, e,
(r, t) => { const sc = this.pgSched(this.pgFactsNow()); sc.st[ent.id] = Object.assign({}, sc.st[ent.id], { cancelled: true, why: t, by: me.name, at: this.pgStamp() }); this.pgPut({ '1036.sched': sc }); this.shToast(ent.kind + ' entry cancelled', null, true); });
}
pgPermitSave() {
const st = this.state || {}, F = st.pgF || {}, E = {}, R = role(st.shWho), owner = R === 'owner', job = this.pgJob(), me = person(st.shWho);
if (this.shOffline() || (R !== 'owner' && R !== 'gc')) return;
const f = this.pgFactsNow(), pl = this.pgPermitList(f, job), cur = pl[pl.length - 1] || {}, o = this.pgPermitOrder();
const day = (k) => (F[k] && !this.kitDay(F[k]) ? 'Enter a day, like Thu Nov 12.' : '');
const num = (k) => { const t = String(F[k] || '').replace(/[$,\s]/g, ''); return t === '' ? null : Number(t); };
E.req = F.req && (F.req !== 'No' || owner) ? '' : 'Choose whether a permit is required.';
E.reason = F.req === 'No' && !String(F.reason || '').trim() ? 'Say why no permit is needed.' : '';
E.status = F.req === 'Yes' && !F.status ? 'Choose the status.' : '';
['fee', 'cardFee'].forEach((k) => { const v = num(k); E[k] = F.req === 'Yes' && v !== null && !(v >= 0) ? 'Enter the fee as a number, like 85.00.' : ''; });
['applied', 'issued', 'finaled'].forEach((k) => { E[k] = F.req === 'Yes' ? day(k) : ''; });
E.photo = F.req === 'Yes' && o.indexOf(F.status) >= 3 && !cur.postedPhoto && !F.photo ? 'Add a photo of the card in the window.' : '';
const anyI = ['iReq', 'iDay', 'iWin'].some((k) => String(F[k] || '').trim()) || !!F.iRes;
E.iReq = F.req === 'Yes' && anyI ? (!this.kitDay(F.iReq) ? 'Enter the day it was requested, like Thu Nov 12.' : '') : '';
E.iDay = F.req === 'Yes' && anyI ? (!this.kitDay(F.iDay) ? 'Enter the inspection day, like Mon Nov 16.' : '') : '';
E.iRes = F.req === 'Yes' && anyI && !F.iRes ? 'Choose the result.' : '';
if (this.pgBad(E)) return;
const yes = F.req === 'Yes', d = (k) => (yes && F[k] ? this.kitDayText(this.kitDay(F[k])) : '');
const insp = (cur.inspections || []).concat(yes && anyI ? [{ kind: 'Final', requested: this.kitDayText(this.kitDay(F.iReq)), day: this.kitDayText(this.kitDay(F.iDay)), window: String(F.iWin || '').trim() || null, result: F.iRes, by: me.name }] : []);
const rec = { req: F.req, reason: F.req === 'No' ? String(F.reason).trim() : '', status: yes ? F.status : '', authority: yes ? String(F.authority || '').trim() : '', number: yes ? String(F.number || '').trim() : '', fee: yes ? num('fee') : null, cardFee: yes ? num('cardFee') : null,
applied: d('applied'), issued: d('issued'), finaled: d('finaled'), posted: yes && o.indexOf(F.status) >= 3 ? cur.posted || NOW.short : '', postedPhoto: yes && o.indexOf(F.status) >= 3 && (!!cur.postedPhoto || !!F.photo), inspections: yes ? insp : [], by: me.name, at: this.pgStamp() };
this.pgSave(() => { const key = job.slice(2) + '.permits', s = this.pgFactsNow()[key], o2 = { [key]: (Array.isArray(s) ? s : []).concat(rec) };
if (F.pfile) { const fk = 'files.' + job.slice(2), fl = this.pgFactsNow()[fk]; o2[fk] = (Array.isArray(fl) ? fl : []).concat({ name: F.pfile.name, kind: 'Permit', note: '', who: me.name, whoId: me.id, when: 'Nov 14, ' + NOW.time }); }
this.pgPut(o2); this.kitDone('Permit record added: required ' + rec.req + (yes ? ', ' + rec.status : ''), null, true); });
}
pgEntSave() {
const st = this.state || {}, F = st.pgF || {}, E = {}, me = person(st.shWho);
if (this.shOffline() || !this.pgCrewer()) return;
const note = String(F.note || '').trim(), sc = this.pgSched(this.pgFactsNow());
if (F.mode === 'confirm') {
if (this.pgBad({ note: note ? '' : 'Say how you know the customer agreed.' })) return;
const m = this.pgEntries(this.pgFactsNow()).find((x) => x.id === F.id); if (!m) return;
this.pgSave(() => { sc.st[F.id] = Object.assign({}, sc.st[F.id], { confirmedFor: m.when, how: note + (F.file ? ' · file ' + F.file.name : ''), by: me.name, at: this.pgStamp() }); this.pgPut({ '1036.sched': sc }); this.kitDone(m.kind + ' ' + m.when.split(',')[0] + ' confirmed with Chris Jensen', null, true); });
return;
}
const d = this.kitDay(F.day);
E.kind = F.kind ? '' : 'Choose the kind.';
E.day = !d ? 'Enter the day, like Thu Nov 19.' : d <= this.kitToday() ? 'Pick a day after today.' : '';
E.note = F.stat === 'Confirmed' && !note ? 'Say how you know the customer agreed.' : '';
if (this.pgBad(E)) return;
const id = 'a' + Date.now(), when = this.kitDayText(d) + (String(F.time || '').trim() ? ', ' + String(F.time).trim() : '');
this.pgSave(() => { sc.added.push({ id, kind: F.kind, when }); if (F.stat === 'Confirmed') sc.st[id] = { confirmedFor: when, how: note, by: me.name, at: this.pgStamp() };
this.pgPut({ '1036.sched': sc }); this.kitDone(F.kind + ' entry added: ' + when + ', ' + F.stat.toLowerCase(), null, true); });
}
pgWoSave() {
const st = this.state || {}, F = st.pgF || {};
if (this.shOffline() || !this.pgCrewer()) return;
if (this.pgHasMoney(F)) { const E = {}; ['scope', 'dates', 'notes'].forEach((k) => { E[k] = String(F[k] || '').indexOf('$') >= 0 ? 'Remove the amount.' : ''; }); this.pgBad(E, 'Remove the amount: work orders carry no money.'); return; }
const scope = String(F.scope || '').split('\n').map((t) => t.trim()).filter(Boolean);
if (this.pgBad({ scope: scope.length ? '' : 'List at least one scope line.', dates: String(F.dates || '').trim() ? '' : 'Enter the dates.' })) return;
this.pgSave(() => { const f = this.pgFactsNow(), l = this.pgWos(f), v = l[l.length - 1].v + 1, rec = { v, basedOn: 'contract v' + contractNow('P-1036').v, published: this.pgStamp(), by: person(st.shWho).name, scope, dates: String(F.dates).trim(), notes: String(F.notes || '').trim() };
const o = { '1036.workOrders': l.slice(1).concat(rec), '1036.workOrderAccepted': false, '1036.workOrderDeclined': false }; if (v === 2) o['1036.workOrderV2'] = rec;
this.pgPut(o); this.kitDone('Work order v' + v + ' published. Jaran answers again.', null, true); });
}
pgDecSave() {
const st = this.state || {}, F = st.pgF || {}, note = String(F.note || '').trim();
if (this.shOffline() || role(st.shWho) !== 'owner') return;
if (this.pgBad({ state: F.state ? '' : 'Choose what Jaran answered.', note: F.state === 'Declined' && !note ? 'Enter Jaran’s reason.' : '' })) return;
this.pgSave(() => { const f = this.pgFactsNow(), v = this.pgWos(f).slice(-1)[0].v, d = Object.assign({}, f['1036.woDecisions'] || {}), acc = F.state === 'Accepted', at = this.pgStamp(), by = person(st.shWho).name;
d[v] = { state: acc ? 'accepted' : 'declined', note, at, by }; this.pgPut({ '1036.woDecisions': d, ['1036.workOrder' + (acc ? 'Accepted' : 'Declined')]: acc ? 'Recorded ' + at + ' by ' + by + ' on behalf of Jaran' : note });
this.kitDone('Recorded on behalf of Jaran: ' + (acc ? 'accepted' : 'declined') + ' work order v' + v, null, true); });
}
pgAssignSave() {
const st = this.state || {}, F = st.pgF || {};
const job = this.pgJob();
if (this.shOffline() || !this.pgCrewer() || (job !== 'P-1036' && job !== 'P-1039')) return;
if (this.pgBad({ pick: F.pick ? '' : 'Choose a crew record.' })) return;
this.pgSave(() => { this.pgPut({ [job.slice(2) + '.crew']: { who: 'jaran', at: '', why: '' } }); this.kitDone('Jaran assigned to ' + job, null, true); });
}
pgSignSave() {
const st = this.state || {};
if (this.shOffline() || !this.pgMay(st.shWho, 'P-1036')) return;
const m = this.pgLines1036(this.pgFactsNow(), role(st.shWho)), snap = m.L.map((l) => l.key).join('#');
if (m.L.some((l) => l.st !== 'ready')) return;
if (this._pgSnap && this._pgSnap !== snap) { this.setState({ kitStale: true }); return; }
this.kitSave(() => this.kitRun(() => { const rec = { by: person(st.shWho).name, at: this.pgStamp(), wo: m.wo.v, contract: 'v' + m.cur.v, install: m.ins.when.split(',')[0], snap };
this.pgPut({ '1036.signoffs': this.pgSigns(this.pgFactsNow()).concat(rec), '1036.readinessSigned': rec }); this.kitDone('Readiness signed off by ' + rec.by + ', ' + NOW.time, null, true); }));
}
pgFile(e, key) {
const k = key || 'file', f0 = e && e.target && e.target.files ? e.target.files[0] : null, S = this.state || {};
if (!f0) return;
const ok = /^(application\/pdf|image\/jpeg|image\/png)$/.test(f0.type) || /\.(pdf|jpe?g|png)$/i.test(f0.name), mb = f0.size / 1048576;
const err = !ok ? 'This file is not a PDF or photo.' : mb > 50 ? 'Larger than 50 MB.' : '';
this.setState({ pgF: Object.assign({}, S.pgF, { [k]: err ? null : { name: f0.name, size: mb >= 1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(f0.size / 1024)) + ' KB' } }), pgE: Object.assign({}, S.pgE, { [k]: err }), pgMsg: '', shDirty: true });
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
