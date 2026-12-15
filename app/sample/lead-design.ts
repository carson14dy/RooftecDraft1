// The sample build's Project lead board (logic rewrite, 2026-12-14). The design's own logic for the pinned Project-Lead.dc.html, relocated here from
// app/ui/legacy/Project-Lead.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no
// legacy file for this board any more). It is hand-owned from here: the live page (app/pages/project/lead/) shares nothing with it and never imported it, and the
// sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  story, person, JOBS, NOW, STORY_TIMES, role, may, own,
  STEPS, customer, OPEN_JOBS, LEAD_SOURCES, PEOPLE, MAP_POS, step, leadFrom,
  SALES_LANGUAGE, JOB_ORDER,
  COMPANY,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Project-Lead.dc.html', title: 'Project lead', nav: 'pipeline', frame: 'project', tab: 'overview', defaultJob: 'P-1045', area: 'leads' };
// PAGE end
export function sampleLead(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's and the company's names are the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Project lead (B09): one lead from first call to a booked inspection. P-1045, P-1046 and P-1044 from 6.3 and 6.4a; a lead filed
// during the walk (story lead.<P>) renders from the story store. Recorded facts are story keys, mirrored in state (pgFacts):
// <n>.calls (contact log rows), <n>.firstContact, <n>.source, <n>.cust, <n>.addr, <n>.pin, <n>.roofHistory (roof history; older roof rows in <n>.history are read once), <n>.histChosen, <n>.dup,
// <n>.visitConfirm, <n>.visitCancel, <n>.arrivedAt (and 1045.arrived, which the sales phone reads), consent.<customer>, dnc.<customer>, <n>.dncWhy.
// The kit writes call.<P>, 1046.called, 1046.firstContact, visit.<time> (P-20), visit.<P>.outcome (P-102) and merged.terry-olsen.
pageState() { if (!this._pgFrBase) { const baseF = this._pgFrBase = this.kitFrFacts.bind(this); this.kitFrFacts = (id) => this.pgFrFacts(id) || baseF(id); }
return { pgF: {}, pgE: {}, pgMsg: '', pgFocus: '', pgFacts: {}, pgEdit: false, pgMove: null, pgDraftBusy: {} }; }
pgFactsNow() { return Object.assign({}, story(), (this.state || {}).pgFacts || {}); }
pgPut(o) { Object.keys(o).forEach((k) => story(k, o[k])); this.setState({ shStory: story(), pgFacts: Object.assign({}, (this.state || {}).pgFacts, o) }); }
pgArr(v) { return Array.isArray(v) ? v : []; }
// Roof history: <n>.roofHistory, after the older roof rows (with a year) that sit in <n>.history, the shared job History (17.4).
pgRoof(f, n) { return this.pgArr(f[n + '.history']).filter((h) => h && h.year).concat(this.pgArr(f[n + '.roofHistory'])); }
pgN(job) { return String(job).replace(/^P-/, ''); }
pgJob() { const st = this.state || {}; return st.kitJob || PAGE.defaultJob; }
pgMe() { return person((this.state || {}).shWho); }
pgFirst(name) { return String(name || '').split(' ')[0]; }
pgOpenSheet(pop, e, F, extra) {
const t = e && e.currentTarget ? e.currentTarget : (e && e.nodeType ? e : null);
this._pgF0 = Object.assign({}, F);
this.shOpen(pop, t, Object.assign({ pgF: Object.assign({}, F), pgE: {}, pgMsg: '', kitBusy: false, kitStale: false, kitStaleOk: false }, extra || {}));
}
pgBad(errs, msg) {
const keys = Object.keys(errs).filter((k) => errs[k]);
if (!keys.length) return false;
this.setState({ pgE: errs, pgMsg: msg || '', pgFocus: msg ? 'pg-msg' : 'pg-f-' + keys[0] });
return true;
}
pgSave(fn) { if (this.shOffline()) return; this.kitSave(() => this.kitRun(fn, 350)); }
// The registry facts for the three leads (6.3, 6.4a), and a lead filed during the walk from its story record.
pgSeed(id) {
const T = {
'P-1045': { inq: 'Fri Nov 13, 4:48 pm · missed call', first: 'Fri Nov 13, 5:06 pm · Gabe called back, answered', result: '18 business minutes',
log: [{ when: 'Fri Nov 13, 5:10 pm', outcome: 'Text received', dir: 'They texted', note: '“Saturday at 11 works.” The first visit is confirmed.', who: 'Dana Whitfield' },
{ when: 'Fri Nov 13, 5:06 pm', outcome: 'Answered', dir: 'I called', note: 'Called back the missed call and booked the first visit.', who: 'Gabe' },
{ when: 'Fri Nov 13, 4:48 pm', outcome: 'Missed call', dir: 'They called', note: 'Inquiry received.', who: 'Dana Whitfield' }],
visit: { key: 'seed', kind: 'First visit', date: 'Sat Nov 14', start: '11:00 am', end: '12:00 pm', state: 'Confirmed', how: 'by text Fri 5:10 pm', who: 'gabe' },
loc: 'city', draft: true, storms: 'hit' },
'P-1046': { inq: 'Sat Nov 14, 9:52 am · voicemail', wait: '20 min', red: false, log: [], visit: null, loc: 'approx', storms: 'none', dup: 'P-1029' },
'P-1044': { inq: 'Mon Nov 9, 8:40 am · booked online', first: 'Mon Nov 9, 9:04 am · Eli', result: '24 min',
log: [{ when: 'Wed Nov 11, 2:00 pm', outcome: 'First visit', dir: 'At the house', note: 'First visit, 2 to 3 pm. Roof inspection proposed for Mon Nov 16, 9:00 am.', who: 'Eli' },
{ when: 'Mon Nov 9, 9:04 am', outcome: 'First contact', dir: 'I called', note: 'First contact after the online booking.', who: 'Eli' },
{ when: 'Mon Nov 9, 8:40 am', outcome: 'Booked online', dir: 'Booking', note: 'Inquiry received.', who: 'Jordan Hale' }],
visit: { key: 'seed', kind: 'Roof inspection', date: 'Mon Nov 16', start: '9:00 am', end: '', state: 'Proposed', due: 'Confirm today 2:00 pm', who: 'eli' },
past: 'First visit · Wed Nov 11, 2 to 3 pm · done', loc: 'city', storms: 'none' } };
if (T[id]) return T[id];
const r = this.kitJobOf(id) || {}, web = story().leadFiled === id, w = String(r.where || '');
// A registry job (P-1001; P-1041, P-1036, P-1039 on &tab=lead): inquiry from the registry or not recorded, no first contact on record, no timer.
if (JOBS[id]) {
const ins = String(r.inspection || '').split(':')[0], segs = ins ? ins.split(', ') : [], nm = segs.length > 2 ? segs.pop() : '', online = /inspection booked online/.test(r.lead || '');
const past = [r.firstVisit ? 'First visit · ' + r.firstVisit + ' · done' : '', ins ? 'Roof inspection · ' + segs.join(', ') + (nm ? ' · ' + nm : '') + (online ? ' · booked online' : '') + ' · done' : ''].filter(Boolean).join(' · ') || 'Earlier visits: not recorded';
const at = (t) => (/^\w{3} \w{3} \d/.test(String(t)) ? String(t) : NOW.short + ', ' + String(t || '').replace(/^today /, ''));
const msgs = (r.email && typeof r.email === 'object' ? [Object.assign({ how: 'email' }, r.email)] : []).concat(Array.isArray(r.messages) ? r.messages : []);
const log = msgs.map((m) => ({ when: at(m.at), outcome: m.how === 'text' ? 'Text received' : 'Email received', dir: m.how === 'text' ? 'They texted' : 'They emailed', note: m.text === 'same question' ? 'The same question as the message before it.' : '“' + m.text + '”', who: (this.kitContacts(id).find((c) => c.name.indexOf(m.from) === 0) || {}).name || r.customer || 'Customer' })).reverse();
return { walk: false, reg: true, inq: r.lead ? String(r.lead).replace(/, inspection booked online$/, '') : r.inquiry ? r.inquiry + ' · ' + (r.source || 'source not chosen') : 'not recorded', first: 'not recorded', result: '', wait: '', red: false, log, visit: null, past,
loc: r.addr ? 'city' : 'area', storms: r.addr ? 'none' : 'area' }; }
return { walk: true, inq: web ? 'Sat Nov 14, 9:15 am · website request' : (r.inquiry || NOW.short + ', ' + NOW.time) + ' · ' + (r.source || 'source not chosen'),
wait: web ? '57 min' : '', red: web, log: [], visit: null, loc: r.addr ? 'city' : /^Pin|Where you stand/.test(w) ? 'pin' : 'area', storms: r.addr ? 'none' : 'area' };
}
// The visit on this job: the latest P-20 record for it (visit.<time>), else the registry's.
pgVisit(id, f) {
const keys = Object.keys(f).filter((k) => /^visit\.\d+$/.test(k) && f[k] && f[k].job === id).sort();
if (!keys.length) return this.pgSeed(id).visit;
const k = keys[keys.length - 1], v = f[k];
return { key: k, kind: v.kind, date: v.date, start: v.start, end: v.end, state: v.state || 'Proposed', how: v.how ? v.how.toLowerCase() : '', who: v.who, moved: v.moved, note: v.note };
}
// The visit card state, shared by the card and the step track.
pgVState(job, f) {
const n = this.pgN(job), v = this.pgVisit(job, f), m = (k) => (v && f[n + k] && f[n + k].key === v.key ? f[n + k] : null);
const conf = m('.visitConfirm'), cancel = m('.visitCancel');
const arrived = v && !cancel ? (m('.arrivedAt') ? m('.arrivedAt').text : job === 'P-1045' && v.key === 'seed' && f['1045.arrived'] === true ? STORY_TIMES['1045.arrived'] : null) : null;
return { v, conf, cancel, arrived, state: !v ? '' : cancel ? 'Cancelled' : arrived ? 'Arrived' : conf ? 'Confirmed' : v.state };
}
// Page override of the frame's step facts: the lead rows follow the first contact and the visit as they are recorded here.
// The three leads follow this page (pgFrFacts); every other job (P-1041, P-1039, P-1036 by &tab=lead, P-1001) takes the kit's kitFrFacts (wired in pageState).
pgFrFacts(id) {
const F = { 'P-1045': { 'opportunity-leads': 'Referral, Fri Nov 13', leads: 'first visit today 11:00 am', inspection: 'not booked' },
'P-1046': { 'opportunity-leads': 'voicemail today 9:52 am', leads: 'waiting 20 min', inspection: 'not booked' },
'P-1044': { 'opportunity-leads': 'booked online Nov 9', leads: 'first visit Nov 11', inspection: 'Mon Nov 16, 9:00 am, proposed', quote: 'not measured' } }[id];
if (!F) return null;
const f = this.pgFactsNow(), out = Object.assign({}, F), vs = this.pgVState(id, f), v = vs.v;
if (id === 'P-1046' && f['1046.called']) out.leads = 'first contact ' + (f['1046.firstContact'] || STORY_TIMES['1046.firstContact']);
const key = !v ? null : v.kind === 'Roof inspection' ? 'inspection' : /^first visit/.test(F.leads) ? 'leads' : null;
if (key && (v.key !== 'seed' || vs.conf || vs.cancel || vs.arrived)) {
const fv = v.kind === 'First visit' ? 'first visit ' : '', at = v.date === NOW.short ? 'today ' + v.start : v.date + ', ' + v.start;
out[key] = vs.cancel ? (fv ? 'first visit cancelled' : at + ', cancelled') : fv + at + ', ' + (vs.arrived ? vs.arrived.toLowerCase() : vs.state.toLowerCase());
}
return out;
}
pgConsent(cust, j, f) {
// P-1039 keeps consent per signer ({ pat, sam }): the customer's own row is the one named in cust.
const c = f['consent.' + cust], j0 = j.consent || {}, base = j0.call ? j0 : j0[String(cust).split('-')[0]] || { call: 'unknown', text: 'unknown', email: 'unknown' };
const out = Object.assign({ call: base.call, text: base.text, email: base.email, how: {} }, c && typeof c === 'object' ? c : {});
if (f['dnc.' + cust]) Object.assign(out, { call: 'no', text: 'no', email: 'no' });
return out;
}
pgGrantHist(who) { return role(who) === 'owner' || (role(who) === 'sales' && !!story()['grant.' + who.replace(/^sales-/, '') + '.confirmHistory']); }
pgOpen(id) {
const job = this.pgJob(), b = this.shEl('pg-log-b') || null;
if (may((this.state || {}).shWho, 'leads') !== 'do') return;
if (id === 'call') this.pgCallOpen({ currentTarget: this.shEl('pg-callnow') || b }, job);
if (id === 'visit') this.kitOpen('P-20', { currentTarget: this.shEl('pg-book-b') || b }, {}, { kitFor: job });
}
pgCallOpen(e, job) { this.kitOpen('P-17', e, { job, dir: 'Outgoing' }, { kitFor: job }); }
pgFrameActs() {
const st = this.state || {}, job = this.pgJob();
if (may(st.shWho, 'leads') !== 'do' || this.kitStepNow(job) === 'lost-dead') return [];
const off = (what, fn) => (e) => { if (this.shOffline()) { this.shToast(what + ' needs a connection. Nothing was saved.'); return; } fn(e); };
return [{ label: 'Log call', popup: 'dialog', go: off('Logging a call', (e) => this.pgCallOpen(e, job)) },
{ label: 'Book visit', popup: 'dialog', go: off('Booking a visit', (e) => this.kitOpen('P-20', e, {}, { kitFor: job })) }];
}
// Kit hooks: a logged call lands in the contact log; an answered call on a waiting lead stamps first contact and stops the timer.
pgCallLogged(job, outcome, by, rec) {
const f = this.pgFactsNow(), n = this.pgN(job), c = rec || f['call.' + job] || {}, me = by ? { name: by } : this.pgMe();
const row = { when: c.time || NOW.short + ', ' + NOW.time, outcome: c.outcome || outcome, dir: c.dir === 'Incoming' ? 'They called' : 'I called', note: c.note || '', who: me.name };
const put = { [n + '.calls']: this.pgArr(f[n + '.calls']).concat(row) };
const sd = this.pgSeed(job);
const first = outcome === 'Answered' && (sd.walk || (sd.reg && (c.step || this.kitStepNow(job)) === 'leads')) && !f[n + '.firstContact'], by46 = outcome === 'Answered' && job === 'P-1046' && !f['1046.by'];
if (first) put[n + '.firstContact'] = { at: row.when, by: me.name, result: sd.wait ? 'First reply in ' + sd.wait : 'First reply logged' };
if (by46) put['1046.by'] = me.name;
this._pgCall = { job, n, first, by46 };
this.pgPut(put);
}
// Every call logged on another page (kit callLog.<P> and call.<P>, with by and step) that this page has not listed yet lands here when the page or the job opens.
// The waiting Undo record (_pgCall) is kept: an adopted call is not the one the toast can undo.
pgAdopt() { const job = this.pgJob(), keep = this._pgCall, log = this.pgArr(story()['callLog.' + job]);
const same = (r, c) => r.when === c.time && r.outcome === c.outcome && r.who === c.by && (r.note || '') === (c.note || '');
(log.length ? log : [story()['call.' + job]]).forEach((c, i, all) => { if (!c || typeof c !== 'object' || !c.by) return;
if (this.pgArr(story()[this.pgN(job) + '.calls']).filter((r) => same(r, c)).length < all.slice(0, i + 1).filter((x) => x && same({ when: x.time, outcome: x.outcome, who: x.by, note: x.note }, c)).length) this.pgCallLogged(job, c.outcome, c.by, c); });
this._pgCall = keep; }
pgMount() { this.pgAdopt(); }
pgVisitOutcome(job, outcome) { if (outcome === 'Opted out') { const j = this.kitJobOf(job) || {}; if (j.cust) this.pgPut({ ['dnc.' + j.cust]: true, [this.pgN(job) + '.dncWhy']: 'Opted out at the visit' }); } }
pgLeadFiled() { this.setState({ pgFacts: Object.assign({}, (this.state || {}).pgFacts) }); }
pgUpdate(p) {
const st = this.state || {};
if (st.pgFocus && st.pgFocus !== p.pgFocus) { setTimeout(() => { const el = this.shEl((this.state || {}).pgFocus); if (el) el.focus(); this.setState({ pgFocus: '' }); }, 0); }
if (p.kitJob && st.kitJob !== p.kitJob) { this.setState({ pgEdit: false, pgMove: null }); this.pgAdopt(); }
// Undo on the kit's "logged" toast clears call.<P>: the row this page added, and a first-contact stamp it set, go with it.
const u = this._pgCall;
if (u && story()['call.' + u.job] === false) { this._pgCall = null; const put = { [u.n + '.calls']: this.pgArr(this.pgFactsNow()[u.n + '.calls']).slice(0, -1) }; if (u.first) put[u.n + '.firstContact'] = false; if (u.by46) put['1046.by'] = false; this.pgPut(put); }
}
pgUnmount() { clearTimeout(this._pgDraftT); }
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, me = person(who), R = me.role, owner = R === 'owner';
const job = this.pgJob(), n = this.pgN(job), j = this.kitJobOf(job) || {}, sd = this.pgSeed(job), f = this.pgFactsNow();
const pn = this.shPanel(), offline = this.shOffline(), F = st.pgF || {}, E = st.pgE || {}, busy = !!st.kitBusy;
const lead = may(who, 'leads') === 'do', retired = this.kitStepNow(job) === 'lost-dead', act = lead && !retired, can = act && !offline;
const mine = owner || own(job, who) || (sd.walk && (j.soldBy === me.id || j.accountable === me.id));
const set = (o) => this.setState({ pgF: Object.assign({}, S().pgF, o), pgE: {}, pgMsg: '', shDirty: true });
const inF = (k) => (e) => { const v = e && e.target ? e.target.value : e; this.setState({ pgF: Object.assign({}, S().pgF, { [k]: v }), pgE: Object.assign({}, S().pgE, { [k]: '' }), pgMsg: '', shDirty: true }); };
// Past Inspection (P-1041, P-1036, P-1039 on &tab=lead): no Start measuring; the source reads, and the in-page call, text and log buttons give way (pgAct gates them all). Change… buttons and Book visit stay.
const past = !retired && STEPS.findIndex((x) => x.id === this.kitStepNow(job)) > STEPS.findIndex((x) => x.id === 'inspection');
const out = { pgAct: act && !past, pgCan: can, pgOff: offline, pgOffB: act && offline, pgOwner: owner,
pgRoOn: !lead, pgRoT: 'Read only. The Owner, the Project manager and Sales work leads, calls and visits.' };

// ---- Frame: a walk lead renders full; a saved address or source shows in the title and sub line (2.3).
const cu = Object.assign({ name: j.customer || 'Not named yet', phone: j.phone || (customer(j.cust) || {}).phone || null, email: (customer(j.cust) || {}).email || j.email || null }, f[n + '.cust'] || {});
const addrF = f[n + '.addr'] && typeof f[n + '.addr'] === 'object' ? f[n + '.addr'] : null, addr = j.addr || (addrF && addrF.kind !== 'pin' ? addrF.text : null);
const src = f[n + '.source'] || j.source || '';
// A walk lead, or a registry job still at Leads or Inspection (P-1001), keeps the full lead body.
if ((sd.walk || JOBS[job]) && (this.kitStepNow(job) === 'leads' || this.kitStepNow(job) === 'inspection' || retired)) Object.assign(out, { kitFrEmpty: false, kitFrFull: true });
if (addr && !j.addr) Object.assign(out, { kitFrTitle: addr, kitFrCrumbJob: job + ' ' + addr });
const sq = j.squares || j.measuredTotal || null; // as the kit's sub line (kitFrVals), so this tab and the Overview read the same
out.kitFrSub = [job, j.work || 'Roof replacement', j.funding && j.funding !== 'not chosen' ? 'Funding: ' + j.funding : 'Funding not chosen', sq ? sq.toFixed(2) + ' billable squares' + (j.squares ? '' : ' measured') : null, src ? 'Source: ' + src : 'Source not chosen'].filter(Boolean).join(' · ');
// P-17 and P-20 list the current job even when the viewer's list leaves it out.
const seen = OPEN_JOBS.filter((id) => owner || own(id, who));
if (seen.indexOf(job) < 0) seen.push(job);
out.kitJobsOpt = [{ v: '', label: 'No job' }].concat(seen.map((id) => { const x = this.kitJobOf(id) || {}; return { v: id, label: id + ' · ' + (x.addr || (id === job && addr) || x.customer || x.where) }; }));

// ---- Retired (frame More > Retire job…)
const rw = (st.kitRetired || {})[job] || (f['retired.' + job] ? '“' + f['retired.' + job] + '”' : '');
Object.assign(out, { pgRet: retired, pgRetT: 'Retired ' + (rw || '') + '. The lead is in Lost & Dead and the Archive.', pgRestoreOn: retired && owner, pgRestore: (e) => this.kitRestoreOpen(job, e) });

// ---- Lead source (required) and Start measuring
const custom = src && LEAD_SOURCES.indexOf(src) < 0 ? src : '';
Object.assign(out, { pgSrc: src, pgSrcs: (src ? [] : [{ v: '', label: 'Choose a source' }]).concat(LEAD_SOURCES.filter((x) => x !== 'Other' || x === src).concat(custom ? [custom] : []).map((v) => ({ v, label: v }))), pgSrcOff: !can,
pgSrcNote: src ? 'Source: ' + src : 'Choose where this lead came from. It is required.',
pgSrcIn: (e) => { const v = e && e.target ? e.target.value : e; if (can && v && v !== src) this.pgSetSource(job, v); },
pgSrcOther: (e) => { if (can) this.pgOpenSheet('PG-SRC', e, { srcName: custom }); },
pgMeasHref: 'Project-Measure.dc.html#job=' + job, pgSrcRo: !act || past, pgSrcRoT: src || 'not chosen' });

// ---- Lead from (D93: Owner changes it, with a reason) and Sales language (D80, D99: Owner, Project manager, Sales on own jobs).
const lf = this.pgLeadFrom(job, f), sl = this.pgSalesLang(job, f), lh = this.kitHist(job).filter((h) => h.rec === 'Lead');
Object.assign(out, { pgLf: { words: lf.words, can: owner && act && !!lf.seller, noneOn: owner && act && !lf.seller,
go: (e) => { if (can && owner && lf.seller) this.pgOpenSheet('PG-LF', e, { val: lf.value, note: '' }); } },
pgSl: { value: sl, can: act && mine, go: (e) => { if (can && mine) this.pgOpenSheet('PG-LANG', e, { val: sl, note: '' }); } },
pgLh: { on: lh.length > 0, rows: lh.map((h) => ({ text: h.what + (h.who ? ' by ' + h.who : '') + (h.when ? ', ' + String(h.when).replace(/^(\w{3} \d+) /, '$1, ') : ''), why: h.why })) } });

// ---- Speed to lead
const fc46 = job === 'P-1046' && !!f['1046.called'], fcW = sd.walk || sd.reg ? f[n + '.firstContact'] || null : null, waiting = !!sd.wait && !fc46 && !fcW;
const firstT = fc46 ? 'Sat Nov 14, ' + (f['1046.firstContact'] || STORY_TIMES['1046.firstContact']) + ' · ' + (f['1046.by'] || 'Gabe') + ' called back, answered' : fcW ? String(fcW.at).replace(/^Nov 14, /, 'Sat Nov 14, ') + ' · ' + fcW.by + ' called back, answered' : sd.first || '';
const result = fc46 ? STORY_TIMES['1046.called'] : fcW ? fcW.result : sd.result || '';
const noTimer = !waiting && !firstT;
const cons = this.pgConsent(j.cust, j, f), dnc = !!f['dnc.' + j.cust];
Object.assign(out, { pgSp: { inq: sd.inq, first: firstT, hasFirst: !!firstT, waiting, none: noTimer, chip: waiting ? 'Waiting ' + sd.wait : result || 'No first contact yet', hasChip: waiting || !!result,
chipCls: waiting ? 'pg-wait' + (sd.red ? ' is-red' : '') : 'kit-pill is-sent', waitAria: 'Waiting ' + sd.wait + ' since the inquiry, no first contact yet', callNow: waiting && act },
pgCallNow: (e) => { if (can) this.pgCallOpen(e, job); }, pgLogCall: (e) => { if (can) this.pgCallOpen(e, job); } });
out.pgCallCaution = dnc ? 'Customer opted out. Call only to answer a call they asked for.' : cons.call !== 'yes' ? 'May call: ' + cons.call + '. A call the customer asked for still goes ahead.' : '';
out.pgCallCautionOn = !!out.pgCallCaution && act;

// ---- Send controls: Text and Email follow the consent menus and Do not contact.
const sendWhy = (ch) => (dnc ? 'Customer opted out' : cons[ch] === 'yes' ? '' : 'No consent to ' + ch + ' on file');
const meFirst = this.pgFirst(me.name === OWNER ? 'Carson' : me.name), cf = cu.name === 'Not named yet' ? '' : ' ' + this.pgFirst(cu.name);
const txt = { 'P-1045': this.kitMsgDefault().text, 'P-1046': 'Hi' + cf + ', this is ' + meFirst + ' with ' + COMPANY.name + '. Sorry we missed your call this morning. When is a good time to talk about your roof?',
'P-1044': 'Hi' + cf + ', this is ' + meFirst + ' with ' + COMPANY.name + '. Can you confirm the roof inspection Mon Nov 16 at 9:00 am at 1408 Willow Way?' }[job]
|| 'Hi' + cf + ', this is ' + meFirst + ' with ' + COMPANY.name + '. Thanks for reaching out about your roof. When is a good time to call?';
const msg = (ch) => (e) => { if (!can || sendWhy(ch)) return; this.kitOpen('MSG', e, ch === 'email' ? { channel: 'Email from my mailbox' } : {}, { kitMsgFor: { job, cust: j.cust, to: { id: 'main', name: cu.name, phone: cu.phone, email: cu.email, consent: { call: cons.call, text: cons.text, email: cons.email } }, text: txt } }); };
Object.assign(out, { pgTextOff: !can || !!sendWhy('text'), pgTextWhy: sendWhy('text'), pgTextWhyOn: !!sendWhy('text'), pgEmailOff: !can || !!sendWhy('email'), pgEmailWhy: sendWhy('email'), pgEmailWhyOn: !!sendWhy('email'),
pgText: msg('text'), pgEmail: msg('email') });

// ---- Contact log (K2 panel states; newest first)
const sent = f['draftSent.' + j.cust] ? [{ when: 'Sat Nov 14, ' + f['draftSent.' + j.cust], outcome: 'Text sent', dir: 'From my phone', note: 'Marked sent after it left the phone.', who: me.name }] : [];
const gcLock = R === 'gc' && !own(job, who), lockT = 'Contact details for customers on your own jobs, read only.';
const rows = gcLock ? [] : (R === 'gc' ? [] : sd.log.slice().reverse()).concat(this.pgArr(f[n + '.calls'])).concat(R === 'gc' ? [] : sent).reverse();
Object.assign(out, { pgLock: gcLock, pgLockT: lockT, pgLogReady: pn.ready && rows.length > 0, pgLogEmpty: !gcLock && (pn.first || (pn.ready && !rows.length)), pgLogLoading: pn.loading, pgLogUnav: pn.unavailable, pgLogAsOf: pn.offline, pgLogAsOfText: NOW.asOf, pgAsOfText: NOW.asOf + '. Calls, visits and changes on this lead need a connection. Nothing is saved until you are back online.', pgStaleText: 'Carson changed this at 10:09 am. Reload to see it, then try again.', pgStHitB: 'Hail reported 1.4 km away on Fri Nov 13', pgStHitT: ' · 1.25 in reported · early report', pgSpNote: 'Times are Central. Business minutes count Mon to Fri 8:00 to 5:30 and Sat 9:00 to 5:00.', pgStRadarT: 'Radar estimate above zero at this spot on Nov 13: any size, even a trace. ', pgRetry: pn.retry,
pgLog: rows.map((r) => ({ when: r.when, outcome: r.outcome, dir: r.dir || '', note: r.note || 'No note.', who: r.who, cls: 'kit-pill' + (/Answered|Text sent|First contact/.test(r.outcome) ? ' is-sent' : /Missed|No answer|Wrong/.test(r.outcome) ? ' is-held-back' : ' is-draft') })) });

// ---- Visit card
const { v, conf, cancel, arrived, state } = this.pgVState(job, f), outc = f['visit.' + job + '.outcome'];
const today = !!v && (v.date === NOW.short || /^today/i.test(String(v.date)) || /Nov 14/.test(String(v.date)));
const when = v ? v.date + ', ' + v.start + (v.end ? ' to ' + v.end : '') : '';
const vLabel = v ? v.kind + ' · ' + when + ' · ' + job : '';
const visitSub = !v ? '' : cancel ? 'Cancelled: ' + cancel.why + ' · ' + cancel.by + ', Nov 14, 10:12 am' : conf ? 'Confirmed: ' + conf.how.toLowerCase() + ' · ' + conf.by + ', Nov 14, 10:12 am' + (conf.note ? ' · “' + conf.note + '”' : '')
: v.state === 'Confirmed' ? 'Confirmed: ' + (v.how || 'how not noted') : 'Proposed, not confirmed yet' + (v.due ? ' · ' + v.due : '');
Object.assign(out, { pgV: { has: !!v && !cancel, none: !v || !!cancel, cancelled: !!cancel, kind: v ? v.kind : '', when, sub: visitSub, who: v && PEOPLE[v.who] ? PEOPLE[v.who].name + ' goes' : '', moved: v && v.moved ? 'Moved from ' + v.moved : '', movedOn: !!(v && v.moved),
past: sd.past || '', pastOn: !!sd.past && !cancel, state, stateCls: 'kit-pill' + (state === 'Confirmed' || state === 'Arrived' ? ' is-sent' : state === 'Cancelled' ? ' is-held-back' : ' is-draft'), hasState: !!state,
box: 'pg-vbox' + (state === 'Proposed' ? ' is-prop' : ''), arrivedT: arrived || '', arrivedOn: !!arrived, startHref: 'Project-Measure.dc.html#job=' + job,
canConfirm: act && !!v && !cancel && !arrived && state === 'Proposed', canResched: act && !!v && !cancel && !arrived, canCancel: act && !!v && !cancel && !arrived,
canArrive: act && !!v && !cancel && !arrived && today && state === 'Confirmed', canRecord: act && !!v && !cancel && (today || !!arrived),
outcome: outc && typeof outc === 'object' ? 'Recorded: ' + outc.outcome + (outc.note ? ' · ' + outc.note : '') + (outc.next ? ' · Next: ' + outc.next + ', ' + outc.due : '') : '', outcomeOn: !!(outc && typeof outc === 'object'),
oldT: cancel ? when : '', canBook: act },
pgVConfirm: (e) => { if (can) this.pgOpenSheet('PG-CONF', e, { how: '', note: '' }); },
pgVResched: (e) => { if (can) this.kitOpen('P-20', e, {}, { kitAppt: { resched: true, kind: v.kind, job, who: v.who || me.id, date: v.date, start: v.start, end: v.end || '' } }); },
pgVCancel: (e) => { if (!can) return; this.kitReasonOpen({ title: 'Cancel visit', label: 'Reason', confirm: 'Cancel visit', offAct: 'Cancelling the visit', hint: vLabel + '. The time opens again; the visit stays in the history as cancelled.' }, e,
(r, t) => { const why = (r || '') + (t ? (r ? ': ' : '') + t : ''); this.pgPut({ [n + '.visitCancel']: { key: v.key, why: why || 'No reason given', by: me.name } });
this.shToast('Visit cancelled: ' + vLabel, () => this.pgPut({ [n + '.visitCancel']: false })); }); },
pgVArrive: (e) => { if (!can) return; const text = job === 'P-1045' ? STORY_TIMES['1045.arrived'] : 'Arrived ' + NOW.time; const o = { [n + '.arrivedAt']: { key: v.key, text } }; if (job === 'P-1045' && v.key === 'seed') o['1045.arrived'] = true;
this.pgPut(o); this.shToast(text + ' · ' + job, () => { const u = { [n + '.arrivedAt']: false }; if (job === 'P-1045' && v.key === 'seed') u['1045.arrived'] = false; this.pgPut(u); }); this.setState({ pgFocus: 'pg-start-insp' }); },
pgVRecord: (e) => { if (can) this.kitOpen('P-102', e, {}, { kitVisit: { job, visit: vLabel } }); },
pgBook: (e) => { if (can) this.kitOpen('P-20', e, {}, { kitFor: job }); } });

// ---- Customer and consent
const custLink = owner || own(job, who) || mine, custEdit = act && custLink;
const ownT = j.ownBuilding ? 'The company’s own building. Property owner: ' + (j.propertyOwner || 'not entered') + '.' : '';
const hw = (ch) => (dnc ? 'the customer opted out' : (cons.how || {})[ch] || (j.consent && cons[ch] !== 'unknown' ? 'on file when the lead was filed' : ''));
const chips = ['call', 'text', 'email'].map((ch) => { const val = cons[ch], name = 'May ' + ch; return { ch, label: name + ': ' + val, how: hw(ch) ? 'How we know: ' + hw(ch) : 'How we know: not recorded', cls: 'pg-cons is-' + val, ed: custEdit, ro: !custEdit,
aria: name + ', ' + val + '. Change it', off: !can || !custEdit || dnc, go: (e) => { if (!can || !custEdit || dnc) return; this.pgOpenSheet('PG-CONS', e, { ch, val, how: (cons.how || {})[ch] || '' }); } }; });
Object.assign(out, { pgCu: { name: cu.name, phone: cu.phone || 'no phone on file', email: cu.email || 'no email on file', href: 'CustomerDrawer.dc.html#customer=' + j.cust, link: custLink && !!customer(j.cust), plain: !(custLink && !!customer(j.cust)),
canEdit: custEdit && !st.pgEdit, editing: !!st.pgEdit, readOnly: !custEdit && !gcLock, open: !gcLock, readT: 'The Owner, the Project manager and the accountable salesperson change these.', own: ownT, ownOn: !!ownT },
pgCons: gcLock ? [] : chips, pgDnc: dnc && !gcLock, pgDncT: 'Opted out' + (f[n + '.dncWhy'] ? ': ' + f[n + '.dncWhy'] : '') + '. Every channel stays No; Text and Send read “Customer opted out”.', pgCanDnc: custEdit && !dnc, pgCanLift: owner && act && dnc,
pgDncGo: (e) => { if (!can) return; this.kitReasonOpen({ title: 'Do not contact ' + cu.name, list: ['Customer asked us to stop', 'Asked at the door', 'Other'], confirm: 'Do not contact', offAct: 'Recording do not contact', hint: 'Every channel becomes No. Text and Send on this customer read “Customer opted out”.' }, e,
(r, t) => { this.pgPut({ ['dnc.' + j.cust]: true, [n + '.dncWhy']: r + (t ? ': ' + t : '') }); this.shToast('Do not contact recorded for ' + cu.name, null, true); }); },
pgLiftGo: (e) => { if (!can) return; this.kitReasonOpen({ title: 'Lift the opt-out for ' + cu.name, label: 'How we know they want contact again', confirm: 'Lift the opt-out', offAct: 'Lifting the opt-out', hint: 'Each channel goes back to unknown until the customer says yes.' }, e,
(r, t) => { const o = { ['dnc.' + j.cust]: false, [n + '.dncWhy']: false, ['consent.' + j.cust]: { call: 'unknown', text: 'unknown', email: 'unknown', how: {} } }; this.pgPut(o); this.shToast('Opt-out lifted for ' + cu.name + '. Each channel is unknown.', null, true); }); } });
// Inline edit (K4 on Save)
const ef = st.pgEf || {};
Object.assign(out, { pgEf: { name: ef.name !== undefined ? ef.name : cu.name === 'Not named yet' ? '' : cu.name, phone: ef.phone !== undefined ? ef.phone : cu.phone || '', email: ef.email !== undefined ? ef.email : cu.email || '' },
pgEfErr: st.pgEfErr || {}, pgEfBad: { name: (st.pgEfErr || {}).name ? 'true' : 'false', phone: (st.pgEfErr || {}).phone ? 'true' : 'false', email: (st.pgEfErr || {}).email ? 'true' : 'false' },
pgEfIn: ['name', 'phone', 'email'].reduce((a, k) => Object.assign(a, { [k]: (e) => this.setState({ pgEf: Object.assign({}, S().pgEf, { [k]: e && e.target ? e.target.value : e }), pgEfErr: Object.assign({}, S().pgEfErr, { [k]: '' }) }) }), {}),
pgEditGo: () => { if (custEdit) this.setState({ pgEdit: true, pgEf: {}, pgEfErr: {}, kitStale: false, kitStaleOk: false, pgFocus: 'pg-ef-name' }); },
pgEditCancel: () => this.setState({ pgEdit: false, pgEf: {}, pgEfErr: {}, kitStale: false, pgFocus: 'pg-edit-b' }),
pgEditSave: () => { if (offline) return; const v2 = Object.assign({}, out.pgEf, S().pgEf), errs = {};
if (!String(v2.name || '').trim()) errs.name = 'Enter the name.';
if (String(v2.phone || '').trim() && String(v2.phone).replace(/\D/g, '').length !== 10) errs.phone = 'Enter a 10-digit phone, like (605) 555-0129.';
if (String(v2.email || '').trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v2.email).trim())) errs.email = 'Enter an email like name@example.com.';
if (Object.keys(errs).length) { this.setState({ pgEfErr: errs, pgFocus: 'pg-ef-' + Object.keys(errs)[0] }); return; }
this.kitSave(() => { const prev = f[n + '.cust'] || false; this.pgPut({ [n + '.cust']: { name: String(v2.name).trim(), phone: String(v2.phone || '').trim() || null, email: String(v2.email || '').trim() || null } });
this.setState({ pgEdit: false, pgEf: {}, kitStale: false, kitStaleOk: false, pgFocus: 'pg-edit-b' }); this.shToast('Customer saved', () => this.pgPut({ [n + '.cust']: prev })); }); },
pgEdStale: !!st.kitStale && !!st.pgEdit, pgEdReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgEf: {}, pgEfErr: {} }), pgEdKeep: () => this.setState({ kitStale: false, kitStaleOk: true }),
pgEdOffOn: offline && !!st.pgEdit });

