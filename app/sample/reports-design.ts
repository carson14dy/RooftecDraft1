// The sample build's Reports and exports board (logic move, 2026-12-14). The design's own logic for the pinned Reports.dc.html, relocated here from
// app/ui/legacy/Reports.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  FIGURES, story, role, PEOPLE, SETTINGS, word, DOCS, person,
  JOBS, OPEN_JOBS, moneyNow, usd, moneyDocs, NOW, PICKLISTS, LEAD_SOURCES,
  RETIRE_REASONS, BUILDINGS, may,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Reports.dc.html', title: 'Reports and exports', nav: null, frame: null, tab: null, defaultJob: 'P-1039', area: 'reports' };
// PAGE end

export function sampleReports(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's name is the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Reports and exports: six sections picked by the hash (#dates #receivables #margin #quality #canvass #exports); #quality&fig=<id> opens that figure's definition.
// Owner: everything. Sales: Paperwork dates (no amounts) and their own first replies; the other sections read "Owner only.". The General contractor
// gets the permission panel. PAGE.area 'reports' is none for Sales and GC; pageVals reopens the page for a role that files leads (Sales), see pgGate.
// Speed and quality figures come from FIGURES (6.11); what this page records (fixes, baseline, review results, coverage, exports) is in the story store.
pgSecs() { return [['dates', 'Paperwork dates'], ['receivables', 'Receivables by job'], ['margin', 'Margin by job'], ['quality', 'Speed and quality'], ['canvass', 'Canvass'], ['exports', 'Exports']]; }
pgFromHash() {
let raw = ''; try { raw = String(window.location.hash || '').replace(/^#/, ''); } catch (e) {}
const parts = raw.split('&'), sec = this.pgSecs().some((s) => s[0] === parts[0]) ? parts[0] : '';
const f = parts.find((p) => p.indexOf('fig=') === 0), fig = f ? decodeURIComponent(f.slice(4)) : '';
return { sec, fig: FIGURES.rows.some((r) => r.id === fig) ? fig : '' };
}
pgList(k) { const v = story()[k]; return Array.isArray(v) ? v : []; }
pageState() {
const h = this.pgFromHash(), s = story();
return { pgSec: h.sec || (h.fig ? 'quality' : 'dates'), pgFigAsk: h.fig, pgPeriod: 'since', pgSoon: false, pgFig: '', pgF: {}, pgE: {}, pgMsg: '', pgFocus: '', pgWhat: '',
pgFixes: this.pgList('reports.fixes'), pgBase: s['reports.baseline'] && typeof s['reports.baseline'] === 'object' ? s['reports.baseline'] : null,
pgRevs: this.pgList('reports.reviews'), pgCovSet: s['reports.coverage'] && typeof s['reports.coverage'] === 'object' ? s['reports.coverage'] : {}, pgExp: this.pgList('reports.exports') };
}
pgMount() {
this._pgHash = () => { const h = this.pgFromHash(); if (!h.sec && !h.fig) return; if ((this.state || {}).shPop) this.shClose(true);
this.setState({ pgSec: h.sec || 'quality', pgFigAsk: h.fig }, () => this.pgFigArrive()); };
try { window.addEventListener('hashchange', this._pgHash); } catch (e) {}
this.pgFigArrive();
}
pgUnmount() { try { window.removeEventListener('hashchange', this._pgHash); } catch (e) {} clearTimeout(this._pgFigT); }
pgUpdate(p) {
const st = this.state || {};
if (st.pgFocus && st.pgFocus !== p.pgFocus) { const el = this.shEl(st.pgFocus); if (el) el.focus(); this.setState({ pgFocus: '' }); }
}
// &fig=<id> on arrival: open that figure's definition from its value button, once the table is drawn (Owner only).
pgFigArrive() {
const id = (this.state || {}).pgFigAsk; if (!id) return;
clearTimeout(this._pgFigT);
this._pgFigT = setTimeout(() => { if (role((this.state || {}).shWho) !== 'owner') return; let b = null;
try { b = document.querySelector('tr[data-fig="' + id + '"] .pg-val'); if (b) b.scrollIntoView({ block: 'center' }); } catch (e) {}
this.setState({ pgFigAsk: '' }); this.shOpen('PG-FIG', b, { pgFig: id }); }, 120);
}
pgPeriods() { return [['month', 'This month'], ['last', 'Last month'], ['since', 'Since Oct 20']]; }
pgMed(a) { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1, v = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; return Number.isInteger(v) ? v : Number(v.toFixed(1)); }
// Jobs a figure's event links to: a lead's speed card, a quote's versions, otherwise the job's overview.
pgJobHref(id, kind) {
if (!/^P-\d{4}$/.test(id)) return 'Pipeline.dc.html#stage-leads';
return kind === 'lead' ? 'Project-Lead.dc.html#job=' + id + '&s=speed' : kind === 'quote' ? 'Survey2-Quote.dc.html#job=' + id + '&s=versions' : 'Survey2-Project.dc.html#job=' + id;
}
// The speed and quality figures for the period, with what this page has recorded laid over them.
pgFigures() {
const st = this.state || {}, P = st.pgPeriod || 'since', inP = (d) => P === 'since' || (P === 'month' ? /^Nov/.test(d) : /^Oct/.test(d));
const base = st.pgBase, revs = st.pgRevs || [], s = st.shStory || {};
const who = (id) => PEOPLE[id] ? PEOPLE[id].name : id;
const fc = FIGURES.firstContact.filter((r) => inP(r[1]));
const ev = (t, href) => ({ t, href: href || '', noHref: !href });
const fcEv = fc.map((r) => ev(r[0] + ' · ' + r[1] + ' · ' + r[2] + ' min · ' + who(r[3]), this.pgJobHref(r[0], 'lead')));
const sec = FIGURES.sectionsToApproved.map((r) => r.concat([/^P-103[26]/.test(r[0]) ? 'Oct' : 'Nov'])).filter((r) => inP(r[r.length - 1]));
const fixes = [{ job: 'P-1036', text: 'quote v1 re-issued as v2 to add two skylight flashing kits', on: 'Oct 27', min: 12 }].concat(st.pgFixes || []).filter((x) => inP(x.on));
const ret = Object.keys(s).filter((k) => /^\d{4}\.v\d+\.returned$/.test(k) && s[k]);
const src = this.pgSourceRows();
const NO = 'unknown: no events yet', NB = 'unknown: baseline not entered';
const rv = (id) => revs.filter((r) => r.fig === id).slice().reverse();
const out = {};
FIGURES.rows.forEach((r) => { out[r.id] = { id: r.id, group: r.group, figure: r.figure, how: r.how, pass: r.pass, value: r.value, grade: 'unknown', ev: [], evText: this.pgPlain(r.events) }; });
const set = (id, o) => Object.assign(out[id], o);
const grade = (ok) => (ok ? 'Met' : 'Not met');
['first-contact', 'waiting', 'over30', 'returned', 'sources', 'photos-waiting'].forEach((id) => set(id, { grade: 'free' }));
set('lost', { grade: 'Met', ev: [ev('Nightly count, today 3:17 am', 'Settings.dc.html#data')] });
set('mismatch', { grade: 'Met', evText: 'none' });
set('fixes', { value: fixes.length + ' · baseline ' + (base ? base.fixes : 'unknown: not entered'), grade: grade(fixes.length === 0),
ev: fixes.map((x) => ev(x.job + ': ' + x.text + ', ' + x.on + ', ' + x.min + ' min', 'Survey2-Project.dc.html#job=' + x.job)), evText: fixes.length ? fixes.length + ' in the fix log' : 'none' });
const fm = this.pgMed(fc.map((r) => r[2]));
set('first-contact', { value: fm === null ? NO : fm + ' min (' + fc.length + ' leads)' + (fm > 30 ? ', over 30' : ''), ev: fcEv, evText: fc.length ? 'the ' + fc.length + ' first-contact rows' : 'none' });
set('waiting', { ev: [ev('P-1046, waiting 20 min', this.pgJobHref('P-1046', 'lead')), ev('Website request, east side, waiting 57 min', 'Pipeline.dc.html#stage-leads')] });
const o30 = fc.filter((r) => r[2] > 30);
set('over30', { value: fc.length ? String(o30.length) : NO, ev: o30.map((r) => ev(r[0] + ', ' + r[2] + ' min', this.pgJobHref(r[0], 'lead'))), evText: o30.length ? o30.map((r) => r[0] + ', ' + r[2] + ' min').join(' · ') : 'none' });
const sm = this.pgMed(sec.map((r) => r[1]));
set('sections-pdf', { value: sm === null ? NO : sm + ' min (' + sec.length + ' quotes): ' + grade(sm <= 5), grade: sm === null ? 'unknown' : grade(sm <= 5),
ev: sec.map((r) => ev(r[0] + ' · ' + r[1] + ' min' + (r[2] && r[2] !== 'Oct' && r[2] !== 'Nov' ? ' (' + r[2] + ')' : ''), this.pgJobHref(r[0].slice(0, 6), 'quote'))), evText: sec.length ? 'the ' + sec.length + ' quote rows' : 'none' });
set('arrival-pdf', { pass: base ? 'at or below the baseline (' + base.arrive + ' min)' : r0('arrival-pdf').pass, evText: 'none: no arrival has been marked' });
set('office-min', { value: base ? NO : NB, pass: base ? 'at or below the baseline (' + base.office + ' min)' : r0('office-min').pass });
set('returned', { value: String(ret.length), ev: ret.map((k) => ev('P-' + k.split('.')[0] + ' ' + k.split('.')[1] + ' returned to the preparer', this.pgJobHref('P-' + k.split('.')[0], 'quote'))), evText: ret.length ? ret.length + ' Return actions' : 'none' });
const total = src.reduce((a, x) => a + x.n, 0);
set('sources', { value: total + ': ' + src.map((x) => x.name + ' ' + x.n).join(' · ') + (P === 'since' ? ' (This month: ' + this.pgSourceRows('month').reduce((a, x) => a + x.n, 0) + ')' : ''),
ev: [ev('Every job and Opportunity Lead, by source', 'Index.dc.html#tab=jobs')], evText: P === 'last' ? 'the 4 numbered jobs from October' : P === 'month' ? 'the 6 numbered jobs filed in November and the 12 not filed' : this.pgPlain(r0('sources').events) });
set('photos-waiting', { ev: [ev('Jaran’s phone, 4 photos since Fri 4:52 pm', 'Survey2-Crew.dc.html#job=P-1036&tab=uploads'), ev('Carson’s phone, 1 photo since Oct 24', 'Survey2-Project.dc.html#job=P-1039')] });
set('no-offsite', { grade: 'Not met', ev: [ev('Data and backups: the off-site copy is not set up', 'Settings.dc.html#data')] });
set('short', P === 'last' ? { value: NO, evText: 'none' } : { grade: 'Not met', ev: [ev('P-1032: 3 bundles returned Thu Nov 12, with a photo of the slip', 'Project-Materials.dc.html#job=P-1032&tab=returns')] });
set('draft-measured', { grade: 'Not met', ev: this.pgDraftRows().map((d) => ev(d.id + (d.part ? ' ' + d.part : '') + ': draft ' + d.draft + ', ' + (d.meas === 'not measured' ? d.meas : 'measured ' + d.meas), d.href)), evText: '5 roofs, in the table below' });
set('margin', { value: 'unknown', popValue: r0('margin').value, chip: true, evText: 'none' });
set('effort', { value: base ? NO : NB });
['wipe', 'restore', 'export', 'unaided', 'teachback'].forEach((id) => {
const l = rv(id), last = l[0], keep = id === 'restore' ? [ev('Data and backups', 'Settings.dc.html#data')] : [];
if (!last) { set(id, { ev: keep }); return; }
set(id, { value: last.res + ' · ' + last.who + ' · ' + last.date, grade: last.res === 'Passed' ? 'Met' : 'Not met',
ev: l.map((x) => ev(x.res + ', checked by ' + x.who + ', ' + x.date + (x.note ? ': ' + x.note : ''))).concat(keep), evText: l.length + (l.length === 1 ? ' result recorded' : ' results recorded') });
});
function r0(id) { return FIGURES.rows.find((x) => x.id === id); }
return FIGURES.rows.map((r) => out[r.id]);
}
// Plan section numbers in registry text never print.
pgPlain(t) { return String(t).replace(/\s*\(\d+\.\d+[a-z]?\)/g, ''); }
// Leads received per source: [source, October (from Oct 20), November]; 6.4a and the 6.11 sources row.
pgSourceRows(per) {
const P = per || (this.state || {}).pgPeriod || 'since';
return [['Website form', 2, 3], ['Referral', 0, 4], ['Canvass', 0, 6], ['Phone call', 0, 2], ['Booking', 0, 2], ['Yard sign', 1, 0], ['Repeat customer', 0, 1], ['Neighbor of a Rooftec job', 1, 0], ['City permit record', 0, 0]]
.map((x) => ({ name: x[0], n: P === 'month' ? x[2] : P === 'last' ? x[1] : x[1] + x[2] }));
}
pgDraftRows() {
return [['P-1039', '', '23.40', '22.80', '+0.60'], ['P-1036', '', '27.10', '28.00', '−0.90'], ['P-1032', '', '35.20', '36.00', '−0.80'], ['P-1043', '', '21.60', '22.40', '−0.80'],
['P-1041', 'house', '21.90', '22.50', '−0.60'], ['P-1041', 'detached garage', '2.50', 'not measured', 'not measured']]
.map((x) => ({ id: x[0], part: x[1], draft: x[2], meas: x[3], diff: x[4], href: 'Project-Measure.dc.html#job=' + x[0] + '&s=sections' }));
}
// A K1 chip built the way the kit builds kitChips (pages cannot read kit values inside pageVals).
pgChip(k) {
const c = SETTINGS.find((x) => this.kitSetKey(x) === k); if (!c) return {};
const isSet = this.kitIsSet(c), prov = !isSet && c.status === 'Provisional', word = isSet ? 'set' : prov ? 'provisional' : 'unknown';
return { label: word + ' · ' + c.name + (c.id ? ' · ' + c.id : '') + ' · ' + c.who, cls: 'kit-chip sv-f' + (prov ? ' is-prov' : isSet ? ' is-set' : ''),
aria: c.name + (c.id ? ', ' + c.id : '') + ', ' + word + '. ' + c.who.replace(/^./, (x) => x.toUpperCase()) + ' sets it. Open the setting', open: (e) => this.kitSetOpen(k, e) };
}
pgOpenSheet(id, e, F) {
this.shOpen(id, e && e.currentTarget, { pgF: F, pgE: {}, pgMsg: '', kitStale: false, kitStaleOk: false });
}
pgBad(E) { const k = Object.keys(E); if (!k.length) return false; this.setState({ pgE: E, pgMsg: 'Nothing was saved. ' + E[k[0]], pgFocus: 'pg-f-' + k[0] }); return true; }
pgRecord(key, list, stateKey, toast) {
story(key, list); this.setState({ [stateKey]: list, shStory: story() });
this.kitDone(toast, null, true);
}
pgFixSave() {
const st = this.state || {}, F = st.pgF || {}, E = {};
if (this.shOffline() || st.kitBusy) return;
if (!String(F.what || '').trim()) E.what = 'Say what was fixed.';
if (!F.job) E.job = 'Choose the job.';
if (!F.doc) E.doc = F.job ? 'Choose the signed document.' : 'Choose the job first, then its signed document.';
if (!/^\d{1,3}$/.test(String(F.min || '').trim()) || Number(F.min) < 1) E.min = 'Enter the minutes as a whole number, like 12.';
if (this.pgBad(E)) return;
this.kitSave(() => this.kitRun(() => {
const d = DOCS.find((x) => x.id === F.doc) || {};
const rec = { job: F.job, text: String(F.what).trim() + ' (' + (d.label || F.doc) + ')', on: 'Nov 14', min: Number(F.min), by: OWNER };
this.pgRecord('reports.fixes', ((this.state || {}).pgFixes || []).concat([rec]), 'pgFixes', 'Paperwork fix logged for ' + F.job + '. The fixes figure counts it.');
}));
}
pgBaseKeys() { return [['fixes', 'Paperwork fixes per job'], ['arrive', 'Minutes from arrival to approved quote'], ['roof', 'Minutes on the roof'], ['office', 'Office minutes per job'], ['photos', 'Photos and documents per job']]; }
pgBaseSave() {
const st = this.state || {}, F = st.pgF || {}, E = {};
if (this.shOffline() || st.kitBusy) return;
this.pgBaseKeys().forEach((k) => { if (!/^\d{1,4}$/.test(String(F[k[0]] || '').trim())) E[k[0]] = 'Enter a whole number, 0 or more.'; });
if (this.pgBad(E)) return;
this.kitSave(() => this.kitRun(() => {
const rec = { by: OWNER, at: 'Nov 14, 10:12 am' }; this.pgBaseKeys().forEach((k) => { rec[k[0]] = Number(String(F[k[0]]).trim()); });
story('reports.baseline', rec); this.setState({ pgBase: rec, shStory: story() });
this.kitDone('Baseline entered. Comparisons now use it.', null, true);
}));
}
pgRevFigs() { return [['wipe', 'Photo wipe check'], ['restore', 'Restore check'], ['export', 'Export reopens without Rooftec'], ['unaided', 'A new person works a job file unaided'], ['teachback', 'Job-summary teach-back']]; }
pgRevSave() {
const st = this.state || {}, F = st.pgF || {}, E = {};
if (this.shOffline() || st.kitBusy) return;
if (!F.fig) E.fig = 'Choose the figure.';
if (!F.res) E.res = 'Choose Passed or Did not pass.';
if (!/^[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4}$/.test(String(F.date || '').trim())) E.date = 'Enter a date like Nov 14, 2026.';
if (!String(F.who || '').trim()) E.who = 'Enter who checked.';
if (this.pgBad(E)) return;
this.kitSave(() => this.kitRun(() => {
const name = (this.pgRevFigs().find((x) => x[0] === F.fig) || [])[1];
const rec = { fig: F.fig, res: F.res, date: String(F.date).trim(), who: String(F.who).trim(), note: String(F.note || '').trim() };
this.pgRecord('reports.reviews', ((this.state || {}).pgRevs || []).concat([rec]), 'pgRevs', name + ': ' + rec.res + ', checked by ' + rec.who);
}));
}
// One activity row per export, in the story store so the activity record keeps it.
pgExportRow(t) { const l = ((this.state || {}).pgExp || []).concat([{ t, by: OWNER, at: '10:12 am' }]); story('reports.exports', l); this.setState({ pgExp: l, shStory: story() }); }
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, R = role(who), owner = R === 'owner', sales = !owner && R !== 'gc', me = person(who), pn = this.shPanel(), offline = this.shOffline();
const sec = st.pgSec || 'dates', busy = !!st.kitBusy, per = this.pgPeriods().find((p) => p[0] === (st.pgPeriod || 'since')), s = st.shStory || {};
const is = {}; this.pgSecs().forEach((x) => { is[x[0]] = x[0] === sec; });
const out = { pgOwner: owner, pgSales: sales, pgDeny: !owner, pgIs: is, pgAsOf: pn.offline, pgOffline: offline, pgRetry: pn.retry, pgPeriodLabel: per[1],
pgTabs: this.pgSecs().map((x) => ({ label: x[1], href: '#' + x[0], cur: x[0] === sec ? 'page' : null })),
pgPeriodOpen: (e) => this.shToggle('PG-PERIOD', e),
pgPeriods: this.pgPeriods().map((p) => ({ label: p[1], on: p[0] === per[0], checked: p[0] === per[0] ? 'true' : 'false', pick: () => { this.shClose(); if (p[0] !== per[0]) this.setState({ pgPeriod: p[0] }); } })),
pgCsvHold: offline || busy, pgCsvOff: owner && offline, pgCsvLabel: busy && st.pgWhat === 'csv' ? 'Exporting…' : 'Export CSV',
pgCsv: () => { if (offline || S().kitBusy) return; this.setState({ pgWhat: 'csv' }); this.kitRun(() => { this.pgExportRow('Speed and quality report, CSV · ' + per[1]); this.shToast('Report exported. The export is on the audit trail.', null, true); }); } };

// Paperwork dates: every running or coming legal date, soonest first. A date opens the clock detail (P-59) or the lien popover (P-70).
const lien = this.kitLien(), v2 = s['1041.validUntil'], ok2 = !!s['1041.quoteApproved'];
const clock = (lane) => (e) => this.kitClockOpen(lane, e);
const dates = [
{ job: 'P-1039', what: 'SD right to cancel ends', when: 'Mon Nov 16, 2:10 pm', open: clock('sd'), soon: true, src: 'Project-Agreement.dc.html#job=P-1039&s=clocks', srcLabel: 'Agreement, clocks' },
{ job: 'P-1039', what: 'FTC cooling-off ends', when: 'Tue Nov 17, 11:59 pm', open: clock('ftc'), soon: true, src: 'Project-Agreement.dc.html#job=P-1039&s=clocks', srcLabel: 'Agreement, clocks' },
{ job: 'P-1039', what: 'Order hold release', chip: 'CLK6', soon: true, src: 'Project-Agreement.dc.html#job=P-1039&s=hold', srcLabel: 'Agreement, hold' },
{ job: 'P-1039', what: 'Owner override opens', when: 'Wed Nov 18, 12:00 am', open: clock('override'), soon: true, src: 'Project-Agreement.dc.html#job=P-1039&s=clocks', srcLabel: 'Agreement, clocks' },
{ job: 'P-1041', what: 'Quote v' + ((s['1041.approved'] || {}).v || 2) + ' valid until', when: !ok2 ? 'not approved yet' : v2 ? String(v2) : '', chip: ok2 && !v2 ? 'CLK10' : '', soon: ok2 && (!v2 || /Nov (1[4-9]|2[01])\b/.test(String(v2))), src: 'Survey2-Quote.dc.html#job=P-1041&s=versions', srcLabel: 'Quote, versions' },
{ job: 'P-1039', what: 'Refund due if cancelled today', when: JOBS['P-1039'].clocks.refundIfCancelledToday, open: clock('sd'), soon: false, src: 'Project-Payments.dc.html#job=P-1039&s=refund', srcLabel: 'Payments, refund' },
{ job: 'P-1032', what: 'Lien deadline', when: lien.unknown ? 'unknown: no work day and no material delivery is recorded yet' : lien.date, open: (e) => this.kitOpen('P-70', e), chip: 'CLK9', soon: false, src: 'Project-Payments.dc.html#job=P-1032&s=lien', srcLabel: 'Payments, lien' },
{ job: 'Jaran', what: 'Insurance certificate expires', when: 'Mar 31, 2027', soon: false, owner: true, src: 'TeamHub-People.dc.html', srcLabel: 'Team Hub, People' }];
const shown = dates.filter((d) => (owner || !d.owner) && (!st.pgSoon || d.soon));
out.pgDates = shown.map((d) => Object.assign({}, d, { isBtn: !!d.open && !!d.when, isText: !d.open && !!d.when, hasChip: !!d.chip, chip: d.chip ? this.pgChip(d.chip) : {} }));
Object.assign(out, { pgDAll: st.pgSoon ? 'false' : 'true', pgDSoon: st.pgSoon ? 'true' : 'false', pgDatesAny: shown.length > 0, pgDatesNone: shown.length === 0,
pgDatesAll: () => { if (S().pgSoon) this.setState({ pgSoon: false }); }, pgDatesSoon: () => { if (!S().pgSoon) this.setState({ pgSoon: true }); } });

// Receivables by job (Owner). Money is per job; the totals row needs the viewer's Show revenue totals.
// C2: every figure from the kit's moneyNow, so this table agrees with the Payments ledger (made invoices, credit memos, walk ledger rows). Unknown stays null.
const recIds = OPEN_JOBS.filter((id) => (moneyNow(id) || {}).contract !== null), mn = {}; recIds.forEach((id) => { mn[id] = moneyNow(id); });
const rec = recIds.map((id) => { const m = mn[id]; return { id, contract: m.contract, invoiced: m.invoiced, collected: m.collected, pending: m.pending, held: m.held, outstanding: m.outstanding,
left: m.invoiced === null || m.inst.some((i) => i.amount === null || i.got === null) ? null : Math.round(m.inst.filter((i) => !i.invoiced).reduce((a, i) => a + Math.max(0, i.amount - i.got), 0) * 100) / 100 }; });
const money = (r) => ({ contract: usd(r.contract), invoiced: usd(r.invoiced), collected: usd(r.collected), pending: usd(r.pending), held: usd(r.held), outstanding: usd(r.outstanding), left: usd(r.left) });
const totOn = owner && !!(st.shRev || {})[R], sum = (k) => (rec.some((r) => r[k] === null) ? null : rec.reduce((a, r) => a + r[k], 0));
Object.assign(out, { pgRec: rec.map((r) => Object.assign({ id: r.id, addr: JOBS[r.id].addr, href: 'Project-Payments.dc.html#job=' + r.id + '&s=ledger' }, money(r))),
pgRecTot: totOn ? [Object.assign({ label: 'All jobs' }, money({ contract: sum('contract'), invoiced: sum('invoiced'), collected: sum('collected'), pending: sum('pending'), held: sum('held'), outstanding: sum('outstanding'), left: sum('left') }))] : [],
pgRecOff: owner && !totOn });
// Unpaid invoices by age (D48, Owner): invoiced and not collected, per job, from the invoice date to today. Totals row only with Show revenue totals on.
const age = (on) => Math.round((this.kitToday() - this.kitDay(on)) / 864e5), BK = [[30, 'b1'], [60, 'b2'], [90, 'b3'], [Infinity, 'b4']];
// One row per installment moneyNow marks invoiced with an invoice date and something still asked. The date: the made invoice's, else the
// registry's "<inst> invoice <date>", else today for the older fact <n>.<inst>Invoiced.
const invOn = (id, name) => { const lc = name.toLowerCase(), d = moneyDocs(id).filter((x) => x.kind === 'Invoice' && String(x.inst).toLowerCase() === lc && x.on).pop();
const m = (JOBS[id].documents || []).map((t) => new RegExp('^' + lc + ' invoice (?:of )?(.+)$').exec(t)).find(Boolean);
const on = d ? d.on : m ? m[1] : s[id.replace('P-', '') + '.' + lc + 'Invoiced'] ? NOW.short : ''; return String(on || '').replace(/^[A-Za-z]{3,9},?\s+(?=[A-Za-z]{3})/, ''); };
const unpaid = [].concat(...recIds.map((id) => mn[id].inst.filter((i) => i.invoiced && i.asks > 0).map((i) => ({ id, inst: i.name, amount: i.asks, on: invOn(id, i.name) })))).filter((x) => x.on)
.map((x) => { const d = age(x.on), b = (BK.find((k) => d <= k[0]) || BK[3])[1]; return Object.assign(x, { days: d, b }); });
const ageCells = (list) => { const o = {}; BK.forEach((k) => { const v = list.filter((x) => x.b === k[1]).reduce((a, x) => a + x.amount, 0); o[k[1]] = list.some((x) => x.b === k[1]) ? usd(v) : 'none'; }); return o; };
Object.assign(out, { pgAge: unpaid.map((x) => Object.assign({ id: x.id, href: 'Project-Payments.dc.html#job=' + x.id + '&s=ledger', what: x.inst + ' invoice, ' + x.on + ' · ' + x.days + (x.days === 1 ? ' day' : ' days') }, ageCells([x]))),
pgAgeTot: totOn && unpaid.length ? [Object.assign({ label: 'All jobs' }, ageCells(unpaid))] : [], pgAgeAny: unpaid.length > 0, pgAgeNone: !unpaid.length });

// Margin by job (Owner): costs on file, labor at LAB-1; overhead (PRC-5) and excise (MNY-4) unknown, so every margin is incomplete.
out.pgMar = [
{ id: 'P-1039', contract: usd(mn['P-1039'].contract), mat: null, labor: usd(22.8 * 100), laborNote: '22.80 squares at $100.00' },
{ id: 'P-1036', contract: usd(mn['P-1036'].contract), mat: usd(Math.round(PICKLISTS['P-1036'].lines.reduce((a, l) => a + (l[4] || 0), 0) * 100) / 100), matNote: 'known so far; ' + PICKLISTS['P-1036'].lines.filter((l) => l[3] === null).map((l) => l[0].toLowerCase().replace(/ \(box\)$/, '')).join(', ').replace(/, ([^,]*)$/, ' and $1') + ' prices are not entered', labor: usd(28 * 100), laborNote: '28.00 squares at $100.00' },
{ id: 'P-1032', contract: usd(mn['P-1032'].contract), mat: usd(3800), matNote: 'supplier invoice $4,000.00 less a $200.00 credit, paid', labor: usd(36 * 100), laborNote: '36.00 squares at $100.00' }]
.map((r) => Object.assign(r, { addr: JOBS[r.id].addr, href: 'Survey2-Project.dc.html#job=' + r.id, matKnown: r.mat !== null, matChip: r.mat === null }));

// Speed and quality (Owner): K2 panel states on the table; first use shows every figure as "unknown: no events yet".
const figs = this.pgFigures();
const gradeOf = (g) => (g === 'free' ? 'shown, not graded' : g);
const figRow = (f) => ({ ...f, grade: gradeOf(f.grade), pass: f.grade === 'free' ? String(f.pass).replace(/^shown, not graded;?\s*/, '') : f.pass, gradeCls: 'pg-grade is-' + (f.grade === 'Met' ? 'met' : f.grade === 'Not met' ? 'not' : f.grade === 'free' ? 'free' : 'unk'),
isMet: f.grade === 'Met', isNot: f.grade === 'Not met', isUnk: f.grade === 'unknown', isFree: f.grade === 'free', chip: !!f.chip,
aria: f.figure + ': ' + f.value + '. Open how it is counted', open: (e) => this.shOpen('PG-FIG', e.currentTarget, { pgFig: f.id }) });
const groups = []; figs.forEach((f) => { let g = groups.find((x) => x.name === f.group); if (!g) { g = { name: f.group, rows: [] }; groups.push(g); } g.rows.push(figRow(f)); });
const fd = figs.find((f) => f.id === st.pgFig);
const fdFirst = pn.first && fd;
Object.assign(out, { pgQReady: pn.ready, pgQFirst: pn.first, pgQLoading: pn.loading, pgQUnavailable: pn.unavailable, pgFigGroups: groups,
pgFigFirst: figs.map((f) => ({ figure: f.figure, pass: f.pass, aria: f.figure + ': unknown, no events yet. Open how it is counted', open: (e) => this.shOpen('PG-FIG', e.currentTarget, { pgFig: f.id }) })),
pgFd: fd ? { figure: fd.figure, how: fd.how, pass: fd.pass, value: fdFirst ? 'unknown: no events yet' : fd.popValue || fd.value, grade: fdFirst ? 'unknown' : gradeOf(fd.grade),
ev: fdFirst ? [] : fd.ev, hasEv: !fdFirst && fd.ev.length > 0, noEv: !!fdFirst || !fd.ev.length } : { figure: '', ev: [], hasEv: false, noEv: true },
pgBaseLine: st.pgBase ? 'Baseline entered by ' + st.pgBase.by + ', ' + st.pgBase.at + ': ' + st.pgBase.fixes + ' fixes, ' + st.pgBase.arrive + ' min arrival to approved quote, ' + st.pgBase.roof + ' min on the roof, ' + st.pgBase.office + ' office min, ' + st.pgBase.photos + ' photos and documents per job.'
: 'Baseline not entered. Every comparison with the paper job reads "unknown: baseline not entered".',
pgBaseLabel: st.pgBase ? 'Enter a new baseline…' : 'Enter baseline…',
pgSources: this.pgSourceRows().map((x) => ({ ...x, href: 'Index.dc.html#tab=jobs&source=' + encodeURIComponent(x.name), aria: x.name + ', ' + x.n + ' leads. Open the jobs from this source' })),
pgSourcesN: this.pgSourceRows().reduce((a, x) => a + x.n, 0),
pgFixRows: [{ job: 'P-1036', text: 'Quote v1 re-issued as v2 to add two skylight flashing kits', on: 'Oct 27', min: 12, by: OWNER }].concat(st.pgFixes || [])
.map((x) => ({ job: x.job, href: 'Survey2-Project.dc.html#job=' + x.job, text: x.text.replace(/^./, (c) => c.toUpperCase()), meta: x.on + ' · ' + x.min + ' min · ' + (x.by || OWNER) })),
pgDraft: this.pgDraftRows() });
// D48 count tables (Owner): counts and percents only, rows in team or list order, nobody ranked.
const P = st.pgPeriod || 'since', inD = (d) => P === 'since' || (P === 'month' ? /Nov|today/i.test(String(d)) : /Oct/.test(String(d)));
const qs = Object.values(JOBS).filter((j) => (j.versions || []).some((v) => v.approved || v.accepted))
.map((j) => { const v0 = j.versions.find((v) => v.approved || v.accepted); return { j, on: v0.approved || v0.accepted, acc: j.versions.some((v) => v.state === 'accepted') }; }).filter((q) => inD(q.on));
const accRow = (name, l) => ({ name, appr: String(l.length), acc: String(l.filter((q) => q.acc).length), share: l.length ? Math.round((l.filter((q) => q.acc).length / l.length) * 100) + '%' : 'unknown: no approved quote' });
out.pgAcc = [{ name: 'By person', rows: Object.keys(PEOPLE).filter((k) => PEOPLE[k].role === 'sales').map((k) => accRow(PEOPLE[k].name, qs.filter((q) => q.j.soldBy === k))) },
{ name: 'By lead source', rows: LEAD_SOURCES.filter((x) => qs.some((q) => q.j.source === x)).map((x) => accRow(x, qs.filter((q) => q.j.source === x))) }];
out.pgAccAll = accRow('All approved quotes', qs);
// The reasons on the Retire sheet (P-24), in its order; a story retire (retired.<job>) wins over the registry line.
const RS = RETIRE_REASONS.slice();
const retd = Object.values(JOBS).map((j) => { const w = s['retired.' + j.id];
if (typeof w === 'string' && w) return { r: RS.find((x) => w.indexOf(x) === 0) || 'Other', on: 'today' };
if (j.step === 'lost-dead' && !(('restored.' + j.id) in s)) return { r: (/“([^”:]+)/.exec(j.retired || '') || [])[1] || 'Other', on: j.retired || '' };
return null; }).filter((x) => x && inD(x.on));
Object.assign(out, { pgRet: RS.map((r) => ({ r, n: String(retd.filter((x) => x.r === r).length) })), pgRetN: String(retd.length) });
const covSeed = FIGURES.coverage, covGroups = [['Roof system', ['Architectural shingle']], ['Roof shape', ['Gable', 'Hip', 'Detached garage', '7.00/12 or steeper']], ['Device', ['Phone', 'Laptop']], ['Sending', ['Text from my phone', 'Email from my mailbox', 'Paper in person']]];
const NEXT = { covered: 'not', not: 'na', na: 'covered' }, WORD = { not: 'Not yet', na: 'Does not apply' };
out.pgCov = covGroups.map((g) => ({ name: g[0], rows: g[1].map((name) => {
const seed = (covSeed.find((c) => c[0] === name) || [])[1] || 'Not yet', seedJob = (/\((P-\d{4})\)/.exec(seed) || [])[1] || '';
const now = (st.pgCovSet || {})[name] || (seedJob ? 'covered' : 'not');
const word = now === 'covered' ? (seedJob ? 'Covered (' + seedJob + ')' : 'Covered · Nov 14, ' + OWNER) : WORD[now];
const nextWord = NEXT[now] === 'covered' ? 'Covered' : WORD[NEXT[now]];
return { name, word, cls: 'pg-cov sv-f is-' + now, aria: name + ': ' + word + '. Press to mark ' + nextWord,
cycle: () => { if (this.shOffline()) return; const m = Object.assign({}, S().pgCovSet, { [name]: NEXT[now] }); story('reports.coverage', m); this.setState({ pgCovSet: m, shStory: story() }); } }; }) }));

// Sales: their own first replies since Oct 20, nothing else in this section.
if (sales) {
const mine = FIGURES.firstContact.filter((r) => r[3] === me.id), md = this.pgMed(mine.map((r) => r[2]));
out.pgMine = { title: 'Your first replies: ' + (md === null ? 'unknown: no events yet' : 'median ' + md + ' min since Oct 20 (' + mine.length + ' leads)'),
rows: mine.map((r) => { const href = /^P-\d{4}$/.test(r[0]) ? this.pgJobHref(r[0], 'lead') : ''; return { lead: r[0], when: r[1], min: r[2] + ' min', href, noHref: !href }; }) };
} else out.pgMine = { title: '', rows: [] };

// Canvass door counts (D48): per person, doors with a result recorded (story door.<id> over the registry). The Owner and the Project manager read
// everyone's, a Sales person only their own. No location or trail is kept.
const fs = story(), Pd = owner ? (st.pgPeriod || 'since') : 'since', inDd = (d) => Pd === 'since' || (Pd === 'month' ? /Nov|today/i.test(String(d)) : /Oct/.test(String(d)));
const dr = BUILDINGS.map((b) => { const d = fs['door.' + b.id]; return d && typeof d === 'object' ? Object.assign({}, b, d) : b; }).filter((b) => b.by && b.status !== 'Not visited' && inDd(b.on));
const allDoors = owner || R === 'pm', ppl = Object.keys(PEOPLE).filter((k) => PEOPLE[k].role !== 'gc' && (allDoors || k === me.id));
Object.assign(out, { pgDoors: ppl.map((k) => { const l = dr.filter((b) => b.by === k); return { name: PEOPLE[k].name, n: String(l.length), int: String(l.filter((b) => b.status === 'Interested').length), ins: String(l.filter((b) => b.status === 'Inspection booked').length) }; }),
pgDoorLine: allDoors ? 'Doors with a result recorded, per person, in team order. Nobody is ranked.' : 'Your own doors with a result recorded. The Owner and the Project manager read everyone’s.',
pgDoorPer: owner ? per[1] : 'Since Oct 20' });

// Exports (Owner): each writes an activity row. P-120 is the kit's; it stores export.<scope>.
const expRows = (st.pgExp || []).map((x) => ({ t: x.t, meta: x.by + ' · today ' + x.at }));
Object.keys(s).filter((k) => /^export\./.test(k) && s[k]).forEach((k) => expRows.push({ t: 'Records and photos · ' + (k === 'export.company' ? 'everything on file' : k.slice(7)), meta: OWNER + ' · today ' + (typeof s[k] === 'string' ? s[k] : NOW.time) }));
Object.assign(out, { pgExpRows: expRows, pgExpAny: expRows.length > 0, pgExpNone: expRows.length === 0,
pgCpaOpen: (e) => this.pgOpenSheet('P-121', e, { per: per[0], basis: '' }),
pgRecordsOpen: (e) => this.kitOpen('P-120', e, {}, { kitExp: 'company' }),
pgActHold: offline || busy, pgActLabel: busy && st.pgWhat === 'act' ? 'Exporting…' : 'Export the activity record',
pgActExport: () => { if (offline || S().kitBusy) return; this.setState({ pgWhat: 'act' }); this.kitRun(() => { this.pgExportRow('Activity record, every job and setting'); this.shToast('Activity record exported. The export is on the audit trail.', null, true); }); } });

// Sheets: Log a paperwork fix, Enter baseline, Record a review result, Export for the CPA (P-121). K4 and K5 by the kit.
const F = st.pgF || {}, E = st.pgE || {};
const setF = (o, k) => this.setState({ pgF: Object.assign({}, S().pgF, o), pgE: Object.assign({}, S().pgE, { [k]: '' }), pgMsg: '', shDirty: true });
const pgIn = {}, pgErr = {}, pgBad = {};
['what', 'job', 'doc', 'min', 'fig', 'date', 'who', 'note', 'per'].forEach((k) => { pgIn[k] = (e) => setF(Object.assign({ [k]: e && e.target ? e.target.value : e }, k === 'job' ? { doc: '' } : {}), k); pgErr[k] = E[k] || ''; pgBad[k] = E[k] ? 'true' : 'false'; });
pgErr.res = E.res || ''; pgErr.basis = E.basis || '';
const docs = DOCS.filter((d) => d.stored && d.job === F.job && /^(Quote|Contract|Change order)$/.test(d.kind));
Object.assign(out, { pgF: F, pgIn, pgErr, pgBad, pgMsg: st.pgMsg || '', pgHold: offline || busy, pgSaveLabel: busy ? 'Saving…' : 'Save',
pgFixOpen: (e) => this.pgOpenSheet('PG-FIX', e, { what: '', job: '', doc: '', min: '' }),
pgFixJobs: ['P-1032', 'P-1036', 'P-1039', 'P-1041'].map((id) => ({ id, label: id + ' · ' + JOBS[id].addr })),
pgFixDocs: docs.map((d) => ({ id: d.id, label: d.label + ' · ' + d.state.replace(/^Stored; /, '') })), pgNoDocs: !F.job, pgDocPrompt: F.job ? 'Choose a document' : 'Choose the job first',
pgFixSave: () => this.pgFixSave(),
pgBaseOpen: (e) => this.pgOpenSheet('PG-BASE', e, {}),
pgBaseFields: this.pgBaseKeys().map((k) => ({ label: k[1], fid: 'pg-f-' + k[0], eid: 'pg-e-' + k[0], value: F[k[0]] || '', err: E[k[0]] || '', bad: E[k[0]] ? 'true' : 'false', input: (e) => setF({ [k[0]]: e && e.target ? e.target.value : e }, k[0]) })),
pgBaseSave: () => this.pgBaseSave(),
pgRevOpen: (e) => this.pgOpenSheet('PG-REV', e, { fig: '', res: '', date: 'Nov 14, 2026', who: '', note: '' }),
pgRevFigs: this.pgRevFigs().map((x) => ({ id: x[0], label: x[1] })),
pgResults: ['Passed', 'Did not pass'].map((r) => ({ label: r, pressed: F.res === r ? 'true' : 'false', pick: () => { if (S().pgF.res !== r) setF({ res: r }, 'res'); } })),
pgRevSave: () => this.pgRevSave(),
pgCpaPeriods: this.pgPeriods().map((p) => ({ id: p[0], label: p[1] })),
pgBases: ['Cash', 'Accrual'].map((b) => ({ label: b, pressed: F.basis === b ? 'true' : 'false', pick: () => { if (S().pgF.basis !== b) setF({ basis: b }, 'basis'); } })),
pgCpaLabel: busy ? 'Exporting…' : 'Export',
pgCpaGo: () => { const f = S().pgF || {}; if (offline || S().kitBusy) return;
if (!f.basis) { this.setState({ pgE: { basis: 'Choose cash or accrual.' }, pgMsg: 'Nothing was exported. Choose cash or accrual.', pgFocus: 'pg-f-basis' }); return; }
const pl = (this.pgPeriods().find((p) => p[0] === f.per) || per)[1];
this.kitRun(() => { this.pgExportRow('For the CPA · ' + pl + ' · ' + f.basis.toLowerCase() + ' basis'); this.kitDone('CPA export ready: ' + pl + ', ' + f.basis.toLowerCase() + ' basis. The export is on the audit trail.', null, true); }); },
pgStaleReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgE: {}, pgMsg: '', shDirty: false }) });
// pgGate: Reports are the Owner's; a role that files leads (Sales) still reads #dates and its own first replies. Everyone else gets the panel.
const denied = may(who, 'reports') === 'none' && may(who, 'leads') !== 'do';
Object.assign(out, { shPageOk: !denied, shPageDenied: denied });
return out;
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
