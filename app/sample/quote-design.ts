// The sample build's Project quote board (logic rewrite, 2026-12-14). The design's own logic for the pinned Survey2-Quote.dc.html, relocated here from
// app/ui/legacy/Survey2-Quote.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no
// legacy file for this board any more). It is hand-owned from here: the live page (app/pages/project/quote/) shares nothing with it and never imported it, and the
// sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  story, setting, WARRANTY, JOBS, NOW, storeGet, person, role,
  own, usd, DOCS, COMPANY, may, PEOPLE, panel, STORY_TIMES,
  PRICE_HOLD,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Survey2-Quote.dc.html', title: 'Project quote', nav: 'pipeline', frame: 'project', tab: 'quote', defaultJob: 'P-1041', area: null };
// PAGE end
export function sampleQuote(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's and the company's names are the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Quote tab (B04a pass A, B04b pass B): the P-1041 version life from preparing to the customer's acceptance, and the locked or draft quotes of
// P-1043, P-1039, P-1036 and P-1032. Recorded facts go to the story store through pgPut, which keeps a state mirror in shStory; everything is read back
// from shStory. Keys kept from pass A: 1041.leftOff, 1041.submitted, 1041.prepared, 1041.approved, 1041.quoteApproved, 1041.validUntil.
// Pass B adds 1041.submitNote, 1041.handed (with handedOver.quote-1041-v<n>), 1041.sendFailed, 1041.signedCopy, 1041.accepted, 1041.v<n>.voided, 1041.v<n>.declined.
pageState() { return { pgView: 0, pgFold: false, pgTp: { price: '', until: '', why: '' }, pgTpE: {}, pgTpOk: {}, pgTpConf: '', pgConfOk: false, pgOffSec: '', pgOffWhy: '', pgOffE: '', pgPr: null, pgPrE: '',
pgSubNote: '', pgAcc: { how: '', note: '' }, pgAccE: '' }; }
pgPut(o) { let m = {}; Object.keys(o).forEach((k) => { m = story(k, o[k]); }); this.setState({ shStory: Object.assign({}, (this.state || {}).shStory, m, o) }); }
// A custom price (delta 3.6, story custom.<ID>: { value, who, when }) is the price in use; without one the registry default is.
pgNum(id) { const c = ((this.state || {}).shStory || {})['custom.' + id]; if (c && typeof c.value === 'number' && c.value > 0) return c.value; return parseFloat(String((setting(id) || {}).value || '').replace(/[^0-9.]/g, '')) || null; }
pgR2(n) { return Math.round(n * 100) / 100; }
// The stored document's fingerprint, worked out the way Document.dc.html works it out, so both pages print the same one.
pgFp(id) {
if (id === 'contract-1039') return '9f3c…e21a';
let a = 2166136261, b = 5381, o = ''; for (let i = 0; i < id.length; i++) { a = Math.imul(a ^ id.charCodeAt(i), 16777619) >>> 0; b = (Math.imul(b, 33) + id.charCodeAt(i)) >>> 0; }
for (let i = 0; i < 12; i++) { a = Math.imul(a ^ (a >>> 13) ^ b, 2246822519) >>> 0; o += (a >>> 28).toString(16); }
return o.slice(0, 4) + '…' + o.slice(-4);
}
// Page sheets clear a standing toast on open: a toast held under the pointer would cover the sheet's buttons.
// Pitch bands of the section pricing table: low (6.99 or lower), at (exactly 7.00), steep (7.01 to 12.00), cross (a range over 7.00), blank, nm (not measured).
pgBand(s) {
if (!s.measured) return 'nm';
const m = String(s.pitch || '').match(/^([\d.]+)(?:\s*(?:-|to)\s*([\d.]+))?\/12$/); if (!m) return 'blank';
const lo = parseFloat(m[1]), hi = m[2] ? parseFloat(m[2]) : lo;
if (lo < 7 && hi >= 7) return 'cross';
return hi < 7 ? 'low' : lo === 7 && hi === 7 ? 'at' : 'steep';
}
// Money as typed: a point for cents, commas only between thousands.
pgMoney(s) {
const t = String(s || '').trim().replace(/^\$/, '').replace(/\s/g, '');
if (!t) return { empty: true };
if (/^\d+,\d{1,2}$/.test(t) || /\.\d{3},\d{1,2}$/.test(t)) return { err: 'Use a point: 8,950.00' };
if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(t)) return { err: 'Enter dollars like 8,950.00' };
const n = Number(t.replace(/,/g, '')); return n > 0 ? { n } : { err: 'Enter an amount above $0.00.' };
}
pgDate(v) {
const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const m = String(v || '').trim().match(/^(?:[A-Za-z]{3,9},?\s+)?([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/), mo = m ? M.indexOf(m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()) : -1;
if (mo < 0) return null;
const d = new Date(Date.UTC(+m[3], mo, +m[2])); if (d.getUTCDate() !== +m[2]) return null;
return { before: d < Date.UTC(2026, 10, 14), text: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + M[mo] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear() };
}
pgYear(t) { const i = t.indexOf(','); return i < 0 ? t + ', 2026' : t.slice(0, i) + ', 2026' + t.slice(i); }
pgFocus(id) { setTimeout(() => { try { const el = document.getElementById(id); if (el) el.focus(); } catch (e) {} }, 30); }
pgWarr(y) { return Number(y) === WARRANTY.other ? y + ' years, the standard other choice' : y + ' years, the company default'; }
// P-1041's sections: the registry plus story 1041.measure (add, edit, correct, retract), the merge PAGE:DOCS secs41 makes.
// Measured = an area and a pitch that does not cross 7.00/12. A draft area stays on the row as a draft.
pgSecs41(F) {
const J = JOBS['P-1041'], ev = Array.isArray(F['1041.measure']) ? F['1041.measure'] : [], n2 = (x) => Number(x).toFixed(2), pt = (p) => (p.lo === p.hi ? n2(p.lo) : n2(p.lo) + ' to ' + n2(p.hi)) + '/12';
const out = J.sections.map((s) => Object.assign({}, s, { key: s.name.split(' ').pop().toLowerCase(), draft: s.measured ? null : s.sq, sq: s.measured ? s.sq : null }));
ev.forEach((e) => { const s = e && out.find((x) => x.key === e.key); if (e && e.t === 'add' && e.rec) out.push(Object.assign({}, e.rec));
else if (s && e.t === 'edit') Object.assign(s, e.set || {}); else if (s && e.t === 'correct') s[e.field] = e.val; else if (s && e.t === 'retract') s[e.field] = null; });
return out.map((s) => { const p = s.pitch && typeof s.pitch === 'object' ? s.pitch : null, ps = p ? pt(p) : s.pitch || null, m = s.sq != null && !!ps && (!p || p.lo === p.hi || p.hi < 7 || p.lo >= 7);
return Object.assign({}, s, { pitch: ps, measured: m, sq: s.sq != null ? s.sq : s.draft != null ? s.draft : null, on: s.on || (m ? NOW.short.replace(/^\w+ /, '') : s.on) }); });
}
pgVers(F) {
const J = JOBS['P-1041'], v1 = J.versions[0], prep = Array.isArray(F['1041.prepared']) ? F['1041.prepared'] : [];
return [{ v: 1, mode: 'typed', typed: v1.price, extras: [], disc: [], notIncl: [], adj: [], secs: ['Front', 'Back'], until: v1.validUntil, warranty: WARRANTY.years, meta: 'House only · approved Fri Nov 13, 4:55 pm · sent by email Fri 5:20 pm · superseded Fri 5:40 pm' },
{ v: 2, mode: 'cash', typed: null, extras: [], disc: [], notIncl: [], adj: [], secs: this.pgSecs41(F).map((s) => s.name), warranty: WARRANTY.years, meta: (((F['1041.approved.v2'] || ((F['1041.approved'] || {}).v === 2 ? F['1041.approved'] : {})).off || (F['1041.leftOff'] || {})[2] || {})['Detached garage'] ? 'Garage left off' : 'Adds the garage') + ' · prepared Fri 5:40 pm' }].concat(prep);
}
pgCalc(x, F) {
// An approved version keeps its snapshot (D112.1): sections, rate, add-on and left-off map as approved; later measures and rates never move it.
const ap = F['1041.approved.v' + x.v] || (F['1041.approved'] && F['1041.approved'].v === x.v ? F['1041.approved'] : null), sn = ap && Array.isArray(ap.secs) ? ap : null;
const J = JOBS['P-1041'], off = sn && sn.off ? sn.off : (F['1041.leftOff'] || {})[x.v] || {}, r0 = this.pgNum(x.mode === 'insurance' ? 'PRC-2' : 'PRC-1'), rate = sn && sn.rate > 0 ? sn.rate : r0;
const p3 = F['setting.PRC-3'], c3 = Number((F['custom.PRC-3'] || {}).value), s3 = Number(p3 && typeof p3 === 'object' ? p3.value : p3), add = sn ? (sn.add > 0 ? sn.add : null) : c3 > 0 ? c3 : s3 > 0 ? s3 : null, l1 = this.pgNum('LAB-1'), l3 = this.pgNum('LAB-3');
const hand = {}; let steep = 0; (x.adj || []).forEach((a) => { if (a.kind === 'labor') hand[a.sec] = a.a; else steep += a.a; });
const live = this.pgSecs41(F), snOf = (n) => sn && sn.secs.find((q) => q && q.name === n);
const secs = !sn ? live.filter((s) => x.secs.indexOf(s.name) >= 0) : live.filter((s) => snOf(s.name) || off[s.name]).concat(sn.secs.filter((q) => q && !live.some((s) => s.name === q.name)))
.map((s) => { const q = snOf(s.name); return q ? Object.assign({}, s, { sq: q.sq, pitch: q.pitch, measured: q.sq != null && !!q.pitch }) : s; });
const rows = secs.map((s) => {
const band = this.pgBand(s), one = band === 'low' || band === 'at' || band === 'steep', base = one ? this.pgR2(s.sq * rate) : null;
const extra = band === 'at' || band === 'steep' ? (add === null ? null : this.pgR2(s.sq * add)) : 0, price = base === null || extra === null ? null : this.pgR2(base + extra);
const hasHand = hand[s.name] !== undefined, labor = hasHand ? hand[s.name] : band === 'low' ? this.pgR2(s.sq * l1) : band === 'at' ? this.pgR2(s.sq * (l1 + l3)) : null;
return { s, band, left: off[s.name] || (sn && !snOf(s.name) ? 'left off' : ''), base, extra, price, labor, hasHand };
});
const inR = rows.filter((r) => !r.left), sum = (l) => l.reduce((t, e) => t + e.a, 0), typed = x.mode === 'typed';
const known = this.pgR2(inR.filter((r) => r.base !== null).reduce((t, r) => t + r.base + (r.extra || 0), 0) + (typed ? 0 : sum(x.extras || []) - sum(x.disc || [])));
const computed = inR.every((r) => r.price !== null) ? known : null;
const sq = (l) => l.reduce((t, r) => t + (r.s.sq || 0), 0).toFixed(2);
return { rows, known, computed, ap, rate, add, total: ap ? ap.price : typed ? x.typed : computed, typedTotal: ap ? !!ap.typed : typed,
nm: inR.filter((r) => r.band === 'nm'), pitch: inR.filter((r) => r.band === 'blank' || r.band === 'cross'), addUnk: !typed && inR.some((r) => r.extra === null),
labor: inR.every((r) => r.labor !== null) ? this.pgR2(inR.reduce((t, r) => t + r.labor, 0) + steep) : null, laborKnown: this.pgR2(inR.filter((r) => r.labor !== null).reduce((t, r) => t + r.labor, 0) + steep),
sqIn: sq(inR.filter((r) => r.s.measured)), sqDraft: sq(inR.filter((r) => !r.s.measured)), sqOff: sq(rows.filter((r) => r.left)), anyDraft: inR.some((r) => !r.s.measured), anyOff: rows.some((r) => r.left) };
}
// The approval snapshot (D112.1), the shape Field-Sales check writes: in-scope sections { name, sq, pitch }, rate, add-on, the left-off map, and (not typed) the extra and discount lines the stored contract prints.
pgSnap(x, F) { const c = this.pgCalc(x, F); return Object.assign({ secs: c.rows.filter((r) => !r.left).map((r) => ({ name: r.s.name, sq: r.s.sq, pitch: r.s.pitch })), rate: c.rate, add: c.add, off: Object.assign({}, (F['1041.leftOff'] || {})[x.v] || {}) },
x.mode === 'typed' ? {} : { extras: (x.extras || []).map((e) => ({ t: e.t, a: Number(e.a) })), disc: (x.disc || []).map((e) => ({ t: e.t, a: Number(e.a) })) }); }
// The record line after a hand-over (D62): the newer of sentByApp.<document id> and handedOver.<document id>, by their order in the story store.
pgSendRec(v, F) {
const doc = 'quote-1041-v' + v;
let list = []; try { const raw = storeGet('rooftec.story.v1'), p = raw ? JSON.parse(raw) : []; if (Array.isArray(p)) list = p; } catch (e) { list = []; }
const at = (k) => { for (let i = list.length - 1; i >= 0; i--) if (list[i] && list[i].k === k) return i; return -1; };
const c = ['sentByApp.' + doc, 'handedOver.' + doc].filter((k) => typeof F[k] === 'string' && F[k]).map((k) => ({ i: at(k), app: k.indexOf('sentByApp') === 0, line: String(F[k]).split(' · ')[0] }));
c.sort((a, b) => b.i - a.i); return c[0] || null;
}
pgStateOf(x, cv, F) {
const acc = F['1041.accepted'];
if (acc && acc.v === x.v) return 'Accepted';
if (F['1041.v' + x.v + '.voided']) return 'Voided';
if (F['1041.v' + x.v + '.declined']) return 'Declined';
if (x.v < cv) return 'Superseded';
if (F['1041.approved'] && F['1041.approved'].v === x.v) return this.pgSendRec(x.v, F) ? 'Sent' : 'Approved';
if (F['1041.v' + x.v + '.returned']) return 'Returned';
return F['1041.submitted'] ? 'Sent for approval' : 'Draft';
}
pgWord(s) { return s === 'Accepted' ? 'Accepted, locked' : s; }
pgPill(s) { return /^(Approved|Sent|Accepted)$/.test(s) ? 'pg-pill is-ok' : /^(Superseded|Voided|Declined)$/.test(s) ? 'pg-pill is-old' : s === 'Returned' ? 'pg-pill is-ret' : 'pg-pill'; }
pgApproved(job, v, kind) {
if (job !== 'P-1041' || kind !== 'quote') return;
const F = Object.assign({}, (this.state || {}).shStory, story()), x = this.pgVers(F).find((y) => y.v === v) || {}, c = this.pgCalc(x, F);
const a = Object.assign({ v, price: c.total, typed: x.mode === 'typed', until: F['1041.validUntil'] || '', warranty: x.warranty || WARRANTY.years, by: person((this.state || {}).shWho).name }, x.secs ? this.pgSnap(x, F) : {});
this.pgPut({ '1041.approved': a, ['1041.approved.v' + v]: a,
'1041.submitted': false, '1041.submitNote': false, 'notice.approval.1041': false });
}
pgReturned(job) { if (job === 'P-1041') this.pgPut({ '1041.submitted': false, 'notice.approval.1041': false }); }
pgOpen(id) { const st = this.state || {}, F = st.shStory || {}; if (id === 'prepare' && role(st.shWho) !== 'gc' && !F['1041.accepted'] && !(role(st.shWho) === 'sales' && F['1041.submitted'])) this.pgPrepOpen(null); }
pgPrepOpen(e) {
const st = this.state || {}, F = st.shStory || {}, vers = this.pgVers(F), x = vers[vers.length - 1], owner = role(st.shWho) === 'owner';
const mode = x.mode === 'typed' && !owner ? 'cash' : x.mode;
this.shOpen('PG-PREP', e && e.currentTarget ? e.currentTarget : null, { shToast: null, pgPrE: '', pgPr: { mode, typed: x.mode === 'typed' && x.typed ? String(x.typed) : '',
extras: (x.extras || []).map((a) => ({ t: a.t, a: String(a.a) })), disc: owner ? (x.disc || []).map((a) => ({ t: a.t, a: String(a.a), why: a.why })) : [],
notIncl: (x.notIncl || []).join('\n'), labSec: 'Front', labA: '', labWhy: '', stA: '', stWhy: '', warranty: Number(x.warranty) || WARRANTY.years } });
}
// Sent history: the Owner sees every row of the job; everyone else, the General contractor too (read only, D2), their own jobs' rows.
pgDelSeen(job, who) { const owner = role(who) === 'owner', gc = role(who) === 'gc'; return ((this.state || {}).kitDel || []).some((r) => r.job === job && (owner || (own(r.job, who) && !(gc && r.kind === 'message')))); } // the kit's K8 rule (rowsDel)
// P-1043, P-1039, P-1036 and P-1032: the quote as the registry holds it. A locked version shows its stored copy; P-1043 shows its draft with no total.
pgOtherVals(out, job, J, F, R, seeAmt) {
const gc = R === 'gc', vs = (J.versions || []).slice(), draft = !vs.length;
if (draft) vs.push({ v: 1, state: 'draft' });
const cur = vs[vs.length - 1], acc = cur.state === 'accepted', rate = J.rate || this.pgNum(J.funding === 'insurance' ? 'PRC-2' : 'PRC-1');
const rows = (J.sections || []).map((s) => ({ label: s.name, sq: s.sq === null || s.sq === undefined ? 'not measured' : s.sq.toFixed(2), pitch: s.measured ? s.pitch : 'not measured',
on: s.measured ? 'measured' + (s.on ? ' ' + s.on : '') : s.note || 'not measured', price: s.measured && this.pgBand(s) === 'low' ? usd(this.pgR2(s.sq * rate)) : 'not measured' }));
const extras = (cur.extras || []).map((e) => ({ t: e.t.charAt(0).toUpperCase() + e.t.slice(1), amt: usd(e.amount) }));
const sqm = (J.sections || []).filter((s) => s.measured).reduce((t, s) => t + s.sq, 0).toFixed(2), nm = (J.sections || []).filter((s) => !s.measured);
const doc = 'quote-' + job.slice(2) + '-v' + cur.v, hasDoc = DOCS.some((d) => d.id === doc), co = J.changeOrder;
const mayCo = !gc && acc, words = { superseded: 'Superseded', accepted: 'Accepted, locked', draft: 'Draft' };
const until = cur.validUntil ? cur.validUntil + (cur.validEntered ? ', entered on this version' : '') : 'not recorded';
const cvLines = [COMPANY.name, COMPANY.legalName + ' · ' + COMPANY.legalAddress, 'Prepared for ' + J.customer + ', ' + (J.addr || 'address not entered'), 'Quote version ' + cur.v + ' · ' + (!acc ? 'Dated: set when the quote is approved' : this.pgYear(cur.approved ? 'Approved ' + cur.approved : 'Accepted ' + cur.accepted))]
.concat((J.sections || []).map((s) => s.measured ? s.name + ': ' + s.sq.toFixed(2) + ' squares, pitch ' + s.pitch : s.name + ': area not measured, pitch not measured'))
.concat(extras.map((e) => 'Extra: ' + e.t + ', ' + e.amt)).concat(['Total: ' + usd(cur.price === undefined ? null : cur.price), 'Price valid until: ' + (cur.validUntil || (draft ? 'not set' : 'not recorded')), 'Page 1 of 1']);
Object.assign(out, { pgOther: true, pgO: {
h: 'Quote, version ' + cur.v, word: words[cur.state] || cur.state, pill: acc ? 'pg-pill is-ok' : 'pg-pill',
line: (J.funding === 'insurance' ? 'Direct rate, insurance' : 'Direct rate, cash') + (seeAmt ? ' · ' + usd(rate) + ' per square' : ''),
locked: acc, lockText: acc ? 'Accepted ' + String(cur.accepted).replace(/^by \w+ /, '') + '. This version never changes. Later changes are change orders.' : '',
mayCo, coHref: 'Project-Production.dc.html#job=' + job + '&s=changes', coLine: co ? 'Change order v' + co.v + ' · ' + co.state : '', hasCo: !!co && !gc,
agrHref: 'Project-Agreement.dc.html#job=' + job, hasAgr: acc && !gc && !!J.agreement,
vers: vs.slice().reverse().map((x) => ({ vl: 'v' + x.v, word: words[x.state] || x.state, cls: x.state === 'accepted' ? 'pg-pill is-ok' : x.state === 'superseded' ? 'pg-pill is-old' : 'pg-pill',
meta: [x.price !== undefined && seeAmt ? usd(x.price) : '', x.approved ? 'approved ' + x.approved : '', x.accepted ? 'accepted ' + x.accepted : '', x.validUntil ? 'price valid until ' + x.validUntil + (x.validEntered ? ' (entered on this version)' : '') : '',
x.state === 'draft' ? (J.quote || 'Draft') : ''].filter(Boolean).join(' · ') || (x.state === 'superseded' ? 'Replaced by a later version' : 'No total') })),
rows, extras, hasExtras: extras.length > 0 && seeAmt, price: seeAmt, sqLine: sqm + ' measured' + (nm.length ? ' · ' + nm.map((s) => s.name.toLowerCase()).join(', ') + ' not measured' : ''),
totalText: usd(cur.price === undefined ? null : cur.price), big: cur.price !== undefined && cur.price !== null ? usd(cur.price) : 'Unknown', draft, known: J.knownSoFar ? usd(J.knownSoFar) : '',
apLine: cur.approved ? 'Approved ' + cur.approved : '', accLine: acc ? 'Accepted ' + cur.accepted : '', untilFull: cur.validUntil ? 'Price valid until ' + until : 'Price valid until: not recorded',
blocks: nm.map((s) => ({ t: ' The ' + s.name.toLowerCase() + ' is not measured. It is ' + (s.note || 'not measured') + '.', href: 'Project-Measure.dc.html#job=' + job + '&s=' + s.name.toLowerCase() })),
apBtn: 'Approve version ' + cur.v + '…', canAp: draft && (R === 'owner' || R === 'pm'), subBtn: 'Submit version ' + cur.v + ' for approval', canSub: draft && R === 'sales',
subWhy: nm.length ? 'Measure the ' + nm[0].name.toLowerCase() + ' or leave it off first.' : '',
cv: seeAmt && !gc, cvCap: acc ? 'Stored copy. Fingerprint ' + this.pgFp(doc) + ' is bound to version ' + cur.v + '.' : 'Exactly what will print. Draft values, costs and setting codes never print.',
cvLines: cvLines.map((t) => ({ t })), cvBad: draft ? [{ t: 'Total: unknown. An unknown total never goes to a customer.' }].concat(nm.map((s) => ({ t: s.name + ' is not measured. A section that is not measured never prints.' }))) : [],
cvHasBad: draft, cvHref: 'Document.dc.html#doc=' + doc + (acc ? '' : '&preview=1') + '&from=Survey2-Quote.dc.html', cvLink: hasDoc } });
}
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, R = role(who), owner = R === 'owner', pm = R === 'pm', gc = R === 'gc', sales = R === 'sales', me = person(who);
const job = st.kitJob || PAGE.defaultJob, J = JOBS[job] || {}, mine = own(job, who), F = st.shStory || {}, offline = this.shOffline();
const am = may(who, 'amounts'), seeAmt = am === 'do' || am === 'read' || (am === 'own' && mine);
const grant = !!F['grant.' + me.id + '.seesCosts'], rates = may(who, 'cost') !== 'none' || grant, costs = !gc && (may(who, 'cost') === 'do' || grant), margin = !gc && may(who, 'margin') !== 'none';
const others = ['P-1043', 'P-1039', 'P-1036', 'P-1032'], full = job === 'P-1041' && (seeAmt || gc), busy = !!st.kitBusy, pn = this.shPanel();
const out = { pgOwner: owner, pgSales: sales, pgRep: sales || pm, pgGc: gc, pgNoGc: !gc, pgAmt: seeAmt && !gc, pgCosts: costs, pgMargin: margin, pgOffline: offline, pgTrue: true, pgFull: full, pgNmWhat: costs ? 'Pitch, customer price and labor' : 'Pitch and customer price',
pgOther: false, pgNotOwn: !seeAmt && !gc, pgEmpty: false, pgO: { rows: [], vers: [], extras: [], blocks: [], cvLines: [], cvBad: [] },
pgT: { noH: 'This quote belongs to ' + (PEOPLE[J.accountable] || { name: OWNER }).name, noP: (PEOPLE[J.accountable] || { name: OWNER }).name + ' is accountable for ' + job + '. Quote amounts and quote controls show only on your own jobs.' }, pgOverHref: 'Survey2-Project.dc.html#job=' + job, pgAskNote: owner ? 'The reply draft waiting for you gives no number. It is overdue, and it goes out only when you send it.' : 'The reply draft gives no number. It is overdue and waits for Carson’s OK.', pgSheetOff: offline || busy,
pgTicks: [4, 5, 6, 7, 8, 9, 10, 11, 12].map((p) => ({ left: ((p - 4) / 8 * 100) + '%', label: p + '/12', shift: p === 4 ? '0' : p === 12 ? '-100%' : '-50%', cls: 'pg-tk' + ([5, 9, 11].includes(p) ? ' is-mn' : '') })),
// Sent history panel states (K2) and the kit's delivery rows of this job: with actions for the office and sales, read only for the General contractor.
pgShReady: pn.ready, pgShFirst: pn.first, pgShLoading: pn.loading, pgShUnavail: pn.unavailable, pgShRetry: pn.retry, pgAsOf: pn.offline, pgShFirstText: (panel('Sent history (Quote)') || {}).first || 'Nothing sent yet.',
pgPage: [], pgSigned: [],
pgShNone: (J.versions || []).some((v) => v.state === 'accepted') && job !== 'P-1041' ? 'No hand-over is on file for this job.' : 'Nothing sent yet.' };
Object.assign(out, { pgShowPlan: true, pgShowScale: true, pgShowInsp: true, pgShowAsk: true, pgShowMat: true, pgWarrShow: true, pgPrAdjShow: true, pgTpFloorShow: true, pgTpFloorText: 'not checked · PRC-7', pgPrStLab: 'Steep add-on for the 7.00/12 section, dollars', pgFoldText: 'A job at or above 7.00/12 can be approved only with a typed price until the pitch add-on is set. The typed price replaces the computed total.', pgPlanStreet: 'S Larkspur Ave', pgAskWho: 'Morgan Tate · Thu Nov 12, 7:05 pm', pgInspLink: 'Open P-1041 inspection notes',
pgReturnLabel: 'Return to Gabe…', pgHoldRepText: 'Carson enters the date.', pgSubSentText: 'Sent to Carson for approval · 10:24 am', pgAsOfText: NOW.asOf, pgOhChip: 'unknown · Per-job overhead cap · PRC-8 · Carson',
pgSubNotePh: 'Can you set a price for the steep front?', pgOffWhyPh: 'Customer wants the garage left', pgHrefTotal: '#job=P-1041&s=total', pgHrefAgr: 'Project-Agreement.dc.html#job=P-1041&from=accepted', pgHrefCo: 'Project-Production.dc.html#job=P-1041&s=changes',
pgHrefGar: 'Project-Measure.dc.html#job=P-1041&s=garage', pgHrefMeas: 'Project-Measure.dc.html#job=P-1041', pgHrefChk: 'Project-Measure.dc.html#job=P-1041&s=checklist' });
const ownSeen = this.pgDelSeen(job, who);
out.pgDelNone = !ownSeen;

// Other jobs: P-1043's draft and the three locked quotes; any other job has no quote version yet.
if (!full) {
if (others.indexOf(job) >= 0 && (seeAmt || gc)) this.pgOtherVals(out, job, J, F, R, seeAmt);
else if (seeAmt || gc) out.pgEmpty = true;
out.pgDelNone = !ownSeen;
return Object.assign(out, { pgV: { rows: [], pills: [], blocks: [], lines: [], adj: [] }, pgVerList: [], pgCmp: { rows: [], what: [] }, pgHist: [], pgCv: { lines: [], bad: [] }, pgRec: {},
pgTp: {}, pgTpE: {}, pgTpBad: {}, pgTpIn: {}, pgTpOk: {}, pgPr: {}, pgPrIn: {}, pgPrModes: [], pgPrExtras: [], pgPrDisc: [], pgPrFixed: [], pgPrSecs: [], pgPrWarr: [], pgAcc: {}, pgAccHow: [], pgMore: [] });
}

// P-1041: versions, the one being read, its figures and its state
const vers = this.pgVers(F), cur = vers[vers.length - 1], cv = cur.v, view = vers.find((y) => y.v === st.pgView) || cur, x = view;
const c = this.pgCalc(x, F), state = this.pgStateOf(x, cv, F), editable = !gc && x.v === cv && (state === 'Draft' || state === 'Sent for approval');
const sub = !!F['1041.submitted'] && x.v === cv && state === 'Sent for approval', ret = F['1041.v' + x.v + '.returned'], acc = F['1041.accepted'] && typeof F['1041.accepted'] === 'object' ? F['1041.accepted'] : null;
const label = (n) => ({ Front: 'Main house, front', Back: 'Main house, back' }[n] || n);
const mHref = (r) => 'Project-Measure.dc.html#job=P-1041' + (r.s.name === 'Detached garage' ? '&s=garage' : '');
const blocks = c.nm.map((r) => ({ nm: true, mHref: mHref(r), text: ' ' + (r.s.name === 'Detached garage' ? 'the detached garage' : label(r.s.name)) + ' is not measured.', lock: offline || (sales && sub), leave: (e) => this.shOpen('PG-OFF', e.currentTarget, { shToast: null, pgOffSec: r.s.name, pgOffWhy: '', pgOffE: '' }) }))
.concat(c.addUnk ? [{ prc3: true }] : []).concat(c.pitch.map((r) => ({ pitch: true, text: ' ' + label(r.s.name) + (r.band === 'cross' ? ' crosses the steep threshold, so it prices as unknown.' : ': pitch not entered.') })));
const nBlk = blocks.length, modeText = { cash: 'Direct rate, cash', insurance: 'Direct rate, insurance', typed: 'Typed final price' };
const lo = F['1041.leftOff'] || {};
const setLeft = (map, undoMap, text) => { this.pgPut({ '1041.leftOff': map }); this.shToast(text, () => this.pgPut({ '1041.leftOff': undoMap })); };
const pills = [{ cls: this.pgPill(state), text: state === 'Returned' ? 'Returned: ' + ret : this.pgWord(state) }];
if (state === 'Sent for approval') pills.push({ cls: 'pg-pill', text: owner || pm ? 'Waiting on Carson · sent 10:24 am' : 'Sent to Carson for approval · 10:24 am' });
if (state === 'Approved' || state === 'Sent' || (state === 'Accepted' && x.v === (F['1041.approved'] || {}).v)) pills.push({ cls: 'pg-pill is-ok', text: F['1041.quoteApproved'] || STORY_TIMES['1041.quoteApproved'] });
const until = x.v === 1 ? x.until : c.ap && c.ap.until ? c.ap.until : x.v === cv && typeof F['1041.validUntil'] === 'string' ? F['1041.validUntil'] : '';
const total = c.total, known = total !== null && total !== undefined, otherAcc = acc && acc.v !== x.v;
const nmW = c.nm.length ? 'the ' + c.nm[0].s.name.toLowerCase() : '';
const apWhy = otherAcc ? 'Another version was accepted meanwhile.' : !known ? 'An unknown total is never approved.' : c.nm.length ? 'Measure ' + nmW + ' or leave it off first.' : offline ? 'Approving needs a connection. Nothing was saved.' : '';
const notMeasuredWhy = 'Measure ' + (nmW || 'the garage') + ' or leave it off first. A typed price covers measured sections only.';
const lines = (x.mode === 'typed' ? [] : (x.extras || []).map((e) => ({ kind: 'Extra', t: e.t, amt: usd(e.a) })).concat((x.disc || []).map((e) => ({ kind: 'Discount', t: e.t, amt: usd(-e.a) }))));
const adj = costs ? (x.adj || []).map((a) => ({ t: (a.kind === 'labor' ? 'Labor entered by hand, ' + label(a.sec) : 'Steep add-on, ' + label('Front')) + ' · ' + a.why, amt: usd(a.a) })) : [];
const supBy = vers.find((y) => y.v === x.v + 1);
const subWhy = sub ? '' : c.nm.length ? 'Measure ' + nmW + ' or leave it off first.' : offline ? '' : 'Carson approves every version and sets the price: a typed final price, or the pitch add-on.';
const apv = (F['1041.approved'] || {}).v, apState = apv ? this.pgStateOf(vers.find((y) => y.v === apv) || { v: apv }, cv, F) : '', rec = apv ? this.pgSendRec(apv, F) : null;
const sendable = state === 'Approved' || state === 'Sent', warr = Number(x.warranty) || WARRANTY.years;

out.pgT = { qh: 'Quote, version ' + x.v, old: 'Version ' + x.v + ' is ' + state.toLowerCase() + '. You are reading it as it was; nothing on it changes.', back: 'Back to version ' + cv,
prepBtn: 'Prepare version ' + (cv + 1) + '…', prepH: 'Prepare version ' + (cv + 1), prepNote: 'Prepare version ' + (cv + 1) + ' freezes today’s inputs. Carson approves it before it goes to the customer.',
retNext: 'Gabe prepares version ' + (cv + 1) + ' with the change. A returned version is never approved.', apBtn: 'Approve version ' + x.v + '…',
wdNote: 'Withdrawing makes version ' + x.v + ' a draft again, so you can change it.', from: 'Starts from version ' + cv + ': ', more: 'More actions for version ' + x.v,
accH: 'Record acceptance of version ' + x.v, accBtn: busy ? 'Recording…' : 'Record acceptance', hist: 'Version history, P-1041' };
out.pgFoldX = st.pgFold ? 'true' : 'false'; out.pgFold = !!st.pgFold;
out.pgV = { v: x.v, pills, old: x.v !== cv, showBlk: editable && nBlk > 0, blkText: 'Blocked, ' + nBlk + (nBlk === 1 ? ' reason' : ' reasons'), ready: editable && nBlk === 0 && state === 'Draft',
modeText: modeText[x.mode], hasRate: x.mode !== 'typed' && !gc, rate: usd(c.rate),
lineNote: '· ' + (x.v === cv ? 'v' + (cv - 1) + ' superseded' : 'superseded by v' + (supBy || cur).v),
addUnk: c.add === null, hasGarage: c.rows.some((r) => r.s.name === 'Detached garage'), garageLab: (c.rows.find((r) => r.s.name === 'Detached garage') || {}).left ? 'Left off' : ((c.rows.find((r) => r.s.name === 'Detached garage') || {}).s || {}).measured ? 'Measured' : 'Draft, not measured',
rows: c.rows.map((r) => ({ label: label(r.s.name), sq: r.s.sq == null ? 'not measured' : r.s.sq.toFixed(2), pitch: r.s.measured ? r.s.pitch || 'not entered' : 'not measured',
on: r.left ? 'left off version ' + x.v : r.s.measured ? 'measured ' + r.s.on : r.s.draft != null ? 'draft from the aerial photo, never on a customer document' : r.s.sq == null ? 'not measured: no area yet' : !r.s.pitch ? 'not measured: no pitch yet' : 'not measured',
known: !r.left && r.price !== null, priceT: usd(r.price), addon: !r.left && r.base !== null && r.extra === null, baseT: usd(r.base), nm: !r.left && r.band === 'nm', nmG: !r.left && r.band === 'nm' && r.s.name === 'Detached garage', nmO: !r.left && r.band === 'nm' && r.s.name !== 'Detached garage',
unk: !r.left && (r.band === 'blank' || r.band === 'cross'), unkText: r.band === 'cross' ? 'Crosses the steep threshold: this section prices as unknown' : 'unknown',
left: r.left, leftText: 'Excluded: ' + r.left, canBack: !!r.left && editable && !(sales && sub), gcText: r.left ? 'Excluded: ' + r.left : r.s.measured ? 'In scope' : 'In scope, not measured',
back: () => { const was = lo[x.v] || {}, now = Object.assign({}, was); delete now[r.s.name]; setLeft(Object.assign({}, lo, { [x.v]: now }), lo, label(r.s.name) + ' is back on version ' + x.v); },
chip: (e) => this.kitSetOpen('PRC3', e, 'The front section’s pitch add-on stays unknown, so its price and the total are unknown.'),
laborT: r.left ? 'not in scope' : r.labor !== null ? usd(r.labor) : r.band === 'nm' ? 'not measured' : 'unknown', hand: r.hasHand })),
lines: gc ? [] : lines, adj, hasAdj: adj.length > 0,
sqLine: c.sqIn + ' measured' + (c.anyDraft ? ' + ' + c.sqDraft + ' draft' : '') + (c.anyOff ? ' · ' + c.sqOff + ' left off' : ''),
totalKnown: known, totalText: usd(total), totalLink: !known && nBlk > 0 && editable, totalBare: !known && !(nBlk > 0 && editable), blkLink: 'unknown · ' + nBlk + (nBlk === 1 ? ' block' : ' blocks'),
laborText: c.labor !== null ? usd(c.labor) : 'unknown: ' + (c.nm.length ? nmW + ' is not measured' : 'a section has no labor rate'),
bigText: known ? usd(total) : 'Unknown', typedLab: known && c.typedTotal, knownLine: !known, knownText: usd(c.known), knownWhat: ' base on measured squares' + (lines.length ? ', with extras and discounts.' : '.'),
apprLine: x.v === 1 ? 'Approved by Carson, Fri Nov 13, 4:55 pm' : pills[1] && /^Approved/.test(pills[1].text) ? pills[1].text : '',
storedLine: x.v === 1 ? 'Sent by email Fri 5:20 pm. The stored document never changes.' : 'The customer document is stored with its fingerprint. It never changes.',
untilLine: !!until, untilFull: ' Price valid until ' + until + (x.v === cv ? ', typed on this version.' : ', entered on this version.'), warrLine: 'Workmanship warranty: ' + this.pgWarr(warr),
retLine: state === 'Returned' ? 'Returned to Gabe: ' + ret : '', supLine: x.v < cv && state === 'Superseded' ? 'Superseded by version ' + supBy.v + '. It can no longer be approved or accepted.' : '',
endLine: state === 'Voided' ? 'Voided: ' + F['1041.v' + x.v + '.voided'] + '. It can no longer be sent or accepted.' : state === 'Declined' ? 'Declined by the customer: ' + F['1041.v' + x.v + '.declined'] + '.' : '',
noteLine: sub && (owner || pm) && F['1041.submitNote'] && F['1041.submitNote'].t ? 'Note from ' + F['1041.submitNote'].by + ': “' + F['1041.submitNote'].t + '”' : '',
showBlocks: editable, blocks,
apActs: (owner || pm) && editable, apOff: !known || c.nm.length > 0 || offline || busy || !!otherAcc, apWhy,
tpOff: c.nm.length > 0 || offline || busy, tpWhy: c.nm.length ? notMeasuredWhy : offline ? 'Approving needs a connection. Nothing was saved.' : '',
salesActs: sales && editable, subNot: !sub, subYes: sub, subOff: c.nm.length > 0 || offline || busy, subWhy,
offLine: (sub ? 'Withdrawing' : 'Submitting for approval') + ' needs a connection. Nothing was saved.' };

// The garage box follows its label: solid once measured (the legend's solid), dashed with the hatch while a draft or left off.
out.pgV.garStyle = 'position:absolute;top:27%;height:50%;box-sizing:border-box;' + (out.pgV.garageLab === 'Measured' ? 'border:2px solid #1E3A5F;background:#E6EDF6;' : 'border:2px dashed #475569;background:linear-gradient(135deg,#B6C1CC 8%,#FFFFFF 8% 50%,#B6C1CC 50% 58%,#FFFFFF 58%) 0 0/12px 12px;') + 'display:flex;align-items:center;justify-content:center;padding:0 6px';
// The price-hold banner (D67): with CLK-10 set it shows only on an approved version that has no valid-until date.
const holdUnset = !this.kitIsSet(setting('CLK-10') || {}), apNoDate = sendable && !until;
out.pgHoldShow = !gc && x.v === cv && ((holdUnset && !until && editable) || apNoDate);
out.pgHold = { text: apNoDate ? PRICE_HOLD.noDate : PRICE_HOLD.text, chip: !apNoDate, enter: !apNoDate && (owner || pm), rep: !apNoDate && sales };
out.pgPlanAria = 'Top-down roof plan, not to scale. Main house: back and front sections on either side of the ridge, both measured.' + (out.pgV.hasGarage ? ' Detached garage to the east: ' + (out.pgV.garageLab === 'Left off' ? 'left off this version.' : out.pgV.garageLab === 'Measured' ? 'measured.' : 'a draft that is not measured.') : '') + ' Areas' + (gc ? ' and pitches are' : ', pitches and prices are') + ' in the table below.';
const l1 = this.pgNum('LAB-1'), l13 = l1 === null || this.pgNum('LAB-3') === null ? null : l1 + this.pgNum('LAB-3');
out.pgPitchLow = rates ? 'Where the back sits. Labor ' + usd(l1) + ' per square (LAB-1), no add-on.' : 'Where the back sits. No add-on.';
out.pgPitchAt = rates ? 'Where the front sits. It counts as steep: labor is ' + usd(l13) + ' per square (LAB-1 plus LAB-3), and the customer pitch add-on applies.' : 'Where the front sits. It counts as steep, so the customer pitch add-on applies.';
const gar = (c.rows.find((r) => r.s.name === 'Detached garage') || {}).s || this.pgSecs41(F).find((s) => s.name === 'Detached garage') || {};
out.pgGarPitch = gar.measured ? 'Garage · ' + gar.sq.toFixed(2) + ' sq · measured at ' + gar.pitch + (parseFloat(gar.pitch) >= 7 ? ', steep: the pitch add-on applies' : ', below 7.00/12: no add-on') : 'Garage · ' + (gar.sq == null ? 'area not measured' : gar.sq.toFixed(2) + ' sq') + ' · pitch not measured, could be anywhere on this line';
out.pgScaleAria = 'Number line of pitch from 4 over 12 to 12 over 12, in three bands. Below 7.00 over 12: the back section sits at 6.00 over 12. Exactly 7.00 over 12, which counts as steep: the front section sits here. Steeper than 7.00 over 12: the section prices as unknown. ' + (gar.measured ? 'The garage is measured at ' + gar.pitch.replace('/12', ' over 12') + '.' : 'The garage pitch is not measured and could be anywhere on the line.');
out.pgGarWalk = gar.measured ? 'Garage not walked on Nov 9; measured since: ' + gar.sq.toFixed(2) + ' sq at ' + gar.pitch + '.' : 'Garage not walked: measure it on the next visit.';
out.pgPitchSteep = rates ? 'Labor has no rate here unless it is entered by hand for the section, and the pitch add-on applies.' : 'The pitch add-on applies, and the section prices as unknown until it is set.';
out.pgChipPrc3 = (e) => this.kitSetOpen('PRC3', e, 'The front section is at 7.00/12, so its pitch add-on and the quote total stay unknown.');
out.pgChipPrc10 = (e) => this.kitSetOpen('PRC10', e, 'The soft decking by the chimney cannot be priced on this quote, so it goes through a change order.');
out.pgChipMat4 = (e) => this.kitSetOpen('MAT4', e, 'The West store price for this shingle is unknown, so the material cost here is unknown.');
out.pgModel = (e) => this.kitOpen('P-34', e, {}, { kitFor: 'P-1041' });
const md = this.kitModelOf('P-1041');
Object.assign(out, { pgMNone: !md.has, pgMHas: md.has, pgMAria: 'Model of 4812 S Larkspur Ave', pgMBg: 'display:block;flex:1 1 auto;width:100%;height:150px;background:center/contain no-repeat url(' + (md.src || '') + ')' });
out.pgPhoto = (e) => this.kitOpen('P-32', e, { i: 5 }, { kitPhotoJob: 'P-1041', kitPick: false });
out.pgBackCur = () => { this.setState({ pgView: 0 }); this.pgFocus('pg-qh'); };
out.pgVerList = vers.slice().reverse().map((y) => { const s = this.pgStateOf(y, cv, F), on = y.v === x.v;
return { v: y.v, vl: 'v' + y.v, word: this.pgWord(s), cls: this.pgPill(s), pressed: on ? 'true' : 'false',
aria: 'Version ' + y.v + ', ' + this.pgWord(s) + (on ? ', showing' : ', show it read-only'),
meta: (y.v === 1 ? (seeAmt ? 'Typed final price ' + usd(y.typed) + ' · ' : '') + y.meta : y.meta || 'Prepared ' + y.at + ' by ' + y.by + ' · ' + modeText[y.mode]) + (F['1041.v' + y.v + '.returned'] ? ' · returned: ' + F['1041.v' + y.v + '.returned'] : ''),
pick: () => { if (on) return; this.setState({ pgView: y.v === cv ? 0 : y.v, pgFold: false }); } }; });

// Owner and Project manager: approve (P-40) and return (P-41); the Owner alone types a final price (P-43)
out.pgApOpen = (e) => this.kitOpen('P-40', e, {}, { kitAppr: { job: 'P-1041', v: cv, kind: 'quote', total, ids: [cur.mode === 'insurance' ? 'PRC-2' : 'PRC-1', 'PRC-3'] } });
out.pgReturn = (e) => this.kitReturnOpen({ job: 'P-1041', v: cv, kind: 'quote', to: 'Gabe' }, e);
out.pgFoldToggle = () => { const s0 = S(), tp0 = s0.pgTp || {}, d0 = !s0.pgFold && !tp0.until ? (this.kitSsDefaults('P-40', s0, me) || {}).until || '' : tp0.until;
this.setState({ pgFold: !s0.pgFold, pgTp: Object.assign({}, tp0, { until: d0 }) }); };
const tp = st.pgTp || {}, tpE = st.pgTpE || {};
out.pgTp = tp; out.pgTpE = tpE; out.pgTpBad = { price: tpE.price ? 'true' : 'false', until: tpE.until ? 'true' : 'false' };
out.pgUntilHelp = holdUnset ? 'Required, because this has no default:' : 'Starts at ' + parseInt(setting('CLK-10').value, 10) + ' days. Change it for this version if you need to.';
out.pgTpIn = {}; ['price', 'until', 'why'].forEach((k) => { out.pgTpIn[k] = (ev) => this.setState({ pgTp: Object.assign({}, S().pgTp, { [k]: ev.target.value }), pgTpE: {} }); });
out.pgTpGo = (e) => {
const t = S().pgTp || {}, m = this.pgMoney(t.price), d = this.pgDate(t.until), E = {};
if (m.empty) E.price = 'Enter the final price.'; else if (m.err) E.price = m.err;
if (!t.until) E.until = 'Enter the date the price is valid until.'; else if (!d) E.until = 'Enter a date like Nov 21, 2026.'; else if (d.before) E.until = 'The date cannot be before today, Sat Nov 14.';
if (E.price || E.until) { E.msg = 'Not approved yet. ' + (E.price || E.until); this.setState({ pgTpE: E }); this.pgFocus(E.price ? 'pg-f-price' : 'pg-f-until'); return; }
const cost = c.laborKnown;
this.shOpen('PG-TP', e.currentTarget, { shToast: null, pgTpConf: '', pgTpOk: { v: cv, vText: 'Quote v' + cv + ' · P-1041', price: m.n, priceT: usd(m.n), until: d.text, why: String(t.why || '').trim(), costT: usd(cost), costWhat: 'labor on the measured sections; materials unknown (West store price, MAT-4)' } });
};
out.pgTpOk = st.pgTpOk || {}; out.pgTpLabel = busy ? 'Approving…' : 'Approve'; out.pgTpConf = st.pgTpConf || '';
out.pgTpReload = () => { this.setState({ pgConfOk: true, pgTpConf: '' }); this.pgFocus('pg-tp-h'); };
out.pgTpApprove = () => {
if (this.shOffline()) return;
if ((this.props || {}).conflict && !S().pgConfOk) { this.setState({ pgTpConf: 'Another version was accepted meanwhile. Nothing was approved. Reload to see the quote as it is now.' }); return; }
this.kitRun(() => { const t = S().pgTpOk || {}, y = vers.find((q) => q.v === t.v) || {}, a = Object.assign({ v: t.v, price: t.price, typed: true, until: t.until, why: t.why, warranty: Number(y.warranty) || WARRANTY.years, by: me.name }, y.secs ? this.pgSnap(y, F) : {});
this.pgPut({ '1041.quoteApproved': STORY_TIMES['1041.quoteApproved'], '1041.validUntil': t.until, '1041.approved': a, ['1041.approved.v' + t.v]: a,
'1041.submitted': false, '1041.submitNote': false, 'notice.approval.1041': false });
this.setState({ pgFold: false, pgTp: { price: '', until: '', why: '' }, pgTpE: {} });
this.kitDone('Quote v' + t.v + ' for P-1041 approved by Carson, 10:31 am at ' + usd(t.price) + '. Price valid until ' + t.until + '. The customer document is stored.', null, true); });
};

// Sales: submit for approval, with one optional note to the approver (D54), and withdraw the request
out.pgSubLabel = busy ? 'Submitting…' : 'Submit version ' + x.v + ' for approval';
out.pgSubNote = st.pgSubNote || ''; out.pgSubNoteIn = (ev) => this.setState({ pgSubNote: ev.target.value });
out.pgSubmit = () => { if (this.shOffline()) return; this.kitRun(() => { const t = String(S().pgSubNote || '').trim();
this.pgPut({ '1041.submitted': STORY_TIMES['1041.submitted'], '1041.submitNote': t ? { by: me.name.split(' ')[0], t } : false, 'notice.approval.1041': { text: me.name + ' sent quote v' + cv + ' for P-1041 for your approval', where: 'Quote', href: 'Survey2-Quote.dc.html#job=P-1041' } });
this.setState({ pgSubNote: '' }); this.shToast('Sent to Carson for approval · 10:24 am', null, true); }); };
out.pgWithdraw = () => { if (this.shOffline()) return; this.pgPut({ '1041.submitted': false, '1041.submitNote': false, 'notice.approval.1041': false }); this.shToast('Request withdrawn. Version ' + cv + ' is a draft again.'); };
out.pgSubMine = sub && F['1041.submitNote'] && F['1041.submitNote'].t ? 'Your note: “' + F['1041.submitNote'].t + '”' : '';

// P-45 leave a section off
const offName = st.pgOffSec === 'Detached garage' ? 'detached garage' : label(st.pgOffSec || '').toLowerCase();
out.pgT.offH = 'Leave the ' + offName + ' off version ' + cv; out.pgOffWhy = st.pgOffWhy || ''; out.pgOffE = st.pgOffE || ''; out.pgOffBad = st.pgOffE ? 'true' : 'false';
out.pgOffLabel = busy ? 'Leaving it off…' : 'Leave it off';
out.pgOffIn = (ev) => this.setState({ pgOffWhy: ev.target.value, pgOffE: '', shDirty: true });
out.pgOffGo = () => {
const why = String(S().pgOffWhy || '').trim();
if (this.shOffline()) return;
if (!why) { this.setState({ pgOffE: 'Enter why it is left off. It prints on the quote.' }); this.pgFocus('pg-f-off'); return; }
this.kitRun(() => { const sec = S().pgOffSec, was = lo[cv] || {}; this.pgPut({ '1041.leftOff': Object.assign({}, lo, { [cv]: Object.assign({}, was, { [sec]: why }) }) });
this.kitDone('The ' + offName + ' is left off version ' + cv + '. It prints under Work not included.', () => this.pgPut({ '1041.leftOff': lo })); });
};

// Hand-over (delta 10.3, D62): an approved version has "Send by email" and "Send by text" (both open the send sheet P-31), then the record line.
// A version that is not approved has neither. Only versions 1 and 2 have a customer copy in the document list.
const docX = 'quote-1041-v' + x.v, hasDoc = DOCS.some((d) => d.id === docX), recX = this.kitDocRec(docX);
out.pgSend = { show: !gc && x.v === cv && sendable && hasDoc, open: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: docX } }),
paper: !gc && x.v === cv && sendable && !hasDoc, paperText: 'Version ' + x.v + ' has no customer copy in the document list to send. Hand it over on paper and record it in Sent history.',
rec: recX, hasRec: !!recX && !gc,
wait: !gc && x.v === cv && /^(Draft|Sent for approval|Returned)$/.test(state), waitText: 'Carson, an Admin or a Project manager approves a version before it goes to a customer.' };