// ---- Property and its draft
const pin = f[n + '.pin'] || (addrF && addrF.kind === 'pin' ? 'manual' : null);
const loc = pin === 'manual' ? 'Manual pin (entered)' : addr && (j.addr || (addrF && addrF.kind === 'city')) ? 'Location: city address match, shown not stored' : addr ? 'Approximate point (draft) from the typed address' : sd.loc === 'approx' ? 'Approximate point (draft)' : sd.loc === 'pin' ? 'Pin on the map (entered)' : 'Area only: ' + (j.where || 'no point yet');
const noAddr = !addr, look = pn.unavailable;
const pos = (MAP_POS[job] || [500, 500]), mv = st.pgMove && st.pgMove.job === job ? st.pgMove : null, pinOff = mv ? [mv.dx, mv.dy] : (f[n + '.pinAt'] || [0, 0]);
Object.assign(out, { pgPr: { addr: addr || (j.where ? 'No address yet · ' + String(j.where).replace(/^no address yet\s*\(?/i, '').replace(/\)$/, '') : 'No address yet'), noAddr, loc, mapHref: 'Maps.dc.html#property=' + job, area: sd.loc === 'area' && !addr && !pin, noArea: !(sd.loc === 'area' && !addr && !pin),
pinStyle: 'transform:translate(' + (pinOff[0] * 12) + 'px,' + (pinOff[1] * 12) + 'px)', geoDown: look, canAddAddr: act && noAddr, canMove: act && !mv && !(sd.loc === 'area' && !addr && !pin), moving: !!mv,
mapAria: 'Map of ' + (addr || 'this lead') + ': ' + (sd.loc === 'area' && !addr && !pin ? 'area only, no pin' : 'pin at the property') + '. Open on the map for the full view' },
pgAddAddr: (e) => { if (can) this.pgOpenSheet('PG-ADDR', e, { q: '', pick: '' }); },
pgMoveGo: () => { if (can) this.setState({ pgMove: { job, dx: pinOff[0], dy: pinOff[1] }, pgFocus: 'pg-nudge-n' }); },
pgNudge: [['n', 'Move the pin north', 0, -1, 'N'], ['w', 'Move the pin west', -1, 0, 'W'], ['e', 'Move the pin east', 1, 0, 'E'], ['s', 'Move the pin south', 0, 1, 'S']].map((d) => ({ id: 'pg-nudge-' + d[0], aria: d[1], label: d[4],
go: () => { const m = S().pgMove; if (m) this.setState({ pgMove: Object.assign({}, m, { dx: Math.max(-3, Math.min(3, m.dx + d[2])), dy: Math.max(-3, Math.min(3, m.dy + d[3])) }) }); } })),
pgMoveSave: () => { const m = S().pgMove; if (!m || offline) return; const prev = { [n + '.pin']: f[n + '.pin'] || false, [n + '.pinAt']: f[n + '.pinAt'] || false };
this.pgPut({ [n + '.pin']: 'manual', [n + '.pinAt']: [m.dx, m.dy] }); this.setState({ pgMove: null, pgFocus: 'pg-move-b' }); this.shToast('Pin saved · manual pin (entered)', () => this.pgPut(prev)); },
pgMoveCancel: () => this.setState({ pgMove: null, pgFocus: 'pg-move-b' }), pgMoveOff: offline,
pgMoveT: mv ? (mv.dx || mv.dy ? 'Pin ' + [mv.dy ? Math.abs(mv.dy) + ' step' + (Math.abs(mv.dy) > 1 ? 's' : '') + (mv.dy < 0 ? ' north' : ' south') : '', mv.dx ? Math.abs(mv.dx) + ' step' + (Math.abs(mv.dx) > 1 ? 's' : '') + (mv.dx < 0 ? ' west' : ' east') : ''].filter(Boolean).join(' and ') + ' of where it was placed. A step is about 10 m.' : 'Pin where it was placed. Each arrow moves it about 10 m.') : '' });
const dBusy = !!(st.pgDraftBusy || {})[job], hasDraft = sd.draft === true;
Object.assign(out, { pgDr: { loading: pn.loading || dBusy, unav: look && !dBusy, show: hasDraft && !pn.loading && !look && !dBusy,
none: !hasDraft && !pn.loading && !look && !dBusy, noneT: noAddr ? 'No draft yet. It is built once the address is saved.' : 'No building in the index matches this address. The visit measures it.',
canRefresh: act && !noAddr && !dBusy && !look, label: dBusy ? 'Building…' : 'Refresh draft' },
pgDraftGo: () => { if (!can || (S().pgDraftBusy || {})[job]) return; this.setState({ pgDraftBusy: Object.assign({}, S().pgDraftBusy, { [job]: true }) }); clearTimeout(this._pgDraftT);
this._pgDraftT = setTimeout(() => this.setState({ pgDraftBusy: Object.assign({}, (this.state || {}).pgDraftBusy, { [job]: false }) }), 1100); } });