// Record acceptance (P-44, Owner) after a confirmed send; a signed copy (K7) from anyone who handed it over.
const untilD = this.pgDate(until), expired = !!(untilD && untilD.before);
const signed = F['1041.signedCopy'] && F['1041.signedCopy'].v === x.v ? F['1041.signedCopy'] : null;
out.pgAccShow = owner && state === 'Sent'; out.pgSend.emailCls = out.pgAccShow ? 'sv-btn sv-f' : 'sv-btn sv-pri sv-f'; out.pgAccOff = !until || expired || offline || busy;
out.pgAccWhy = !until ? 'This version has no valid-until date. Prepare a new version.' : expired ? 'This version has expired.' : offline ? 'Recording acceptance needs a connection. Nothing was saved.' : '';
out.pgAccOpen = (e) => { this._shFocusSel = '#pg-acc-how .kit-opt'; this.shOpen('PG-ACC', e.currentTarget, { shToast: null, pgAcc: { how: '', note: '' }, pgAccE: '' }); };
out.pgSignShow = !gc && state === 'Sent' && !signed; out.pgSignLabel = owner ? 'Attach a signed copy…' : 'Attach a signed copy for Carson…';
out.pgSign = (e) => this.kitEvOpen({ what: 'Signed copy of quote v' + x.v + ', P-1041', version: x.v, confirm: 'Save the signed copy' }, e,
(r) => this.pgPut({ '1041.signedCopy': { v: x.v, by: me.name.split(' ')[0], came: r.came, when: r.when, file: r.file ? r.file.name : '' } }));
const accA = st.pgAcc || {};
out.pgAcc = { v: x.v, until: until || 'not set', signed: signed ? 'Signed copy from ' + signed.by + ' · ' + signed.came + ' · ' + signed.when : 'No signed copy is attached. One can be attached with “Attach a signed copy…” before recording.', note: accA.note || '' };
out.pgAccVer = 'Quote v' + x.v + ' · P-1041';
out.pgAccE = st.pgAccE || '';
out.pgAccHow = ['Signed paper', 'Email reply', 'Text reply', 'In person'].map((h) => ({ label: h, pressed: accA.how === h ? 'true' : 'false', pick: () => this.setState({ pgAcc: Object.assign({}, S().pgAcc, { how: h }), pgAccE: '', shDirty: true }) }));
out.pgAccNoteIn = (ev) => this.setState({ pgAcc: Object.assign({}, S().pgAcc, { note: ev.target.value }), shDirty: true });
out.pgAccGo = () => {
const a = S().pgAcc || {};
if (this.shOffline() || !until || expired) return;
if (!a.how) { this.setState({ pgAccE: 'Choose how the customer accepted.' }); this.pgFocus('pg-acc-how'); return; }
this.kitRun(() => {
this.pgPut({ '1041.accepted': { v: x.v, how: a.how, note: String(a.note || '').trim(), at: STORY_TIMES['1041.accepted'], by: me.name, signed: !!signed } });
this.setState({ pgView: 0 });
this.kitDone('Acceptance of quote v' + x.v + ' recorded, ' + STORY_TIMES['1041.accepted'] + '. Version ' + x.v + ' is locked.', null, true, { href: 'Project-Agreement.dc.html#job=P-1041&from=accepted', label: 'Prepare the agreement' }); });
};
out.pgAccLock = state === 'Accepted';
out.pgAccBanner = acc ? 'Accepted Nov 14. This version never changes. Later changes are change orders.' : '';
out.pgAccLine = acc && acc.v === x.v ? 'Accepted: ' + acc.how.toLowerCase() + ' · recorded Nov 14, ' + acc.at + ' by ' + acc.by + (acc.note ? ' · ' + acc.note : '') : '';
out.pgAgr = !gc && state === 'Accepted';

// Void and Mark declined (P-42, Owner) in the ⋯ menu of the current version
const canEnd = owner && x.v === cv && /^(Draft|Sent for approval|Returned|Approved|Sent)$/.test(state);
out.pgMoreShow = canEnd; out.pgMoreX = st.shPop === 'PG-MORE' ? 'true' : 'false';
out.pgMoreOpen = (e) => this.shOpen('PG-MORE', e.currentTarget);
const endIt = (kind, e) => this.kitReasonOpen({ title: (kind === 'voided' ? 'Void version ' : 'Mark version ') + x.v + (kind === 'voided' ? '' : ' declined'), label: kind === 'voided' ? 'Why it is void' : 'What the customer said',
confirm: kind === 'voided' ? 'Void' : 'Mark declined', offAct: kind === 'voided' ? 'Voiding version ' + x.v : 'Marking version ' + x.v + ' declined',
hint: 'Version ' + x.v + ' can no longer be sent or accepted. A new version can be prepared.' }, e,
(r, t) => { this.pgPut({ ['1041.v' + x.v + '.' + kind]: t, '1041.submitted': false, '1041.submitNote': false, 'notice.approval.1041': false }); this.shToast('Version ' + x.v + (kind === 'voided' ? ' voided: ' : ' marked declined: ') + t, null, true); });
out.pgMore = [{ label: 'Void version ' + x.v + '…', go: (e) => endIt('voided', e) }].concat(sendable ? [{ label: 'Mark declined…', go: (e) => endIt('declined', e) }] : []);