// ---- Roof history (contractor-entered; nothing is edited or deleted; disagreeing sources wait for a choice)
const hist = this.pgRoof(f, n), ch = f[n + '.histChosen'] && typeof f[n + '.histChosen'] === 'object' ? f[n + '.histChosen'] : {};
const mayChoose = this.pgGrantHist(who) && act;
out.pgHist = hist.map((h, i) => { const rival = hist.find((x, k) => k !== i && String(x.work).toLowerCase() === String(h.work).toLowerCase() && x.year !== h.year), c = ch[String(h.work).toLowerCase()];
const chosen = c && c.i === i, lost = c && c.i !== i;
return { line: h.year + ' · ' + h.work + (h.detail ? ' · ' + h.detail : ''), src: h.kind + ' · given by ' + h.given + (h.says ? ' · “' + h.says + '”' : ''), by: 'Entered by ' + h.by + ', Nov 14, 10:12 am',
dis: !!rival && !c, chosenT: chosen ? 'Chosen by ' + c.by + ': ' + c.why : lost ? 'Not chosen. Kept on file.' : '', chosenOn: !!c, canChoose: !!rival && !c && mayChoose, aria: 'Choose this one: ' + h.year + ', ' + h.work,
choose: (e) => { if (!can) return; this.kitReasonOpen({ title: 'Choose ' + h.year + ' · ' + h.work, label: 'Why this source wins', confirm: 'Choose this one', offAct: 'Choosing a source', hint: 'The other entry stays on file, marked not chosen.' }, e,
(r, t) => { const k = String(h.work).toLowerCase(), prev = Object.assign({}, ch); this.pgPut({ [n + '.histChosen']: Object.assign({}, ch, { [k]: { i, by: me.name, why: t || r || 'chosen' } }) }); this.shToast('Source chosen for ' + h.work, () => this.pgPut({ [n + '.histChosen']: prev })); }); } }; }).reverse();
Object.assign(out, { pgHistNone: !hist.length, pgHistAdd: act, pgHistAddGo: (e) => { if (can) this.pgOpenSheet('PG-HIST', e, { year: '', work: '', detail: '', kind: '', given: '', says: '' }); },
pgHistDis: out.pgHist.some((h) => h.dis), pgHistNoChoose: out.pgHist.some((h) => h.dis) && !mayChoose && act });