// Sent history: the hand-over row of the approved version (a hand-over on paper is recorded here), the signed copy, then the kit's rows.
const apDoc = apv ? 'quote-1041-v' + apv : '', kitQ = (st.kitDel || []).some((r) => r.doc === apDoc), fail = F['1041.sendFailed'];
const actOn = !gc && apState === 'Approved' && !rec;
if (apv && !kitQ && (!gc || mine)) {
const lab = 'Quote v' + apv + ', P-1041 to ' + J.customer, by = me.name.split(' ')[0];
const ended = !rec && apState !== 'Approved', status = rec ? (rec.app ? 'Sent' : 'Handed over') : ended ? 'Held back' : fail ? 'Failed' : 'Draft';
const hand = (when) => { const line = 'Handed over on paper by ' + by + ', ' + when; this.pgPut({ ['handedOver.' + apDoc]: line + ' · ' + lab, '1041.handed': STORY_TIMES['1041.handed'], '1041.sendFailed': false }); this.shToast(line, null, true); };
out.pgPage = [{ label: lab, status: status + (ended ? ': version ' + apState.toLowerCase() : fail && !rec ? ': ' + fail : ''), pill: 'kit-pill is-' + status.toLowerCase().replace(/\s+/g, '-'),
channel: rec ? (rec.app ? 'Email from the app' : /by text/.test(rec.line) ? 'Text from my phone' : /on paper/.test(rec.line) ? 'Paper, in person' : 'Email from my mailbox') : 'Not handed over yet',
note: rec ? rec.line : ended ? 'Not handed over.' : fail ? 'Marked failed, Nov 14, ' + NOW.time : gc ? 'Approved, not handed over yet.' : 'Use Send by email or Send by text, or hand it over on paper and record it here.',
acts: actOn, off: offline,
now: () => { if (!this.shOffline()) hand('Nov 14, ' + STORY_TIMES['1041.handed']); },
earlier: (e) => this.kitReasonOpen({ title: 'When was it handed over?', label: 'When it was handed over', confirm: 'Record', hint: 'Central time, like Fri 4:30 pm.', offAct: 'Recording the hand-over' }, e, (r, t) => hand(t)),
failIt: (e) => this.kitReasonOpen({ title: 'Mark failed', label: 'What happened', confirm: 'Mark failed', offAct: 'Marking it failed' }, e, (r, t) => { this.pgPut({ '1041.sendFailed': t }); this.shToast('Marked failed: ' + t, null, true); }),
link: !gc && !!rec, linkHref: 'Customer-Link.dc.html#link=review-1041', linkText: 'See what ' + String(J.customer).split(' ')[0] + ' sees' }];
}
const sg = F['1041.signedCopy'];
out.pgSigned = sg && !gc ? [{ t: 'Signed copy of quote v' + sg.v + ' from ' + sg.by + ' · ' + sg.came + ' · ' + sg.when + (acc ? '' : ' · waiting for Carson to record') }] : [];
out.pgDelNone = !ownSeen && !out.pgPage.length && !out.pgSigned.length;