// ---- Storms near here (6.6)
// A point saved on this page has no stored storm figure: the card claims no result and points to the map (unknown is never zero).
const sNo = pn.unavailable, sLoad = pn.loading, kind = ((addr && !j.addr) || pin) && sd.storms !== 'hit' ? 'mapped' : sd.storms;
Object.assign(out, { pgSt: { hit: kind === 'hit' && !sNo && !sLoad, none: kind === 'none' && !sNo && !sLoad, area: kind === 'area' && !sNo && !sLoad, mapped: kind === 'mapped' && !sNo && !sLoad, map: 'Maps.dc.html#property=' + job, unav: sNo, loading: sLoad,
day: 'Maps.dc.html#storms=2026-11-13', canvass: 'Canvass.dc.html#storm=2026-11-13&km=1' } });

// ---- Possible duplicates (P-1046: same phone as P-1029)
const dupId = sd.dup || null, dj = dupId ? JOBS[dupId] : null, merged = f['merged.terry-olsen'], kept = f[n + '.dup'];
Object.assign(out, { pgDup: { on: !!dj, line: dj ? 'Same phone as ' + dupId + ' · ' + dj.addr + ' · ' + step(dj.step).name + '.' : '', href: dupId ? this.shJobHref(dupId) : 'Pipeline.dc.html',
open: !!dj && !merged && !kept, kept: !!dj && !!kept && !merged, keptT: kept ? 'Kept separate by ' + kept + ', Nov 14, 10:12 am. The card stays on both jobs for the record.' : '',
merged: !!dj && !!merged, mergedT: merged ? 'Merged. Kept the record for ' + ((customer(merged) || {}).jobs || [dupId])[0] + '. Both histories are kept.' : '', canMerge: owner && act, canKeep: act },
pgDupKeep: () => { if (!can) return; this.pgPut({ [n + '.dup']: me.name }); this.shToast('Kept separate: ' + job + ' and ' + dupId, () => this.pgPut({ [n + '.dup']: false })); this.setState({ pgFocus: 'pg-dup-h' }); },
pgDupMerge: (e) => { if (can && owner) this.kitOpen('P-126', e); } });