// What the customer will see: the lines the stored document prints, as a plain list; the paper itself is in Document.dc.html.
const storedX = x.v === 1 || !!c.ap;
const cvL = [COMPANY.name, COMPANY.legalName + ' · ' + COMPANY.legalAddress, 'Prepared for ' + J.customer + ', ' + J.addr, 'Quote version ' + x.v + ' · ' + (!storedX ? 'Dated: set when the quote is approved' : x.v === 1 ? 'Approved Fri Nov 13, 2026, 4:55 pm' : 'Approved Sat Nov 14, 2026, 10:31 am')];
const cvB = [];
c.rows.filter((r) => !r.left).forEach((r) => { if (r.s.measured) cvL.push(r.s.name + ': ' + r.s.sq.toFixed(2) + ' squares, pitch ' + r.s.pitch); else { cvL.push(r.s.name + ': area not measured, pitch not measured'); cvB.push(r.s.name + ' is not measured. A draft section never prints: measure it or leave it off.'); } });
lines.forEach((l) => cvL.push(l.kind + ': ' + l.t + ', ' + l.amt));
cvL.push('Total: ' + (known ? usd(total) : 'unknown')); if (!known) cvB.push('Total: unknown. An unknown total never goes to a customer.');
const ni = c.rows.filter((r) => r.left).map((r) => r.s.name + ': ' + r.left).concat(x.notIncl || []);
cvL.push('Work not included: ' + (ni.length ? ni.join('; ') : 'None'), 'Price valid until: ' + (until || 'not set'), 'Workmanship warranty: ' + warr + ' years', 'Page 1 of 1');
out.pgCv = { lines: cvL.map((t) => ({ t })), bad: cvB.map((t) => ({ t })), hasBad: cvB.length > 0, cap: storedX ? 'Stored copy. Fingerprint ' + this.pgFp(docX) + ' is bound to version ' + x.v + '.' : 'Exactly what will print. Draft values, costs and setting codes never print.',
link: hasDoc, href: 'Document.dc.html#doc=' + docX + (storedX ? '' : '&preview=1') + '&from=Survey2-Quote.dc.html' };
out.pgCv0 = !gc;

// Compare versions: the one being read against the one before it (v1 against v2 when reading v1)
const b = x.v === 1 ? vers[1] : x, a = vers.find((y) => y.v === b.v - 1), ca = this.pgCalc(a, F), cb = this.pgCalc(b, F);
const secT = (cc, n) => { const r = cc.rows.find((q) => q.s.name === n); return !r ? 'not in this version' : r.left ? 'left off: ' + r.left : (r.s.sq == null ? 'area not measured' : r.s.sq.toFixed(2) + ' sq') + ' · ' + (r.s.measured ? r.s.pitch : 'draft, not measured'); };
const untilOf = (y, cc) => y.v === 1 ? y.until + ', entered' : cc.ap && cc.ap.until ? cc.ap.until + ', entered' : y.v === cv && typeof F['1041.validUntil'] === 'string' ? F['1041.validUntil'] + ', entered' : 'not set';
const lineSum = (l) => l && l.length ? l.length + (l.length === 1 ? ' line, ' : ' lines, ') + usd(l.reduce((t, e) => t + e.a, 0)) : 'none';
const cmp = JOBS['P-1041'].sections.map((s) => [label(s.name), secT(ca, s.name), secT(cb, s.name)]).concat([
['Pricing', modeText[a.mode], modeText[b.mode]], ['Known so far, not a price', usd(ca.known), usd(cb.known)], ['Extras', lineSum(a.extras), lineSum(b.extras)], ['Discounts', lineSum(a.disc), lineSum(b.disc)],
['Total', usd(ca.total), usd(cb.total)], ['Price valid until', untilOf(a, ca), untilOf(b, cb)], ['Workmanship warranty', (Number(a.warranty) || WARRANTY.years) + ' years', (Number(b.warranty) || WARRANTY.years) + ' years'],
['State', this.pgWord(this.pgStateOf(a, cv, F)), this.pgWord(this.pgStateOf(b, cv, F))]]);
const what = cmp.filter((r) => r[1] !== r[2] && r[0] !== 'State').map((r) => ({ t: r[0] + ': ' + r[1] + ' → ' + r[2] }));
out.pgCmp = { a: a.v, b: b.v, rows: cmp.map((r) => ({ label: r[0], a: r[1], b: r[2], chg: r[1] !== r[2], cls: r[1] !== r[2] ? 'is-chg' : '' })), what: what.length ? what : [{ t: 'Nothing changed between these versions.' }] };
Object.assign(out.pgT, { cmpBtn: 'Compare v' + a.v + ' and v' + b.v + '…', cmpH: 'Compare version ' + a.v + ' and version ' + b.v, cmpA: 'Version ' + a.v, cmpB: 'Version ' + b.v });
out.pgCmpOpen = (e) => this.shOpen('PG-CMP', e.currentTarget, { shToast: null });