return Object.assign(out, this.pgSheetVals(job, n, j, f, F, E, busy, offline, set, inF, cu));
}
// Lead from: the story fact (value, reason, who, when), else the record (a walk lead reads its own record), else a company lead.
pgLeadFrom(job, f) {
const r = this.kitJobOf(job) || {}, x = f[this.pgN(job) + '.leadFrom'], seller = PEOPLE[r.soldBy] || null;
const value = x && (x.value === 'rep' || x.value === 'company') ? x.value : JOBS[job] ? leadFrom(job).value : r.leadFrom === 'rep' ? 'rep' : 'company';
return { value, seller, words: value === 'rep' && seller ? 'Found by ' + seller.name : 'Company lead' };
}
pgSalesLang(job, f) { const x = f[this.pgN(job) + '.salesLanguage'], r = this.kitJobOf(job) || {}; return x && (x.value === 'English' || x.value === 'Spanish') ? x.value : r.salesLanguage === 'Spanish' ? 'Spanish' : SALES_LANGUAGE; }
// One change to Lead from or Sales language: the fact, plus a row in the shared History (17.4); Undo puts both back.
pgLeadChange(job, key, val, text, why) {
const n = this.pgN(job), f = this.pgFactsNow(), me = this.pgMe(), at = 'Nov 14, ' + NOW.time, prev = f[n + '.' + key] || false;
this.pgPut({ [n + '.' + key]: { value: val, [key === 'leadFrom' ? 'reason' : 'note']: why, by: me.name, at } });
const hid = this.kitHistAdd(job, { src: 'Rooftec · lead', rec: 'Lead', kind: 'Customer', what: text, why: (key === 'leadFrom' ? 'Reason: ' : 'Note: ') + why });
this.shToast(text, () => { this.pgPut({ [n + '.' + key]: prev }); this.kitHistDrop(job, hid); });
}
pgSetSource(job, v) {
const n = this.pgN(job), f = this.pgFactsNow(), prev = f[n + '.source'] || false;
this.pgPut({ [n + '.source']: v });
this.shToast('Lead source: ' + v, () => this.pgPut({ [n + '.source']: prev }));
}
// Page sheets: confirm the visit, consent, add a roof history entry, add an address.
pgSheetVals(job, n, j, f, F, E, busy, offline, set, inF, cu) {
const st = this.state || {}, S = () => this.state || {}, me = this.pgMe(), pop = st.shPop || '', look = this.shPanel().unavailable;
const FIELDS = ['how', 'note', 'val', 'year', 'work', 'detail', 'kind', 'given', 'says', 'q', 'srcName'];
const opts = (key, list) => list.map((v) => ({ label: v, pressed: F[key] === v ? 'true' : 'false', pick: () => { if ((S().pgF || {})[key] !== v) set({ [key]: v }); } }));
const offAct = { 'PG-LF': 'Changing where the lead came from', 'PG-LANG': 'Changing the sales language', 'PG-SRC': 'Saving the lead source', 'PG-CONF': 'Confirming the visit', 'PG-CONS': 'Saving consent', 'PG-HIST': 'Adding a roof history entry', 'PG-ADDR': 'Saving the address' }[pop];
const out = { pgF: Object.assign(FIELDS.reduce((a, k) => Object.assign(a, { [k]: '' }), {}), F), pgErr: E, pgMsg: st.pgMsg || '', pgMsgOn: !!st.pgMsg,
pgBadA: FIELDS.reduce((a, k) => Object.assign(a, { [k]: E[k] ? 'true' : 'false' }), {}), pgIn: FIELDS.reduce((a, k) => Object.assign(a, { [k]: inF(k) }), {}),
pgStaleReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgF: Object.assign({}, this._pgF0 || {}), pgE: {}, pgMsg: '', shDirty: false }),
pgSaveOff: offline || busy, pgOffLine: offline && offAct ? offAct + ' needs a connection. Nothing was saved.' : '', pgLabel: busy ? 'Saving…' : 'Save' };
const v = this.pgVisit(job, f);
// Other lead source: the name is required.
out.pgSrcSave = () => { const t = String((S().pgF || {}).srcName || '').trim(); if (this.pgBad(t ? {} : { srcName: 'Name the source.' })) return;
this.pgSave(() => { this.setState({ shDirty: false }); this.shClose(true); this.pgSetSource(job, t); }); };
// Lead from (Owner) and Sales language: a choice and a required reason or note.
const lfNow = this.pgLeadFrom(job, f), note = () => String((S().pgF || {}).note || '').trim();
const pick2 = (list) => list.map((o) => ({ label: o[1], pressed: F.val === o[0] ? 'true' : 'false', pick: () => { if ((S().pgF || {}).val !== o[0]) set({ val: o[0] }); } }));
const slStored = !!(JOBS[job] && (JOBS[job].agreement || {}).executed) || (job === 'P-1041' && !!f['1041.agreementPrepared']);
out.pgSlHint = slStored ? 'A stored agreement and notice keep the language they were prepared in. Papers prepared after this change print in this language. The change is kept in the history.' : 'The agreement and the notice of cancellation print in this language. The change is kept in the history.';
Object.assign(out, { pgLfJob: job, pgLfOpts: pick2([['company', 'Company lead'], ['rep', 'Found by ' + (lfNow.seller ? lfNow.seller.name : 'the seller')]]), pgSlOpts: pick2([['English', 'English'], ['Spanish', 'Spanish']]),
pgLfSave: () => { const g = S().pgF || {}, cur = this.pgLeadFrom(job, this.pgFactsNow());
if (this.pgBad(Object.assign({}, g.val && g.val !== cur.value ? {} : { val: 'Choose the other value to make a change.' }, note() ? {} : { note: 'Enter the reason.' }))) return;
const why = note(), words = g.val === 'rep' && cur.seller ? 'Found by ' + cur.seller.name : 'Company lead';
this.pgSave(() => { this.setState({ shDirty: false }); this.shClose(true); this.pgLeadChange(job, 'leadFrom', g.val, 'Lead changed to ' + words, why); }); },
pgSlSave: () => { const g = S().pgF || {}, cur = this.pgSalesLang(job, this.pgFactsNow());
if (this.pgBad(Object.assign({}, g.val && g.val !== cur ? {} : { val: 'Choose the other language to make a change.' }, note() ? {} : { note: 'Enter a short note.' }))) return;
const why = note();
this.pgSave(() => { this.setState({ shDirty: false }); this.shClose(true); this.pgLeadChange(job, 'salesLanguage', g.val, 'Sales language changed to ' + g.val, why); }); } });
// Confirm the visit: how they confirmed is required.
Object.assign(out, { pgConfHows: opts('how', ['By phone', 'By text', 'By email', 'In person']), pgConfWhat: v ? v.kind + ' · ' + v.date + ', ' + v.start + ' · ' + job : '', pgConfLabel: busy ? 'Confirming…' : 'Confirm',
pgConfSave: () => { const g = S().pgF || {}; if (this.pgBad(g.how ? {} : { how: 'Choose how they confirmed.' })) return;
this.pgSave(() => { this.pgPut({ [n + '.visitConfirm']: { key: v.key, how: g.how, note: String(g.note || '').trim(), by: me.name } }); this.setState({ shDirty: false }); this.shClose(true);
this.shToast('Visit confirmed: ' + v.kind + ', ' + v.date + ', ' + v.start, () => this.pgPut({ [n + '.visitConfirm']: false })); }); } });
// Consent for one channel: Yes, No or Unknown, and how we know (required for Yes).
const chn = F.ch || 'call';
Object.assign(out, { pgConsT: 'May ' + chn, pgConsOpts: [['yes', 'Yes'], ['no', 'No'], ['unknown', 'Unknown']].map((o) => ({ label: o[1], pressed: F.val === o[0] ? 'true' : 'false', pick: () => { if ((S().pgF || {}).val !== o[0]) set({ val: o[0] }); } })),
pgConsHint: chn === 'call' ? 'Unknown never blocks a call the customer asked for.' : 'Unknown is treated as no: ' + (chn === 'text' ? 'Text' : 'Email') + ' stays off until this is yes.',
pgConsSave: () => { const g = S().pgF || {}; if (this.pgBad(g.val === 'yes' && !String(g.how || '').trim() ? { how: 'Say how we know, like “she texted us first, Nov 13”.' } : {})) return;
this.pgSave(() => { const cur = this.pgConsent(j.cust, j, this.pgFactsNow()), prev = this.pgFactsNow()['consent.' + j.cust] || false;
this.pgPut({ ['consent.' + j.cust]: Object.assign({ call: cur.call, text: cur.text, email: cur.email }, { [g.ch]: g.val, how: Object.assign({}, cur.how || {}, { [g.ch]: String(g.how || '').trim() }) }) });
this.setState({ shDirty: false }); this.shClose(true); this.shToast('May ' + g.ch + ': ' + g.val + ' · ' + cu.name, () => this.pgPut({ ['consent.' + j.cust]: prev })); }); } });
// Roof history entry
Object.assign(out, { pgHistKinds: [{ v: '', label: 'Choose a kind' }].concat(['Customer said', 'Permit record', 'Invoice or receipt', 'Seen on the roof', 'Other'].map((x) => ({ v: x, label: x }))),
pgHistSave: () => { const g = S().pgF || {}, errs = {}, y = String(g.year || '').trim();
if (!/^(19|20)\d\d$/.test(y) || Number(y) > 2026) errs.year = 'Enter a year like 2011, not after 2026.';
if (!String(g.work || '').trim()) errs.work = 'Enter the work, like “Full replacement”.';
if (!g.kind) errs.kind = 'Choose the kind of source.';
if (!String(g.given || '').trim()) errs.given = 'Say who gave it, like “Terry Olsen, on the phone”.';
if (this.pgBad(errs, Object.keys(errs).length > 1 ? 'Fix the ' + Object.keys(errs).length + ' marked fields. Nothing was saved.' : '')) return;
this.pgSave(() => { const list = this.pgArr(this.pgFactsNow()[n + '.roofHistory']), prev = list.slice();
this.pgPut({ [n + '.roofHistory']: list.concat({ year: y, work: String(g.work).trim(), detail: String(g.detail || '').trim(), kind: g.kind, given: String(g.given).trim(), says: String(g.says || '').trim(), by: me.name }) });
this.setState({ shDirty: false }); this.shClose(true); this.shToast('Roof history entry added: ' + y + ', ' + String(g.work).trim(), () => this.pgPut({ [n + '.roofHistory']: prev })); }); } });
// Add address: search, or drop a pin instead.
const q = String(F.q || '').trim(), ql = q.toLowerCase();
const known = JOB_ORDER.map((id) => JOBS[id]).filter((x) => x.addr).map((x) => x.addr).filter((a, i, all) => all.indexOf(a) === i);
const results = !look && q.length >= 2 ? known.filter((a) => a.toLowerCase().indexOf(ql) >= 0).slice(0, 3).map((a) => ({ text: a, kind: 'city', label: a + ', Sioux Falls', sub: 'City address record · shown, not stored' }))
.concat([{ text: q, kind: 'approx', label: 'Use “' + q + '” as typed', sub: 'Approximate · saved as a draft' }]) : [];
const pickA = F.pick ? JSON.parse(F.pick) : null;
const saveA = (a, toast) => this.pgSave(() => { const prev = this.pgFactsNow()[n + '.addr'] || false; this.pgPut({ [n + '.addr']: a }); this.setState({ shDirty: false }); this.shClose(true); this.shToast(toast, () => this.pgPut({ [n + '.addr']: prev })); });
Object.assign(out, { pgAddr: { results: results.map((r) => ({ label: r.label, sub: r.sub, pressed: pickA && pickA.text === r.text && pickA.kind === r.kind ? 'true' : 'false', pick: () => set({ pick: JSON.stringify({ text: r.text, kind: r.kind }) }) })),
has: results.length > 0, down: look, up: !look, picked: pickA ? pickA.text + (pickA.kind === 'city' ? ' · city address record' : ' · approximate, saved as a draft') : '', pickedOn: !!pickA },
pgAddrSave: () => { const g = S().pgF || {}; if (this.pgBad(g.pick ? {} : { q: look ? 'Address lookup is down. Drop a pin instead.' : 'Search, then choose a result.' })) return; const a = JSON.parse(g.pick); saveA(a, 'Address saved: ' + a.text); },
pgAddrPin: () => saveA({ text: 'Pin dropped on the map', kind: 'pin' }, 'Pin saved · manual pin (entered). The address can follow.') });
return out;
}
// PAGE:LOGIC end
}
Component.page = PAGE;

return Component;
}