// History (P-46): who prepared, approved, sent and accepted each version, with the stored document's fingerprint
out.pgHistOpen = (e) => this.shOpen('PG-HIST', e.currentTarget, { shToast: null });
out.pgHistX = st.shPop === 'PG-HIST' ? 'true' : 'false';
out.pgHist = vers.slice().reverse().map((y) => {
const s = this.pgStateOf(y, cv, F), yc = this.pgCalc(y, F), prev = vers.find((q) => q.v === y.v - 1), pc = prev ? this.pgCalc(prev, F) : null, yr = this.pgSendRec(y.v, F), yd = 'quote-1041-v' + y.v;
const L = [y.v === 1 ? 'Prepared: who and when are not on file' : y.v === 2 ? 'Prepared Fri Nov 13, 5:40 pm · who is not on file' : 'Prepared ' + y.at + ' by ' + y.by];
if (y.v === 1) L.push('Approved by Carson, Fri Nov 13, 4:55 pm', 'Sent by email Fri Nov 13, 5:20 pm');
else if (yc.ap) { L.push(F['1041.quoteApproved'] || 'Approved by ' + String(yc.ap.by || 'Carson').split(' ')[0]); if (yr) L.push(yr.line); }
if (F['1041.v' + y.v + '.returned']) L.push('Returned: ' + F['1041.v' + y.v + '.returned']);
if (acc && acc.v === y.v) L.push('Accepted: ' + acc.how.toLowerCase() + ' · recorded Nov 14, ' + acc.at + ' by ' + acc.by);
if (F['1041.v' + y.v + '.voided']) L.push('Voided: ' + F['1041.v' + y.v + '.voided']);
if (F['1041.v' + y.v + '.declined']) L.push('Declined: ' + F['1041.v' + y.v + '.declined']);
L.push(y.v === 1 || yc.ap ? 'Fingerprint ' + this.pgFp(yd) : 'Not stored yet: a version is stored when it is approved');
const dif = pc && pc.total !== null && pc.total !== undefined && yc.total !== null && yc.total !== undefined ? this.pgR2(yc.total - pc.total) : null;
return { vl: 'Version ' + y.v, word: this.pgWord(s), cls: this.pgPill(s), lines: L.map((t) => ({ t })),
cmp: prev && seeAmt ? 'Compared with version ' + prev.v + ': ' + usd(pc.total) + ' → ' + usd(yc.total) + (dif === null ? ', change unknown' : ', change ' + (dif > 0 ? '+' : '') + usd(dif)) : '',
openLabel: y.v === x.v ? 'Showing version ' + y.v : 'Open version ' + y.v, cur: y.v === x.v,
open: () => { if (y.v === x.v) return; this.setState({ pgView: y.v === cv ? 0 : y.v, pgFold: false }); this.shClose(true); this.pgFocus('pg-qh'); } }; });

// Prepare a version (Owner, Project manager, Sales). Sales cannot change a version that waits on Carson; after an acceptance it is a change order.
const pr = st.pgPr || { extras: [], disc: [] };
out.pgPrepOff = sales && this.pgStateOf(cur, cv, F) === 'Sent for approval';
out.pgPrepWhy = out.pgPrepOff ? 'Withdraw the request to change the quote.' : '';
out.pgPrepShow = !gc && !acc; out.pgCoShow = !gc && !!acc;
out.pgPrepOpen = (e) => this.pgPrepOpen(e);
out.pgPr = pr; out.pgPrE = st.pgPrE || ''; out.pgPrTyped = pr.mode === 'typed'; out.pgPrLabel = busy ? 'Preparing…' : 'Prepare version ' + (cv + 1);
out.pgPrNotice = /^(Approved|Sent)$/.test(this.pgStateOf(cur, cv, F)) ? 'Preparing version ' + (cv + 1) + ' means version ' + cv + ' can no longer be accepted.' : '';
out.pgT.from += this.pgCalc(cur, F).rows.map((r) => label(r.s.name) + (r.left ? ' (left off)' : '')).join(', ') + '.';
const prSet = (o) => this.setState({ pgPr: Object.assign({}, S().pgPr, o), pgPrE: '', shDirty: true });
out.pgPrIn = {}; ['typed', 'notIncl', 'labSec', 'labA', 'labWhy', 'stA', 'stWhy'].forEach((k) => { out.pgPrIn[k] = (ev) => prSet({ [k]: ev.target.value }); });
out.pgPrModes = [['cash', 'Direct rate, cash', ''], ['insurance', 'Direct rate, insurance', ''], ['cost', 'Cost-derived', 'Overhead and margin are unset (PRC-5, PRC-6)']].concat(owner ? [['typed', 'Typed final price', '']] : [])
.map((m) => ({ label: m[1], note: m[2], off: m[0] === 'cost', pressed: pr.mode === m[0] ? 'true' : 'false', pick: () => { if (S().pgPr.mode !== m[0]) prSet({ mode: m[0] }); } }));
out.pgPrWarr = [WARRANTY.years, WARRANTY.other].map((y) => ({ label: this.pgWarr(y), pressed: Number(pr.warranty || WARRANTY.years) === y ? 'true' : 'false',
pick: () => { if (Number(S().pgPr.warranty) !== y) prSet({ warranty: y }); } }));
const listIn = (key, i, f) => (ev) => { const l = (S().pgPr[key] || []).map((q, j) => (j === i ? Object.assign({}, q, { [f]: ev.target.value }) : q)); prSet({ [key]: l }); };
const listRm = (key, i) => () => { prSet({ [key]: (S().pgPr[key] || []).filter((q, j) => j !== i) }); };
out.pgPrExtras = (pr.extras || []).map((q, i) => ({ n: i + 1, lab: 'Extra ' + (i + 1) + ', description', t: q.t, a: q.a, idT: 'pg-f-x' + i, inT: listIn('extras', i, 't'), inA: listIn('extras', i, 'a'), rm: listRm('extras', i) }));
out.pgPrDisc = (pr.disc || []).map((q, i) => ({ n: i + 1, lab: 'Discount ' + (i + 1) + ', description', t: q.t, a: q.a, why: q.why, idT: 'pg-f-d' + i, inT: listIn('disc', i, 't'), inA: listIn('disc', i, 'a'), inW: listIn('disc', i, 'why'), rm: listRm('disc', i) }));
out.pgPrXFull = (pr.extras || []).length >= 20;
out.pgPrXAdd = () => { const n = (S().pgPr.extras || []).length; prSet({ extras: (S().pgPr.extras || []).concat([{ t: '', a: '' }]) }); this.pgFocus('pg-f-x' + n); };
out.pgPrDAdd = () => { const n = (S().pgPr.disc || []).length; prSet({ disc: (S().pgPr.disc || []).concat([{ t: '', a: '', why: '' }]) }); this.pgFocus('pg-f-d' + n); };
const curC = this.pgCalc(cur, F);
out.pgPrFixed = curC.rows.filter((r) => r.left).map((r) => ({ t: label(r.s.name) + ': ' + r.left + ' · printed from the excluded section' }));
out.pgPrFixedAny = out.pgPrFixed.length > 0;
out.pgPrSecs = curC.rows.filter((r) => !r.left && r.s.measured).map((r) => ({ v: r.s.name, t: label(r.s.name) }));
out.pgPrGo = () => {
if (this.shOffline()) return;
const p = S().pgPr || {}, bad = (t) => { this.setState({ pgPrE: t }); this.pgFocus('pg-pr-err'); };
let typedN = null;
if (p.mode === 'typed') { const m = this.pgMoney(p.typed); if (!m.n) return bad('Typed final price: ' + (m.err || 'enter the price.')); typedN = m.n; }
const rows = (key, nm, needWhy) => { const o = []; for (let i = 0; i < (p[key] || []).length; i++) { const q = p[key][i], t = String(q.t || '').trim(), m = this.pgMoney(q.a);
if (!t && m.empty && !String(q.why || '').trim()) continue;
if (!t) return { err: nm + ' ' + (i + 1) + ': enter a description.' }; if (!m.n) return { err: nm + ' ' + (i + 1) + ': ' + (m.err || 'enter dollars.') };
if (needWhy && !String(q.why || '').trim()) return { err: nm + ' ' + (i + 1) + ': enter why.' }; o.push({ t, a: m.n, why: String(q.why || '').trim() }); } return { o }; };
const ex = rows('extras', 'Extra', false); if (ex.err) return bad(ex.err);
const ds = owner ? rows('disc', 'Discount', true) : { o: [] }; if (ds.err) return bad(ds.err);
const adjs = [];
if (owner && String(p.labA || '').trim()) { const m = this.pgMoney(p.labA); if (!m.n) return bad('Labor entered by hand: ' + m.err); if (!String(p.labWhy || '').trim()) return bad('Labor entered by hand: enter why.'); adjs.push({ kind: 'labor', sec: p.labSec || 'Front', a: m.n, why: String(p.labWhy).trim() }); }
if (owner && String(p.stA || '').trim()) { const m = this.pgMoney(p.stA); if (!m.n) return bad('Steep add-on: ' + m.err); if (!String(p.stWhy || '').trim()) return bad('Steep add-on: enter why.'); adjs.push({ kind: 'steep', a: m.n, why: String(p.stWhy).trim() }); }
this.kitRun(() => { const F2 = S().shStory || {}, vs = this.pgVers(F2), last = vs[vs.length - 1], n = last.v + 1, lo2 = F2['1041.leftOff'] || {};
const rec = { v: n, mode: p.mode, typed: typedN, extras: ex.o, disc: ds.o, notIncl: String(p.notIncl || '').split('\n').map((q) => q.trim()).filter(Boolean), adj: adjs, secs: last.secs, warranty: Number(p.warranty) || WARRANTY.years, by: me.name.split(' ')[0], at: 'Nov 14, 10:12 am' };
this.pgPut({ '1041.prepared': (Array.isArray(F2['1041.prepared']) ? F2['1041.prepared'] : []).concat([rec]), '1041.leftOff': Object.assign({}, lo2, { [n]: Object.assign({}, lo2[last.v] || {}) }),
'1041.submitted': false, '1041.submitNote': false, 'notice.approval.1041': false, '1041.quoteApproved': false, '1041.validUntil': false });
this.setState({ pgView: 0, pgFold: false });
this.kitDone('Version ' + n + ' prepared. Version ' + last.v + ' is superseded. Carson approves version ' + n + ' before it goes to the customer.', null, true); });
};
return out;
}
// PAGE:LOGIC end
}
Component.page = PAGE;

return Component;
}
