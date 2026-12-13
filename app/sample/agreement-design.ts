// The sample build's Project agreement board (logic rewrite, 2026-12-13). The design's own logic for the pinned Project-Agreement.dc.html, relocated here from
// app/ui/legacy/Project-Agreement.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no
// legacy file for this board any more). It is hand-owned from here: the live page (app/pages/project/agreement/) shares nothing with it and never imported it, and the
// sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  NOW, HOLIDAYS, JOBS, story, role, person, STORY_TIMES, VALID_UNTIL_1041,
  PEOPLE, salesLanguage, own, may, moneyNow, ledgerRows, usd, DOCS,
  DOC_FOOTER, panel, COMPANY, WARRANTY, contractNow, PRICE_HOLD, gone,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Project-Agreement.dc.html', title: 'Project agreement', nav: 'pipeline', frame: 'project', tab: 'agreement', defaultJob: 'P-1039', area: null };
// PAGE end

export function sampleAgreement(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's name is the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Project agreement. Pass A (B11a): P-1039 executed with its windows running: finding line, payments line, clock panel and hold facts,
// Order hold card with the Owner override (P-56, opened by the clock tweak), the customer's cancellation (P-57), signers, consent,
// oral notice, Agreement record, Company identity (P-60) and the delivery log (K8). Pass B (B11b): the signing flow on P-1041
// (P-50 to P-55, the void reason through K6), the released records of P-1036 and P-1032, and the Sales, Project manager and
// General contractor views. Story keys written here: 1039.holdReleased, 1039.cancelled, 1041.agreementPrepared (Document reads it),
// 1041.agreementSigning, 1041.erecordsConsent, 1041.executed, 1041.voided.
pageState() { return { pgF: {}, pgE: {}, pgMsg: '', pgFocus: '', pgFacts: {}, pgRefuse: '' }; }
// Times on this page are Central wall times in 2026, held as Date values.
pgT(mo, d, h, mi) { return new Date(2026, mo, d, h, mi || 0).getTime(); }
pgClk() { const ex = this.pgT(10, 13, 14, 10); return { ex, sd: this.pgT(10, 16, 14, 10), ftc: this.pgT(10, 17, 23, 59), ovr: this.pgT(10, 18, 0, 0) }; }
pgAfter() { return (this.props || {}).clock === 'after windows'; }
pgNow() { return this.pgAfter() ? this.pgT(10, 18, 0, 5) : this.pgT(10, 14, 10, 12); }
pgNowText() { return this.pgAfter() ? 'Wed Nov 18, 12:05 am' : NOW.short + ', ' + NOW.time; }
// "Sat Nov 14, 9:30 am", "Nov 14 9:30 am" or "Nov 14, 2026, 9:30 am"; null when it is not a date and time.
pgParse(text) {
const M = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const r = String(text || '').trim().toLowerCase().match(/^(?:[a-z]{3,9}\.?,?\s+)?([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?,?\s+(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?$/);
if (!r) return null;
const m = M.indexOf(r[1]), d = +r[2], y = r[3] ? +r[3] : 2026, h = +r[4], mi = r[5] ? +r[5] : 0;
if (m < 0 || h < 1 || h > 12 || mi > 59) return null;
const dt = new Date(y, m, d, (h % 12) + (r[6] === 'p' ? 12 : 0), mi);
return dt.getMonth() === m && dt.getDate() === d ? dt.getTime() : null;
}
pgFmt(t, year) {
const d = new Date(t), h = d.getHours(), mi = d.getMinutes();
return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '') + (year ? ', ' + d.getFullYear() : '')
+ (year === 'date' ? '' : ', ' + ((h % 12) || 12) + ':' + String(mi).padStart(2, '0') + ' ' + (h < 12 ? 'am' : 'pm'));
}
pgDayOnly(t) { const d = new Date(t); return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).replace(',', '') + ', ' + d.getFullYear(); }
// The n-th business day after the day of t: Saturdays count; Sundays and the holiday table (CLK-5) are skipped (the FTC calendar, CLK-4).
// Null when the holiday table does not cover a day it needs.
pgBiz(t, n) {
const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], d = new Date(t), hol = [], sun = [];
d.setHours(12, 0, 0, 0);
let k = 0;
while (k < n) {
d.setDate(d.getDate() + 1);
const list = HOLIDAYS[d.getFullYear()];
if (!list) return null;
if (d.getDay() === 0) { sun.push('Sunday ' + M[d.getMonth()] + ' ' + d.getDate()); continue; }
const hi = list.indexOf(M[d.getMonth()] + ' ' + d.getDate());
if (hi >= 0) { hol.push(HOLIDAYS.names[hi]); continue; }
k++;
}
return { t: d.getTime(), hol, sun };
}
// Refund day (D35, CLK-8): the tenth business day after the day the cancellation notice arrived. Saturdays count; only Sundays and the
// holiday table are skipped. Provisional until counsel confirms.
pgRefund(t) {
const b = this.pgBiz(t, 10);
if (!b) return { day: null, note: 'Unknown: the holiday table does not cover this date.' };
return { day: this.pgDayOnly(b.t), note: '10 business days, Saturdays count, Sundays' + (b.hol.length ? ' and ' + b.hol.join(' and ') : '') + ' skipped' };
}
// Row 11.7: the storm and insurance answers of a job (yes, no or unknown). Nothing is answered on the drawn jobs, so storm reads unknown and
// insurance follows the funding, as Document prints them; P-1041 takes the Owner's answers once prepared. Unknown counts as yes for the storm notice.
pgStorm(job) {
const p = job === 'P-1041' ? this.pg41().prep : null, fu = (JOBS[job] || {}).funding;
const storm = (p && p.storm) || 'unknown', ins = (p && p.ins) || (fu === 'insurance' ? 'yes' : fu === 'cash' ? 'no' : 'unknown');
return { storm, ins, need: storm !== 'no' || ins !== 'no' };
}
// Row 11.8 on a storm or insurance job: ten calendar days after the cancellation took effect (sent day by mail, arrival day otherwise).
pgStormRefund(c) {
const mail = c.how === 'Mail', d = new Date(mail ? c.sentT : c.arrivedT), b = this.pgBiz(c.arrivedT, 10);
d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + 10);
const day = this.pgDayOnly(d.getTime()), first = b ? this.pgDayOnly(Math.min(b.t, d.getTime())) : null;
return ['Storm damage target: ' + day + ' · ten calendar days after the cancellation took effect, the day it was ' + (mail ? 'mailed' : 'received') + ' · Provisional: counsel to confirm',
first ? 'Act on ' + first + ', the earlier of the two dates.' : 'Act on: unknown, the business-day date is unknown.'];
}
pgFactsNow() { const st = this.state || {}; return Object.assign({}, st.shStory || {}, st.pgFacts || {}); }
pgFact(k, v) { story(k, v); this.setState({ shStory: Object.assign({}, (this.state || {}).shStory, story(), { [k]: v }), pgFacts: Object.assign({}, (this.state || {}).pgFacts, { [k]: v }) }); }
// The state of P-1039: held (windows running), releasable (after both windows), released (Owner override), cancelled.
pgHold() {
const f = this.pgFactsNow();
if (f['1039.cancelled']) return 'cancelled';
if (f['1039.holdReleased']) return 'released';
return this.pgAfter() ? 'releasable' : 'held';
}
pgOpenSheet(pop, e, f) {
const t = e && e.currentTarget ? e.currentTarget : null;
this._pgF0 = Object.assign({}, f);
this.shOpen(pop, t, { pgF: Object.assign({}, f), pgE: {}, pgMsg: '', kitBusy: false, kitStale: false, kitStaleOk: false });
}
pgBad(errs) {
const keys = Object.keys(errs).filter((k) => errs[k]);
if (!keys.length) return false;
this.setState({ pgE: errs, pgMsg: keys.length === 1 ? errs[keys[0]] : 'Fix the ' + keys.length + ' marked fields. Nothing was recorded.', pgFocus: 'pg-f-' + keys[0] });
return true;
}
pgOverrideOpen(e) {
const st = this.state || {};
if (role(st.shWho) !== 'owner' || this.pgHold() !== 'releasable') return;
this.pgOpenSheet('PG-56', e, { why: '' });
}
// The customer's cancellation on the open job: P-1039 (executed Fri Nov 13, 2:10 pm) or P-1041 once executed in the walk. Null on any other job.
// The walk's P-1041 stamps run past NOW, so its latest time is the execution plus a minute, or now when that is later.
pgCanState(job) {
const f = this.pgFactsNow();
if (job === 'P-1039') return { ex: { t: this.pgClk().ex, at: 'Fri Nov 13, 2:10 pm' }, sd: this.pgClk().sd, ftc: this.pgClk().ftc, now: this.pgNow(), cancelled: this.pgHold() === 'cancelled', rec: f['1039.cancelled'] };
const x = job === 'P-1041' ? this.pg41() : null;
if (!x || !x.ex) return null;
const b = this.pgBiz(x.ex.t, 3), fe = b ? new Date(b.t) : null; if (fe) fe.setHours(23, 59, 0, 0);
return { ex: x.ex, sd: x.ex.t + 72 * 3600000, ftc: fe ? fe.getTime() : null, now: Math.max(this.pgNow(), x.ex.t + 60000), cancelled: !!f['1041.cancelled'], rec: f['1041.cancelled'] };
}
pgCancelOpen(e) {
const st = this.state || {}, cs = this.pgCanState(st.kitJob || PAGE.defaultJob);
if (role(st.shWho) !== 'owner' || !cs || cs.cancelled) return;
const now = this.pgFmt(cs.now);
this.pgOpenSheet('PG-57', e, { sent: now, arrived: now, how: '', note: '', file: null });
}
pgOverrideSave() {
const st = this.state || {}, F = st.pgF || {}, why = String(F.why || '').trim();
if (this.shOffline() || this.pgHold() !== 'releasable') return;
if (this.pgBad({ why: why ? '' : 'Enter why you release the hold now.' })) return;
this.kitSave(() => this.kitRun(() => {
this.pgFact('1039.holdReleased', { at: 'Wed Nov 18, 12:05 am', by: 'Carson', why });
this.setState({ pgRefuse: '' });
this.kitDone('Hold released by an Owner override; work commenced recorded.', null, true);
}));
}
pgCancelSave() {
const st = this.state || {}, F = st.pgF || {}, E = {}, job = st.kitJob || PAGE.defaultJob, cs = this.pgCanState(job), now = cs ? cs.now : 0;
if (this.shOffline() || !cs || cs.cancelled) return;
const sent = this.pgParse(F.sent), got = this.pgParse(F.arrived), ask = 'Enter the date and time, like Sat Nov 14, 9:30 am.';
E.sent = sent === null ? ask : sent < cs.ex.t ? 'That is before the agreement was executed, ' + cs.ex.at + '.' : sent > now ? 'That is later than now.' : '';
E.arrived = got === null ? ask : got > now ? 'That is later than now.' : sent !== null && got < sent ? 'It cannot arrive before it was sent.' : '';
E.how = F.how ? '' : 'Choose how it came.';
E.file = (st.pgE || {}).file && !F.file ? st.pgE.file : '';
if (this.pgBad(E)) return;
this.kitSave(() => this.kitRun(() => {
const rf = this.pgRefund(got);
this.pgFact(job.slice(2) + '.cancelled', { sent: this.pgFmt(sent), arrived: this.pgFmt(got), sentT: sent, arrivedT: got, how: F.how, note: String(F.note || '').trim(), file: F.file ? F.file.name : '', refund: rf.day, refundNote: rf.note, at: job === 'P-1041' ? this.pgFmt(now) : this.pgNowText(), by: person((this.state || {}).shWho).name });
this.setState({ pgRefuse: '' });
this.kitDone('Cancellation recorded. Orders are blocked for good.', null, true);
}));
}
pgFile(e) {
const f0 = e && e.target && e.target.files ? e.target.files[0] : null, S = this.state || {};
if (!f0) return;
const ok = /^(application\/pdf|image\/jpeg|image\/png)$/.test(f0.type) || /\.(pdf|jpe?g|png)$/i.test(f0.name), mb = f0.size / 1048576;
const err = !ok ? 'This file is not a PDF or photo.' : mb > 50 ? 'Larger than 50 MB.' : '';
const meta = { name: f0.name, size: mb >= 1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(f0.size / 1024)) + ' KB' };
this.setState({ pgF: Object.assign({}, S.pgF, { file: err ? null : meta, fileErr: err }), pgE: Object.assign({}, S.pgE, { file: err }), pgMsg: '', shDirty: true });
}
pgOpen(id) {
const st = this.state || {};
if (id === 'prepare') { this.pg41Prep(null); return; }
if (id !== 'override' || role(st.shWho) !== 'owner' || (st.kitJob || PAGE.defaultJob) !== 'P-1039') return;
const h = this.pgHold();
if (h === 'releasable') { this.pgOverrideOpen({ currentTarget: this.shEl('pg-ovr-b') }); return; }
const why = h === 'held' ? 'The Owner override opens after both windows end, Wed Nov 18, 12:00 am. It never shortens a window.' : h === 'released' ? 'The hold is already released.' : 'The customer cancelled. Orders are blocked for good.';
this.setState({ pgRefuse: why, pgFocus: 'pg-refuse' });
}
pgReset() { this.setState({ pgRefuse: '' }); }
pgUpdate(p, pp) {
const st = this.state || {};
if (st.pgFocus && st.pgFocus !== p.pgFocus) { setTimeout(() => { const el = this.shEl((this.state || {}).pgFocus); if (el) el.focus(); this.setState({ pgFocus: '' }); }, 0); }
if (st.kitJob !== p.kitJob && st.pgRefuse) this.setState({ pgRefuse: '' });
}
// Fingerprints the way Document prints them (12 characters, shown as 4…4), so this record and the stored paper agree.
pgFpOf(id) {
let a = 2166136261, b = 5381, o = '';
for (let i = 0; i < id.length; i++) { a = Math.imul(a ^ id.charCodeAt(i), 16777619) >>> 0; b = (Math.imul(b, 33) + id.charCodeAt(i)) >>> 0; }
for (let i = 0; i < 12; i++) { a = Math.imul(a ^ (a >>> 13) ^ b, 2246822519) >>> 0; o += (a >>> 28).toString(16); }
const x = id === 'contract-1039' ? '9f3c8a1be21a' : o;
return x.slice(0, 4) + '…' + x.slice(-4);
}
// D62: the record line of a sent or handed-over document, from the kit (17.8).
pgSentLine(doc) { return this.kitDocRec(doc); }
// P-1041, the signing flow. The walk stamps the STORY_TIMES times (Central, Sat Nov 14), after the acceptance at 10:48 am.
pg41T() { const t = (k) => { const m = /(\d+):(\d+) ([ap]m)$/.exec(String(STORY_TIMES['1041.' + k] || '')); return m ? this.pgT(10, 14, (Number(m[1]) % 12) + (m[3] === 'pm' ? 12 : 0), Number(m[2])) : NaN; };
return { prepared: t('agreementPrepared'), signed: t('agreementSigned'), oral: t('oralNotice'), executed: t('executed') }; }
pg41() {
const st = this.state || {}, f = this.pgFactsNow(), T = this.pg41T(), from = /(^|&)from=accepted(&|$)/.test((st.kitHash || {}).raw || '');
const ap = f['1041.approved'] && typeof f['1041.approved'] === 'object' && f['1041.approved'].v ? f['1041.approved'] : null;
const acc = f['1041.accepted'] && typeof f['1041.accepted'] === 'object' ? f['1041.accepted'] : null;
const vu = typeof f['1041.validUntil'] === 'string' ? f['1041.validUntil'] : '';
// The version: the approval on the Quote tab, or the accepted version the Quote's "Prepare the agreement" link arrives with (&from=accepted).
const prep = f['1041.agreementPrepared'] && typeof f['1041.agreementPrepared'] === 'object' ? f['1041.agreementPrepared'] : null, vd0 = f['1041.voided'] && typeof f['1041.voided'] === 'object';
const ver = ap || acc || from || prep || vd0 ? { v: (acc || ap || prep || {}).v || 2, price: ap ? ap.price : null, until: ap ? ap.until || vu : vu || VALID_UNTIL_1041,
appr: ap && ap.by ? 'approved by ' + ap.by : prep && prep.appr ? prep.appr : (f['1041.quoteApproved'] || STORY_TIMES['1041.quoteApproved']).replace(/^A/, 'a'), acc: acc ? acc.at || STORY_TIMES['1041.accepted'] : from || prep ? STORY_TIMES['1041.accepted'] : '' } : null;
const sg = Object.assign({ ret: {}, ack: {}, copy: {}, oral: null }, prep && f['1041.agreementSigning'] && typeof f['1041.agreementSigning'] === 'object' ? f['1041.agreementSigning'] : {});
const ex = prep && f['1041.executed'] && typeof f['1041.executed'] === 'object' ? f['1041.executed'] : null;
const vd = f['1041.voided'] && typeof f['1041.voided'] === 'object' ? f['1041.voided'] : null;
const state = !ver ? 'noversion' : ex ? 'executed' : prep ? 'approved' : vd ? 'voided' : 'none';
const signers = prep ? prep.signers : [{ name: JOBS['P-1041'].customer, rel: 'Owner' }];
const untilT = ver && ver.until ? Date.parse(String(ver.until).replace(/^[A-Za-z]{3},?\s+/, '')) : NaN;
const why = [];
if (signers.some((s, i) => !sg.ret[i])) why.push('Every signer needs a recorded signed return.');
if (signers.some((s, i) => !sg.ack[i])) why.push('Every signer needs a recorded acknowledgment of the notice.');
if (!sg.oral) why.push('Record the oral notice first.');
if (ver && !ver.until) why.push('The quote version has no valid-until date. It is set when a version is approved.');
else if (ver && untilT && untilT < this.pgT(10, 14, 0, 0)) why.push('The price is past its valid-until day.');
const cons = Array.isArray(f['1041.erecordsConsent']) ? f['1041.erecordsConsent'] : [];
let ck = null;
if (ex) {
const sd = ex.t + 72 * 3600000, b = this.pgBiz(ex.t, 3), fe = b ? new Date(b.t) : null;
if (fe) fe.setHours(23, 59, 0, 0);
const ov = fe ? fe.getTime() + 60000 : null, ftcWords = fe ? 'midnight ending ' + fe.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) : 'Unknown: the holiday table does not cover this date.';
ck = { sd: this.pgFmt(sd), ftc: fe ? this.pgFmt(fe.getTime()) : null, ftcWords, ovr: ov ? this.pgFmt(ov) : null, sun: b ? b.sun : [], hol: b ? b.hol : [],
days: b ? [1, 2, 3].map((k) => { const d = this.pgBiz(ex.t, k); return 'Day ' + k + ' ' + this.pgDayOnly(d.t).replace(/, \d{4}$/, ''); }) : [] };
}
return { ver, prep, sg, ex, vd, state, signers, why, cons, ck, from, T };
}
pg41Put(k, v) { this.pgFact('1041.' + k, v); }
// The customer's cancellation card on executed P-1041, in the three states of P-1039's card.
pg41CanVals(owner, ex41) {
const cs = ex41 ? this.pgCanState('P-1041') : null, r = cs && cs.rec && typeof cs.rec === 'object' ? cs.rec : null, nowRf = this.pgRefund(this.pgNow());
if (!cs) return { owner: false, sales: false, done: false, rows: [], timely: [], refund: '', at: '', storm: [] };
return { owner: owner && !r, sales: !owner && !r, done: !!r, ifT: 'If the customer cancels today, the refund is due by ' + (nowRf.day || 'unknown') + ' (' + nowRf.note + '). Provisional: counsel to confirm.',
rows: r ? [['Customer sent it', r.sent], ['It arrived', r.arrived], ['How', r.how], ['Signed notice', r.file || 'not attached'], ['Note', r.note || 'none']].map((q) => ({ k: q[0], v: q[1] })) : [],
timely: r ? [['SD right to cancel', r.sentT <= cs.sd ? 'inside the SD window' : 'after the SD window ended'], ['FTC cooling-off', cs.ftc === null ? 'unknown: the holiday table does not cover this date' : r.sentT <= cs.ftc ? 'inside the FTC window' : 'after the FTC window ended']].map((q) => ({ k: q[0], v: q[1] })) : [],
refund: r ? (r.refund ? 'Refund due by ' + r.refund + ' · ' + r.refundNote + ' · Provisional: counsel to confirm' : r.refundNote) : '', at: r ? 'Recorded ' + r.at + ' by ' + (r.by || PEOPLE.carson.name) : '',
storm: r && this.pgStorm('P-1041').need ? this.pgStormRefund(r).map((t) => ({ t })) : [] };
}
// Open a P-1041 sheet (Owner); i is the signer.
pg41Open(pop, e, F) { if (role((this.state || {}).shWho) !== 'owner') return; this.pgOpenSheet(pop, e, F); }
pg41Prep(e) {
const st = this.state || {}, x = this.pg41(), owner = role(st.shWho) === 'owner';
if ((st.kitJob || PAGE.defaultJob) !== 'P-1041') return;
const stop = !owner ? 'The Owner prepares the agreement, records signatures and executes it.' : !x.ver ? 'Approve a version on the Quote tab first.'
: x.state === 'approved' || x.state === 'executed' ? 'The agreement is already prepared.' : '';
if (stop) { if (!e) this.setState({ pgRefuse: stop, pgFocus: 'pg-refuse' }); return; }
this.pgOpenSheet('PG-50', e || { currentTarget: this.shEl('pg-prep-b') }, { rel0: 'Owner', name1: '', rel1: '', paper: 'Paper', ownHow: 'County record', ownDay: NOW.short.replace(/^[A-Za-z]{3}\s+/, ''),
storm: 'Unknown', ins: { insurance: 'Yes', cash: 'No' }[JOBS['P-1041'].funding] || 'Unknown' });
}
pg41When(text, x) {
const t = this.pgParse(text);
return t === null ? [null, 'Enter the date and time, like Sat Nov 14, 10:55 am.'] : x.prep && t < x.prep.t ? [null, 'That is before the agreement was prepared, ' + x.prep.at + '.'] : [t, ''];
}
pg41Save(pop) {
const st = this.state || {}, F = st.pgF || {}, x = this.pg41(), me = person(st.shWho), E = {}, tx = (k) => String(F[k] || '').trim();
if (this.shOffline() || role(st.shWho) !== 'owner') return;
const sg = JSON.parse(JSON.stringify(x.sg)), i = F.i || 0, nm = (x.signers[i] || {}).name || '';
if (pop === 'PG-50') {
if (x.state !== 'none' && x.state !== 'voided') return;
if (tx('name1') && !F.rel1) E.rel1 = 'Choose how the second signer is related.';
if (!F.paper) E.paper = 'Choose the paper of record.';
if (!F.ownHow) E.ownHow = 'Choose how ownership was checked.';
E.ownDay = /^[A-Za-z]{3}\s+\d{1,2}(,\s*\d{4})?$/.test(tx('ownDay')) ? '' : 'Enter the day, like Nov 14.';
if (this.pgBad(E)) return;
const signers = [{ name: JOBS['P-1041'].customer, rel: F.rel0 || 'Owner' }].concat(tx('name1') ? [{ name: tx('name1'), rel: F.rel1 }] : []);
this.kitSave(() => this.kitRun(() => {
this.pg41Put('agreementPrepared', { v: x.ver.v, signers, paper: F.paper, own: F.ownHow + ' on ' + tx('ownDay'), by: me.name, at: this.pgFmt(x.T.prepared), t: x.T.prepared, appr: x.ver.appr,
storm: String(F.storm || 'Unknown').toLowerCase(), ins: String(F.ins || 'Unknown').toLowerCase(), lang: salesLanguage('P-1041') });
this.pg41Put('agreementSigning', { ret: {}, ack: {}, copy: {}, oral: null });
this.pg41Put('voided', false); this.pg41Put('executed', false);
this.kitDone('Agreement prepared and approved. The contract and the notice of cancellation are stored.', null, true);
}));
return;
}
if (x.state !== 'approved' && !(pop === 'PG-53' && x.state === 'executed')) return; // e-records consent may still be recorded after execution
if (pop === 'PG-51' || pop === 'PG-52') {
const w = this.pg41When(F.when, x), paper = F.came === 'Paper signed in person';
if (pop === 'PG-51' && !F.came) E.came = 'Choose how it came back.';
E.file = F.fileErr || (pop === 'PG-51' && !paper && !F.file ? 'Choose the signed file.' : '');
E.when = w[1];
if (this.pgBad(E)) return;
this.kitSave(() => this.kitRun(() => {
const at = this.pgFmt(w[0]), file = F.file ? F.file.name : '';
if (pop === 'PG-51') { sg.ret[i] = { how: F.came, at, t: w[0], file }; if (F.ack) sg.ack[i] = { at, t: w[0], with: true }; delete sg.copy[i]; }
else sg.ack[i] = { at, t: w[0], file };
this.pg41Put('agreementSigning', sg);
this.kitDone(pop === 'PG-51' ? 'Signed return recorded for ' + nm + '.' : 'Notice acknowledgment recorded for ' + nm + '.', null, true);
}));
return;
}
if (pop === 'PG-53' || pop === 'PG-54') {
const w = this.pg41When(F.when, x);
if (pop === 'PG-53') { if (!F.who) E.who = 'Choose the contact.'; if (!F.ch) E.ch = 'Choose the channel.'; if (!F.how) E.how = 'Choose how it was given.'; }
else if (!F.by) E.by = 'Choose who gave the notice.';
E.when = w[1];
if (this.pgBad(E)) return;
this.kitSave(() => this.kitRun(() => {
if (pop === 'PG-53') { this.pg41Put('erecordsConsent', x.cons.concat([{ who: F.who, ch: F.ch, how: F.how, at: this.pgFmt(w[0]) }])); this.kitDone('E-records consent recorded for ' + F.who + ' by ' + F.ch.toLowerCase() + '.', null, true); return; }
sg.oral = { by: F.by, at: this.pgFmt(w[0]), t: w[0] }; this.pg41Put('agreementSigning', sg);
this.kitDone('Oral notice recorded: given by ' + F.by + ', ' + this.pgFmt(w[0]) + '.', null, true);
}));
return;
}
if (pop === 'PG-55') {
if (x.why.length) return;
const routes = x.signers.map((s, k) => (F.route || {})[k] || '');
routes.forEach((r, k) => { if (!r) E['route' + k] = 'Choose how ' + x.signers[k].name + '’s executed copy goes.'; });
if (routes.some((r) => r && r !== 'In person, paper')) E.last = /^[A-Za-z]{3}\s+\d{1,2},\s*\d{4}$/.test(tx('last')) ? '' : 'Enter the link’s last day, like Nov 30, 2026.';
if (this.pgBad(E)) return;
this.kitSave(() => this.kitRun(() => {
const t = Math.max(x.T.executed, ...x.signers.map((s, k) => Math.max((sg.ret[k] || {}).t || 0, (sg.ack[k] || {}).t || 0) + 60000), ((sg.oral || {}).t || 0) + 60000), at = this.pgFmt(t);
const ch = { 'In person, paper': 'Paper, in person', 'Text from my phone': 'Text from my phone', 'Email from my mailbox': 'Email from my mailbox' };
const rows = x.signers.map((s, k) => ({ id: 'x41-' + k + '-' + t, label: 'Executed copy of the contract, P-1041 to ' + s.name, channel: ch[routes[k]], status: 'Queued', note: 'Queued ' + at + (routes[k] === 'In person, paper' ? '' : ' · the link works until the end of ' + tx('last')), job: 'P-1041', doc: 'contract-1041', link: routes[k] !== 'In person, paper', to: this.kitContacts('P-1041')[0] }));
this.pg41Put('executed', { v: x.ver.v, at, t, by: me.name, routes: x.signers.map((s, k) => s.name + ': ' + routes[k]), last: tx('last') });
rows.forEach((r) => story('kitDel.' + r.id, r));
this.setState({ kitDel: rows.concat((this.state || {}).kitDel || []), shStory: story() });
this.kitDone('Agreement executed ' + at + '. The cancellation windows and the order hold have started; executed copies are queued.', null, true);
}));
}
}
pg41Void(e) {
const st = this.state || {}, x = this.pg41();
if (role(st.shWho) !== 'owner' || x.state !== 'approved') return;
this.kitReasonOpen({ title: 'Void the agreement · P-1041', label: 'Why it is void', confirm: 'Void', offAct: 'Voiding the agreement', hint: 'The voided agreement is kept with your reason. A new one can be prepared afterwards.' }, e, (r, t) => {
this.pg41Put('voided', { why: t || r, by: person(st.shWho).name, at: this.pgFmt(x.T.prepared + 5 * 60000), prepAt: x.prep.at });
this.pg41Put('agreementPrepared', false); this.pg41Put('agreementSigning', false);
this.shToast('Agreement voided. Orders stay held.', null, true);
});
}
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, R = role(who), owner = R === 'owner', gc = R === 'gc';
const sales = !owner && !gc; // the Sales branch: Gabe, Eli and the Project manager, Allen, who owns every job (D17)
const job = st.kitJob || PAGE.defaultJob, J = JOBS['P-1039'], A = J.agreement, mine = own(job, who), offline = this.shOffline(), pn = this.shPanel();
const am = may(who, 'amounts'), seeAmt = am === 'do' || am === 'read' || (am === 'own' && mine); // customer amounts and the payment schedule (CY1, CY2)
const after = this.pgAfter(), hold = this.pgHold(), f = this.pgFactsNow(), rel = f['1039.holdReleased'], can = f['1039.cancelled'];
const relRec = rel && typeof rel === 'object' ? rel : { at: 'Wed Nov 18, 12:05 am', by: 'Carson', why: '' };
const canRec = can && typeof can === 'object' ? can : null;
const F = st.pgF || {}, E = st.pgE || {}, busy = !!st.kitBusy, c = this.pgClk();
const lane = (k) => (e) => this.kitClockOpen(k, e);
const full = job === 'P-1039', is41 = job === 'P-1041', JX = JOBS[job] || {}, AX = JX.agreement || {}, relJ = (job === 'P-1036' || job === 'P-1032') && !!AX.holdReleased;
const x41 = is41 ? this.pg41() : null, s41 = x41 ? x41.state : '', ex41 = s41 === 'executed', on41 = s41 === 'approved' || ex41, can41 = ex41 && !!f['1041.cancelled'];
const relAt = relJ ? AX.holdReleased.replace(/^by Owner override /, '') : '';
const nOk = x41 ? x41.signers.filter((s, i) => x41.sg.ret[i]).length : 0;
const other = is41 ? { noversion: ['plain', 'No approved quote version yet: an agreement is prepared from an approved or accepted version.'], none: ['plain', 'No agreement yet. Orders are held: no executed agreement.'],
approved: ['warn', 'Approved: ' + nOk + ' of ' + (x41.signers.length) + (x41.signers.length === 1 ? ' signer' : ' signers') + ' has a recorded signed return. Orders are held.'],
executed: f['1041.cancelled'] ? ['plain', 'Cancelled by the customer. Orders are blocked for good.'] : ['warn', 'Executed ' + (x41.ex ? x41.ex.at : '') + '. Orders are held until both windows end, plus mail grace.'], voided: ['plain', 'The agreement was voided. Orders are held.'] }[s41]
: relJ ? ['ok', 'Hold released ' + relAt + ' by an Owner override.'] : null;
const finding = full ? ({ held: ['warn', 'Executed Fri Nov 13, 2:10 pm. Orders are held until both windows end, plus mail grace.'],
releasable: ['warn', 'Executed Fri Nov 13, 2:10 pm. Both windows have ended. Orders are held: mail grace is not set, so the release time is unknown.'],
released: ['ok', 'Hold released ' + relRec.at + ' by an Owner override.'], cancelled: ['plain', 'Cancelled by the customer. Orders are blocked for good.'] })[hold] : other || ['plain', ''];
// Order hold card
const reasons = { held: ['Cancellation windows open: SD until Mon 2:10 pm; FTC until Tue 11:59 pm.', 'Mail grace is not set, so the release time is unknown.'],
releasable: ['Both cancellation windows have ended.', 'Mail grace is not set, so the release time is unknown.', 'Only an Owner override releases the hold now.'],
released: [], cancelled: ['Cancelled by the customer. Orders are blocked for good.'] }[hold].map((t) => ({ t }));
const chipWord = { held: 'Held', releasable: 'Held, both windows ended', released: 'Released', cancelled: 'Blocked for good' }[hold];
// Cancellation if recorded now
const nowRf = this.pgRefund(this.pgNow());
const timely = canRec ? [['SD right to cancel', canRec.sentT <= c.sd ? 'inside the SD window' : 'after the SD window ended'], ['FTC cooling-off', canRec.sentT <= c.ftc ? 'inside the FTC window' : 'after the FTC window ended']] : [];
// Delivery log: the kit's rows for this job only.
const kv = this.kitVals ? this.kitVals() : {}, jobOf = {};
(st.kitDel || []).forEach((r) => { jobOf[r.id] = r.job; });
const dels = (kv.kitDelRows || []).filter((r) => jobOf[r.id] === job).map((r) => Object.assign({}, r, { until: r.id === 'r1' ? 'Link works until the end of Nov 30' : '' }));
const co = f['company.identity'] || st.kitCompany || null;
const lanesTxt = {
sd: 'SD right to cancel: ' + (after ? 'ended' : 'ends') + ' Mon Nov 16, 2:10 pm, 72 elapsed hours. Open how it is counted',
ftc: 'FTC cooling-off: Day 1 Saturday, Sunday skipped, Day 2 Monday, Day 3 Tuesday; ' + (after ? 'ended' : 'ends') + ' at midnight ending Tuesday, Nov 17. Open how it is counted',
hold: 'Order and dispatch hold: ' + ({ held: 'at least to Tue Nov 17, 11:59 pm; release unknown, mail grace is not set', releasable: 'held, mail grace is not set; the Owner override may release it', released: 'released by an Owner override', cancelled: 'blocked for good, cancelled by the customer' })[hold] + '. Open how it is counted',
override: 'Owner override: ' + (hold === 'released' ? 'used ' + relRec.at : hold === 'cancelled' ? 'not offered, the agreement was cancelled' : (after ? 'open since' : 'opens') + ' Wed Nov 18, 12:00 am') + '. Open how it is counted' };
const frac = after ? (120 + 5 / 60) / 144 : (34 + 12 / 60) / 144;
const offAct = st.shPop === 'PG-56' ? 'Releasing the hold' : st.shPop === 'PG-57' ? 'Recording a cancellation' : '';
const inF = (k) => (e) => { const v = e && e.target ? e.target.value : e; this.setState({ pgF: Object.assign({}, S().pgF, { [k]: v }), pgE: Object.assign({}, S().pgE, { [k]: '' }), pgMsg: '', shDirty: true }); };
const trk = full ? (kv.kitFrTrack || []).map((x) => {
const o = Object.assign({}, x);
// kitFrLive gives the agreement and materials facts (17.5); the kit has no Blocked word for a cancelled job.
if (x.sid === 'materials' && hold === 'cancelled') o.word = 'Blocked';
o.aria = x.name + ': ' + o.word + (o.fact ? ', ' + o.fact : '') + '. Open its tab';
return o; }) : kv.kitFrTrack;
const mn = moneyNow(job) || {}, got = typeof mn.collected === 'number' ? mn.collected : null, back = ledgerRows(job).some((r) => r.kind === 'Refund'); // back: money was collected and paid back
const out = {
kitFrTrack: trk,
pgOn: full, pgOther: !full && !!other, pgTop: full || !!other, pgAll: !gc, pgGridCls: gc ? ' is-gc' : '',
pgFind: finding[1], pgFindCls: 'pg-find is-' + finding[0], pgPayOn: owner && full,
pgPay: got !== 0 ? 'Payments: ' + usd(got) + ' collected' + (hold === 'cancelled' ? '. The agreement was cancelled.' : ', ' + usd(mn.outstanding) + ' outstanding') : hold === 'cancelled' ? (got === 0 && back ? 'Payments: everything collected was refunded. The agreement was cancelled.' : 'Payments: nothing collected. The agreement was cancelled.') : 'Payments: nothing collected yet, ' + usd(mn.outstanding) + ' outstanding',
pgRefuse: st.pgRefuse || '', pgRefuseOn: !!st.pgRefuse, pgRefuseX: () => this.setState({ pgRefuse: '' }),
// Clock panel
pgNowFrac: String(frac), pgNowTag: after ? 'Now · Wed 12:05 am' : 'Now · Sat 10:12 am',
pgDays: ['Fri 13', 'Sat 14', 'Sun 15', 'Mon 16', 'Tue 17', 'Wed 18'].map((d, i) => ({ label: d, cls: i === (after ? 5 : 1) ? 'is-today' : '' })),
pgWinCls: 'pg-bar ' + (after ? 'pg-done' : 'pg-leg'), pgSdText: (after ? 'ended' : 'ends') + ' Mon 2:10 pm', pgFtcEnd: after ? 'ended Tue 11:59 pm' : 'midnight ending Tuesday, Nov 17',
pgHeldLane: hold === 'held', pgRelLane: hold === 'releasable', pgDoneLane: hold === 'released', pgCanLane: hold === 'cancelled',
pgRelText: 'released by an Owner override, ' + relRec.at,
pgDiaCls: 'pg-dia' + (hold !== 'held' ? ' is-open' : ''),
pgOvrText: hold === 'released' ? 'used ' + relRec.at.replace(/^Wed Nov 18, /, 'Wed ') : hold === 'cancelled' ? 'not offered: cancelled' : after ? 'open since Wed 12:00 am' : 'opens Wed 12:00 am',
pgLane: lanesTxt, pgClock: { sd: lane('sd'), ftc: lane('ftc'), hold: lane('hold'), override: lane('override') },
pgRules: lane('sd'),
pgCanLine: hold === 'cancelled',
// Order hold card
pgHoldChip: chipWord, pgHoldChipCls: 'kit-pill' + (hold === 'released' ? ' is-sent' : hold === 'cancelled' ? ' is-failed' : ' is-draft'),
pgReasons: reasons, pgHasReasons: reasons.length > 0, pgReleased: hold === 'released', pgNotReleased: hold !== 'released',
pgRelLine: 'Hold released ' + relRec.at + '; work commenced recorded.',
pgRelWhy: 'Released by an Owner override, ' + relRec.at + ', ' + relRec.by + (relRec.why ? ': “' + relRec.why + '”' : '.'),
pgMailChip: hold === 'held' || hold === 'releasable', pgOrderBtn: owner && hold !== 'released',
pgSalesHold: sales && hold !== 'released', pgSalesHoldText: 'Carson orders materials once the hold is released.',
pgOvrOn: owner && (hold === 'held' || hold === 'releasable'), pgOvrWait: hold === 'held', pgOvrOpen: hold === 'releasable',
pgOvrGo: (e) => this.pgOverrideOpen(e), pgOvrX: st.shPop === 'PG-56' ? 'true' : 'false',
// Signers
pgSigners: [['Pat Lindgren', 'Owner', 'Executed copy sent by email Fri 2:20 pm, confirmed by Carson'], ['Sam Lindgren', 'Co-owner', 'Executed copy handed on paper Fri 2:12 pm']].map((s) => ({
name: s[0], rel: s[1], lines: ['Delivered: the paper was handed over in person, Fri 1:55 pm', 'Signed: a returned signed paper is on record, in person Fri 1:55 pm', 'Received two copies of the notice: acknowledged Fri 1:55 pm', s[2]].map((t) => ({ t })) })),
pgConsent: [['Pat Lindgren', 'Email', 'Nov 12, given by email'], ['Pat Lindgren', 'Text', 'none'], ['Sam Lindgren', 'Email', 'none'], ['Sam Lindgren', 'Text', 'none']].map((r) => ({ who: r[0], ch: r[1], v: r[2] })),
pgChannels: [['Pat Lindgren', 'May call yes · may text yes · may email yes, since Nov 10'], ['Sam Lindgren', 'May call none · may text none · may email none']].map((r) => ({ who: r[0], v: r[1] })),
// Customer's cancellation
pgCanOwner: owner && hold !== 'cancelled', pgCanSales: !owner && hold !== 'cancelled', pgCanDone: hold === 'cancelled' && !!canRec,
pgCanIf: 'If the customer cancels today, the refund is due by ' + (nowRf.day || 'unknown') + ' (' + nowRf.note + '). Provisional: counsel to confirm.',
pgCanGo: (e) => this.pgCancelOpen(e), pgCanX: st.shPop === 'PG-57' ? 'true' : 'false',
pgCan: canRec ? { rows: [['Customer sent it', canRec.sent], ['It arrived', canRec.arrived], ['How', canRec.how], ['Signed notice', canRec.file || 'not attached'], ['Note', canRec.note || 'none']].map((r) => ({ k: r[0], v: r[1] })),
timely: timely.map((t) => ({ k: t[0], v: t[1] })), refund: canRec.refund ? 'Refund due by ' + canRec.refund + ' · ' + canRec.refundNote + ' · Provisional: counsel to confirm' : canRec.refundNote, at: 'Recorded ' + canRec.at + ' by ' + (canRec.by || PEOPLE.carson.name),
storm: this.pgStorm('P-1039').need ? this.pgStormRefund(canRec).map((t) => ({ t })) : [] } : { rows: [], timely: [], refund: '', at: '', storm: [] },
pgCanMoney: owner && got === 0 && !back, pgCanOwed: owner && got !== 0 ? 'Collected: ' + usd(got) + '. The refund owed is on the Payments tab.' : owner && back ? 'Everything collected was refunded. The rows are on the Payments tab.' : '', pgMoveLost: owner && this.kitStepNow(job) !== 'lost-dead', pgMoveGo: (e) => this.kitOpen('P-23', e, { step: 'lost-dead' }, { kitFor: job }), pgCanJob: job,
// Agreement record
pgDocs: DOCS.filter((d) => /-1039$/.test(d.id) && d.kind !== 'Quote').map((d) => ({ label: d.kind === 'Notice of cancellation' ? 'Notice of cancellation (two copies)' : d.kind, href: 'Document.dc.html#doc=' + d.id + '&from=Project-Agreement.dc.html', fp: DOC_FOOTER.fingerprint,
aria: 'Open the ' + (d.kind === 'Notice of cancellation' ? 'notice of cancellation, two copies' : d.kind.toLowerCase()) + ', fingerprint ' + DOC_FOOTER.fingerprint })),
pgFp: DOC_FOOTER.fingerprint, pgSignChip: owner,
// Company identity
pgCoEdit: owner, pgCoGo: (e) => this.kitOpen('P-60', e),
// Delivery log
pgSendOn: owner || (sales && mine), pgSendGo: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: 'contract-1039' } }),
pgDels: dels, pgDelNone: pn.ready && !dels.length && (owner || mine), pgDelNotMine: pn.ready && sales && !mine, pgDelReady: pn.ready,
pgDelFirst: pn.first, pgDelLoading: pn.loading, pgDelUnavail: pn.unavailable, pgDelRetry: pn.retry, pgAsOf: pn.offline, pgDelFirstText: (panel('Delivery log (Agreement)') || {}).first || 'Nothing sent yet.',
// Sheets
pgF: Object.assign({ why: '', sent: '', arrived: '', how: '', note: '' }, F), pgErr: E, pgBadA: { why: E.why ? 'true' : 'false', sent: E.sent ? 'true' : 'false', arrived: E.arrived ? 'true' : 'false', how: E.how ? 'true' : 'false', file: E.file ? 'true' : 'false' },
pgMsg: st.pgMsg || '', pgIn: { why: inF('why'), sent: inF('sent'), arrived: inF('arrived'), note: inF('note') },
pgHows: ['Mail', 'Hand delivery', 'Email', 'Text'].map((h) => ({ label: h, pressed: F.how === h ? 'true' : 'false', pick: () => this.setState({ pgF: Object.assign({}, S().pgF, { how: h }), pgE: Object.assign({}, S().pgE, { how: '' }), pgMsg: '', shDirty: true }) })),
pgFileHint: !!F.ask, pgFileAsk: () => { if (!(S().pgF || {}).ask) this.setState({ pgF: Object.assign({}, S().pgF, { ask: true }) }); },
pgFileName: F.file ? F.file.name + ' · ' + F.file.size : 'No file chosen', pgFileIn: (e) => this.pgFile(e),
pgOvrSave: () => this.pgOverrideSave(), pgCanSave: () => this.pgCancelSave(),
pgFileNote: '(not needed for paper signed in person)', pgZoneLine: 'Times are Central', pgPrepText: 'The agreement is prepared from the accepted quote version: who signs, the paper of record and the ownership check. Preparing stores the contract and the notice of cancellation.', pgOvrRec: [{ t: 'Both windows ended: SD Mon Nov 16, 2:10 pm; FTC Tue Nov 17, 11:59 pm' }, { t: 'Oral notice on record: given by Gabe, Fri Nov 13, 1:50 pm, before execution' }, { t: 'Notice acknowledgments: 2 of 2' }], pgXOrderOff: true, pgXOrderGo: () => {}, pgXOvrOff: true, pgXOvrGo: () => {}, pgXOvrX: 'false', pgExecLine: 'Countersigned and executed by ' + OWNER + ', Fri Nov 13, 2:10 pm. The execution record is stored with the contract and notice.', pgMatHref: 'Project-Materials.dc.html#job=P-1039', pgQuoteHref: 'Survey2-Quote.dc.html#job=P-1041', pgSamLine: 'Sam Lindgren: no text consent and no e-records consent on record. Hand it over in person.', pgOvrJob: 'P-1039', pgStaleLine: 'This changed since you opened it. ' + OWNER + ' edited it at 10:09 am.', pgDlgJob: 'P-1041', pgRulesLabel: 'Rules pack 0.1', pgOvrLabel: busy ? 'Releasing…' : 'Release with an Owner override', pgCanLabel: busy ? 'Recording…' : 'Record cancellation',
pgSaveOff: offline || busy, pgOffLine: offline && offAct ? offAct + ' needs a connection. Nothing was saved.' : '',
pgStaleReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgF: Object.assign({}, this._pgF0 || {}), pgE: {}, pgMsg: '', shDirty: false })
};
// ---- Pass B: the parts every job with agreement words shares, the P-1041 signing flow, and the released records of P-1036 and P-1032.
const gate = !gc && (owner || mine); // who hands over: the Owner, the Project manager, Sales on own jobs; the send sheet refuses an unapproved version
const X = x41 || {}, ver = X.ver, prep = X.prep, sg = X.sg || { ret: {}, ack: {}, copy: {} }, ex = X.ex, ck = X.ck, T = X.T || {};
const esP = is41 && prep && prep.lang ? prep.lang : '', esNow = salesLanguage(job);
const me = person(who), first = (n) => String(n).split(' ')[0], dayed = (t) => (/^\d/.test(t || '') ? NOW.short + ', ' + t : t);
const accV = ((JX.versions || []).filter((v) => v.state === 'accepted')[0]) || {};
const stored = full || relJ || on41;
const idRows = [['Display name', (co && co.dname) || COMPANY.name], ['Legal name', (co && co.legal) || COMPANY.legalName], ['Legal address', (co && co.laddr) || COMPANY.legalAddress], ['Phone', (co && co.phone) || COMPANY.phone],
['Email', (co && co.email) || COMPANY.email], ['City contractor license', (co && co.lic1) || COMPANY.cityLicence || 'Not set'], ['State excise license', (co && co.lic2) || COMPANY.exciseLicence || 'Not set']];
const docIds = full ? ['contract-1039', 'notice-1039', 'execrec-1039'] : is41 ? ['contract-1041', 'notice-1041'] : relJ ? ['contract-' + job.slice(2)] : [];
const docs = docIds.map((id) => DOCS.find((d) => d.id === id)).filter(Boolean).map((d) => {
const two = d.kind === 'Notice of cancellation', fp = stored ? this.pgFpOf(d.id) : '', what = two ? 'door-to-door notice of cancellation' : d.kind.toLowerCase();
return { label: two ? 'Door-to-door notice of cancellation (two copies)' : d.kind, link: seeAmt, plain: !seeAmt, href: 'Document.dc.html#doc=' + d.id + (stored ? '' : '&preview=1') + '&from=Project-Agreement.dc.html',
aria: 'Open the ' + (two ? 'door-to-door notice of cancellation, two copies' : what) + (stored ? ', fingerprint ' + fp : ', preview'), meta: stored ? fp + ' · Number: not assigned · NUM-1' : 'Preview, not stored yet',
sent: this.pgSentLine(d.id), sendOn: gate && stored && d.kind !== 'Execution record', send: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: d.id } }), sendAria: 'Send the ' + what };
});
// Row 11.7: the door-to-door notice on every agreement; the storm damage notice while the storm or insurance answer is yes or unknown.
const sw = this.pgStorm(job), noRow = (label, meta, sent) => ({ label, link: false, plain: true, href: '', aria: '', meta, sent, sendOn: false, send: null, sendAria: '' });
if (relJ) docs.splice(1, 0, noRow('Door-to-door notice of cancellation (two copies)', 'Fingerprint not on file', ''));
if (full || relJ || is41) docs.push(noRow('Storm damage notice (two copies)', (sw.need ? 'Needed' : 'Not needed') + ': storm answer ' + sw.storm + ', insurance answer ' + sw.ins + (sw.need ? ' · not on file' : ''),
sw.need && (full || relJ || on41) ? 'Hand-over not recorded' : ''));
const swRows = full || relJ || is41 ? [['Is this work to repair storm damage?', sw.storm], ['Is insurance paying for any of this work?', sw.ins]] : [];
// Row 11.7, D96: why the agreement is still a practice copy, from the version and the company identity as the contract prints them.
const pv = full ? J.versions.filter((v) => v.state === 'accepted')[0] : relJ ? accV : null, ap41 = f['1041.approved'] && typeof f['1041.approved'] === 'object' ? f['1041.approved'] : {};
const lic = (k) => idRows.filter((r) => r[0] === k)[0][1] === 'Not set';
const practice = !(full || relJ || ver) ? [] : [[pv ? pv.price : ver.price, 'Total: not set'], [pv ? pv.extras && pv.extras.length : ((f['1041.approved.v' + ((f['1041.accepted'] || {}).v || 2)] || ap41).extras || []).length, 'Extras: not set'], [pv && (JX.schedule || []).length, 'Payment schedule: not set'],
[pv ? pv.validEntered && pv.validUntil : ver.until, 'Valid-until date: not set'], [!pv && (ap41.warranty || WARRANTY.years), 'Workmanship warranty term: not set'],
[!lic('City contractor license'), 'City contractor license: Not set'], [!lic('State excise license'), 'State excise license: Not set']].filter((r) => !r[0]).map((r) => ({ t: r[1] }));
const recLine = full ? 'Agreement for quote version 3: prepared and approved by ' + OWNER + ', Thu Nov 12, 4:05 pm.'
: relJ ? 'Agreement for quote version ' + accV.v + ', executed ' + AX.executed + '.'
: !is41 ? '' : prep ? 'Agreement for quote version ' + prep.v + ': prepared and approved by ' + prep.by + ', ' + prep.at + '. Quote v' + prep.v + ' ' + prep.appr + '.'
: s41 === 'voided' ? 'Voided by ' + X.vd.by + ', ' + X.vd.at + ': “' + String(X.vd.why).replace(/[.\s]+$/, '') + '.” Prepare a new agreement to go on.'
: s41 === 'none' ? 'Not prepared yet. The contract and the notice of cancellation are previews until the agreement is prepared.' : 'No approved quote version yet. The contract and the notice of cancellation are previews.';
const pill = full ? (hold === 'cancelled' ? ['Cancelled', 'is-failed'] : ['Executed', 'is-sent']) : relJ ? ['Executed', 'is-sent']
: { noversion: ['Not prepared', 'is-draft'], none: ['Not prepared', 'is-draft'], approved: ['Approved', 'is-sent'], executed: can41 ? ['Cancelled', 'is-failed'] : ['Executed', 'is-sent'], voided: ['Voided', 'is-failed'] }[s41] || ['', ''];
const recFacts = full ? [['Quote version', 'v3, accepted by email Wed Nov 11, 4:18 pm'], ['Paper of record', 'Paper'], ['Ownership check', 'County record on Nov 12']]
: relJ ? [['Quote version', 'v' + accV.v + ', accepted ' + accV.accepted]]
: !ver ? [['Quote version', 'none approved yet']]
: [['Quote version', 'v' + ver.v + ', ' + (ver.acc ? 'accepted ' + dayed(ver.acc) : 'approved')], ['Price valid until', ver.until || 'not set']].concat(prep ? [['Paper of record', prep.paper], ['Ownership check', prep.own],
['Signers', prep.signers.map((s) => s.name + ' (' + s.rel + ')').join(', ')]] : []);
recFacts.push(...swRows);
const sched = full ? J.schedule : relJ ? JX.schedule || [] : [];
const amts = !seeAmt || !(full || relJ || ver) ? [] : [['Contract amount', usd(full ? J.contract : relJ ? JX.contract : ver.price)]]
.concat(sched.length ? sched.map((p) => [p.name, usd(p.amount) + (p.due ? ', due upon ' + p.due : '')]) : [['Payment schedule', 'not set']]);
const cnX = contractNow(job);
const MX = moneyNow(job) || {};
// The hold, clocks and signers of the other jobs
const xReasons = relJ ? [] : !is41 ? [] : can41 ? ['Cancelled by the customer. Orders are blocked for good.'] : ex41 ? ['Cancellation windows open: SD until ' + ck.sd + '; FTC until ' + (ck.ftc || 'unknown') + '.', 'Mail grace is not set, so the release time is unknown.']
: s41 === 'voided' ? ['The agreement was voided.', 'No executed agreement.'] : ['No executed agreement.'];
const sk41 = ck ? ck.sun.concat(ck.hol) : [], ck41 = ex41 && ck ? { start: ex.at, sd: ck.sd, ftc: ck.ftc, ftcWords: ck.ftcWords, ftcDays: ck.days, skipped: sk41.length ? sk41.join(', ') + (sk41.length > 1 ? ' (not business days)' : ' (not a business day)') : 'nothing',
hold: can41 ? 'blocked for good: cancelled by the customer' : 'at least to ' + (ck.ftc || 'unknown') + '; release unknown', override: can41 ? 'not offered: the agreement was cancelled' : ck.ovr,
refundIfCancelledToday: can41 ? '' : String(this.pgRefund(this.pgNow()).day || '').replace(/, \d{4}$/, '') } : null;
const lane41 = (k) => (e) => this.kitClockOpen(k, e, 'P-1041', ck41);
const xClk = relJ ? [['Agreement executed', AX.executed], AX.sdEnded ? ['SD right to cancel', 'ended ' + AX.sdEnded] : null, AX.ftcEnded ? ['FTC cooling-off', 'ended ' + AX.ftcEnded] : null,
AX.windowsEnded ? ['Both windows', 'ended ' + AX.windowsEnded] : null, ['Order and dispatch hold', 'released by an Owner override, ' + relAt], ['Work commenced', 'recorded']].filter(Boolean).map((r) => ({ k: r[0], v: r[1], btn: false }))
: ex41 ? [['Agreement executed', ex.at, ''], ['SD right to cancel', 'ends ' + ck.sd + ' · 72 elapsed hours', 'sd'],
['FTC cooling-off', ck.days.join(' · ') + (ck.sun.length ? ' · ' + ck.sun.join(', ') + ' skipped' : '') + '; ends at ' + ck.ftcWords, 'ftc'],
['Order and dispatch hold', can41 ? 'blocked for good: cancelled by the customer' : 'at least to ' + (ck.ftc || 'unknown') + '; release unknown', 'hold'], ['Owner override', can41 ? 'not offered: cancelled' : 'opens ' + (ck.ovr || 'unknown'), 'override']]
.map((r) => (can41 && r[2] === 'override' ? ['Owner override', r[1], ''] : r)) // cancelled: no override, so no "how it is counted" (as P-1039)
.map((r) => ({ k: r[0], v: r[1], btn: !!r[2], go: r[2] ? lane41(r[2]) : null, aria: 'How the ' + r[0] + ' is counted' })) : [];
const relWhy = 'Released by an Owner override, ' + relAt + ', Carson' + (AX.overrideReason ? ': “' + AX.overrideReason + '”' : '.');
const delRow = (i) => ((st.kitDel || []).filter((r) => r.job === 'P-1041' && r.doc === 'contract-1041' && X.signers && r.label === 'Executed copy of the contract, P-1041 to ' + X.signers[i].name)[0]);
const contract41 = this.pgSentLine('contract-1041');
const sig41 = !on41 ? [] : X.signers.map((s, i) => {
const r = sg.ret[i], a = sg.ack[i], cp = sg.copy[i], dr = ex41 ? delRow(i) : null, nm = first(s.name);
const lines = [r && r.how === 'Paper signed in person' ? ['Delivered: handed over in person, ' + r.at, true] : contract41 ? ['Delivered: ' + contract41, true] : ['Not delivered yet', false],
r ? ['Signed: a returned signed paper is on record, ' + r.how.charAt(0).toLowerCase() + r.how.slice(1) + ', ' + r.at, true] : ['Not signed yet', false],
a ? ['Received two copies of the notice: acknowledged ' + a.at, true] : ['Notice acknowledgment not recorded', false]]
.concat(ex41 ? [dr ? ['Executed copy: ' + dr.status.toLowerCase() + ', ' + dr.channel.toLowerCase(), /^(Sent|Delivered|Handed over)$/.test(dr.status)] : ['Executed copy: not queued', false]] : []);
return { name: s.name, rel: s.rel, lines: lines.map((l) => ({ t: l[0], ok: l[1], no: !l[1] })),
copyOn: !!cp && !r, copyLine: cp ? 'Signed copy from ' + cp.by + ', waiting for Carson to record' + (cp.came ? ' · ' + cp.came : '') : '',
retOn: owner && s41 === 'approved' && !r, retLabel: 'Record ' + nm + '’s signed return', ret: (e) => this.pg41Open('PG-51', e, { i, came: cp ? cp.came : '', when: cp && this.pgParse(cp.when) !== null ? cp.when : this.pgFmt(T.signed), ack: false, file: cp && cp.file ? { name: cp.file, size: 'attached by ' + cp.by } : null }),
ackOn: owner && s41 === 'approved' && !a, ackLabel: 'Record ' + nm + '’s acknowledgment of the notice', ack: (e) => this.pg41Open('PG-52', e, { i, when: this.pgFmt(T.signed), file: null }),
attachOn: sales && mine && s41 === 'approved' && !r && !cp, attachLabel: 'Attach a signed copy for Carson', attachAria: 'Attach a signed copy of ' + nm + '’s agreement for Carson',
attach: (e) => this.kitEvOpen({ what: 'Signed copy of the agreement, P-1041 · ' + s.name, version: prep.v, confirm: 'Save the signed copy' }, e, (rec) => {
const g = JSON.parse(JSON.stringify(this.pg41().sg)); g.copy[i] = { by: first(me.name), came: rec.came, when: rec.when, file: rec.file ? rec.file.name : '' }; this.pg41Put('agreementSigning', g); }) };
});
const cons41 = !on41 ? [] : X.signers.reduce((a, s) => a.concat(['Email', 'Text'].map((ch) => { const r = X.cons.filter((c) => c.who === s.name && c.ch === ch).slice(-1)[0];
return { who: s.name, ch, v: r ? r.at + ', ' + r.how.toLowerCase() : 'none' }; })), []);
const prepWhy = !is41 ? [] : [!ver ? 'Approve a version on the Quote tab first.' : '', !(f['company.identity'] || {}).legal && !COMPANY.legalName ? 'Add the company’s legal name and address first.' : '', !JX.customer ? 'No owner or signer contact on this job.' : ''].filter(Boolean);
const signed41 = X.signers ? X.signers.filter((s, i) => sg.ret[i]).length : 0;
// Delivery log: the kit's rows of this job; the General contractor reads them without any action (17.13).
const delsX = (kv.kitDelRows || []).filter((r) => r.job === job).map((r) => Object.assign({}, r, { until: r.id === 'r1' ? 'Link works until the end of Nov 30' : '' }));
const pk = (k, v) => () => this.setState({ pgF: Object.assign({}, S().pgF, { [k]: v }), pgE: Object.assign({}, S().pgE, { [k]: '' }), pgMsg: '', shDirty: true });
const opts = (k, list) => list.map((v) => ({ label: v, pressed: F[k] === v ? 'true' : 'false', pick: pk(k, v) }));
const REL = ['Owner', 'Co-owner', 'Tenant, not an owner', 'Other, not an owner'];
const off41 = { 'PG-50': 'Preparing the agreement', 'PG-51': 'Recording a signed return', 'PG-52': 'Recording the acknowledgment', 'PG-53': 'Recording e-records consent', 'PG-54': 'Recording the oral notice', 'PG-55': 'Executing the agreement' }[st.shPop];
const sI = X.signers && X.signers[F.i || 0] ? X.signers[F.i || 0].name : '';
const badKeys = ['why', 'sent', 'arrived', 'how', 'file', 'when', 'came', 'rel1', 'paper', 'ownHow', 'ownDay', 'who', 'ch', 'by', 'last', 'route0', 'route1'];
Object.assign(out, {
kitFrTrack: is41 ? (out.kitFrTrack || []).map((t) => (t.sid === 'materials' && can41 ? Object.assign({}, t, { word: 'Blocked', aria: t.name + ': Blocked' + (t.fact ? ', ' + t.fact : '') + '. Open its tab' }) // as P-1039 (cancelled)
: t.sid !== 'agreement' ? t : Object.assign({}, t, { fact: { noversion: 'no approved version', none: 'not prepared', approved: 'approved, ' + signed41 + ' of ' + X.signers.length + ' signed', executed: can41 ? 'cancelled by the customer' : 'executed ' + (ex ? ex.at : ''), voided: 'voided' }[s41],
aria: t.name + ': ' + t.word + ', ' + { noversion: 'no approved version', none: 'not prepared', approved: 'approved', executed: can41 ? 'cancelled by the customer' : 'executed', voided: 'voided' }[s41] + '. Open its tab' }))) : out.kitFrTrack,
pgTop: full || is41 || relJ, pgOther: false, pgGrid: full || is41 || relJ, pgGridCls: '', pgAll: !gc, pgXOn: is41 || relJ,
pgPayOn: may(who, 'payments') === 'do' && (full || relJ), pgPay: relJ ? 'Payments: ' + (MX.collected === 0 ? 'nothing collected yet, ' : usd(MX.collected) + ' collected, ') + usd(MX.outstanding) + ' outstanding' : out.pgPay,
pgWordOn: sales && mine && (full ? hold !== 'cancelled' : relJ), pgWord: 'Balance: ' + (MX.outstanding === null || MX.outstanding === undefined ? 'Unknown' : MX.outstanding === 0 ? 'Paid' : 'Outstanding'),
pgEsOn: is41 && ((esP || esNow) === 'Spanish' || (!!esP && esP !== esNow)),
pgEs: esP && esP !== esNow ? 'The agreement and the notice of cancellation were prepared in ' + esP + ' and keep that language.' : 'This sale is marked as presented in Spanish. The agreement and the notice of cancellation print in Spanish.',
pgSalesHold: sales && hold !== 'released',
pgCanSales: sales && hold !== 'cancelled',
// Other jobs: hold card and clocks
pgXChip: relJ ? 'Released' : can41 ? 'Blocked for good' : 'Held', pgXChipCls: 'kit-pill ' + (relJ ? 'is-sent' : can41 ? 'is-failed' : 'is-draft'), pgXReasons: xReasons.map((t) => ({ t })), pgXHasReasons: xReasons.length > 0,
pgXOrder: owner && is41, pgXSales: sales && is41 && !can41, pgXMail: ex41 && !can41, pgXRel: relJ, pgXRelLine: 'Hold released ' + relAt + '; work commenced recorded.', pgXRelWhy: relWhy, pgXMat: 'Project-Materials.dc.html#job=' + job,
pgXOvr: owner && ex41 && !can41, pgXOvrText: 'Opens after both windows end, ' + (ck && ck.ovr ? ck.ovr : 'unknown') + '.',
pgXClk: xClk, pgXClkOn: xClk.length > 0, pgXClkNote: is41 && !ex41, pgXSmall: relJ ? 'Executed ' + AX.executed + ' · rules pack 0.1 · Times are Central' : ex41 ? 'Executed ' + ex.at + ' · rules pack 0.1 · Times are Central' : 'Rules pack 0.1 · Times are Central',
pgRelMain: relJ, pgRelSigner: 'Signer: ' + (JX.customer || 'not recorded') + '. Executed ' + (AX.executed || '') + '.',
// P-1041: prepare, signers, consent, oral notice and execution
pg41Prep: is41 && !on41, pgPrepOwner: owner && is41 && !on41, pgPrepWhy: prepWhy.map((t) => ({ t })), pgPrepHas: prepWhy.length > 0, pgPrepOff: prepWhy.length > 0, pgPrepGo: (e) => this.pg41Prep(e),
pgPrepX: st.shPop === 'PG-50' ? 'true' : 'false', pgPrepQuote: owner && is41 && !ver, pgPrepSales: !owner && is41 && !on41, pgPrepVoid: s41 === 'voided', pgPrepVoidLine: recLine,
pg41On: is41 && on41, pg41Sig: sig41, pg41CanOn: ex41 && !gc, pg41Can: this.pg41CanVals(owner, ex41), pg41SigPill: signed41 + ' of ' + (X.signers || []).length + ' signed', pg41SigPillCls: 'kit-pill ' + (X.signers && signed41 === X.signers.length ? 'is-sent' : 'is-draft'), pg41Lock: ex41,
pg41Cons: cons41, pg41ConsGo: (e) => this.pg41Open('PG-53', e, { who: '', ch: '', how: '', when: this.pgFmt(T.signed) }), pg41ConsOn: owner && on41,
pg41Oral: sg.oral ? 'Oral notice of the right to cancel: given by ' + sg.oral.by + ', ' + sg.oral.at + '.' : 'Oral notice of the right to cancel: not recorded yet.',
pg41OralOn: owner && s41 === 'approved' && !sg.oral, pg41OralNote: s41 === 'approved' && !sg.oral, pg41OralGo: (e) => this.pg41Open('PG-54', e, { by: '', when: this.pgFmt(T.oral) }),
pg41Until: ver && ver.until ? 'Price valid until ' + ver.until + ', set on quote v' + ver.v + ' when it was approved.' : '', pg41UntilOn: !!(ver && ver.until),
pg41Ban: s41 === 'approved' && ver && !ver.until, pg41BanText: PRICE_HOLD.noDate,
pg41ExOn: owner && s41 === 'approved', pg41ExOff: X.why ? X.why.length > 0 : true, pg41ExWhy: (X.why || []).map((t) => ({ t })), pg41ExHas: !!(X.why && X.why.length),
pg41ExGo: (e) => { if (!this.pg41().why.length) this.pg41Open('PG-55', e, { route: {}, last: ver && ver.until ? String(ver.until).replace(/^[A-Za-z]{3},?\s+/, '') : '' }); }, pg41ExX: st.shPop === 'PG-55' ? 'true' : 'false',
pg41ExSales: !owner && s41 === 'approved', pg41Done: ex41, pg41DoneLine: ex ? 'Countersigned and executed by ' + ex.by + ', ' + ex.at + '.' : '',
// Agreement record, identity and log, for every job with agreement words
pgRecPill: pill[0], pgRecPillCls: 'kit-pill ' + pill[1], pgRecLine: recLine, pgDocs: docs, pgRecLock: stored, pgRecFacts: recFacts.map((r) => ({ k: r[0], v: r[1] })), pgSwOn: swRows.length > 0, pgPractice: practice, pgPracticeOn: practice.length > 0,
pgAmts: amts.map((r) => ({ k: r[0], v: r[1] })), pgAmtOn: amts.length > 0, pgVoidOn: owner && s41 === 'approved', pgVoidGo: (e) => this.pg41Void(e),
pgCo: idRows.map((r) => ({ k: r[0], v: r[1] })), pgIdRail: !gc && full, pgIdMain: !gc && !full, // other jobs: identity under the main column, so the rail does not run far past the fold
pgSendOn: gate && stored, pgSendGo: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: docIds[0] } }), pgSamOn: full && gate,
pgDels: delsX, pgDelNone: pn.ready && !delsX.length && (owner || mine || gc), pgDelNotMine: pn.ready && sales && !mine, pgCustOn: full && seeAmt,
// Sheets P-50 to P-55
pgF: Object.assign({ why: '', sent: '', arrived: '', how: '', note: '', when: '', name1: '', ownDay: '', last: '' }, F),
pgBadA: badKeys.reduce((a, k) => Object.assign(a, { [k]: E[k] ? 'true' : 'false' }), {}),
pgIn: Object.assign({}, out.pgIn, { when: inF('when'), name1: inF('name1'), ownDay: inF('ownDay'), last: inF('last') }),
pgS50: { ver: ver ? 'Quote v' + ver.v + ', ' + (ver.acc ? 'accepted ' + dayed(ver.acc) : ver.appr) + (seeAmt ? ' · ' + usd(ver.price) : '') : '', until: ver ? 'Price valid until ' + (ver.until || 'not set') : '',
name0: JX.customer || '', rel0: opts('rel0', REL), rel1: opts('rel1', REL), paper: opts('paper', ['Paper', 'Electronic']), own: opts('ownHow', ['County record', 'Deed or tax statement', 'Title report']),
warn: [F.rel0].concat(String(F.name1 || '').trim() ? [F.rel1] : []).some((r) => /not an owner/.test(r || '')), elec: F.paper === 'Electronic',
preview: 'Document.dc.html#doc=contract-1041&preview=1&from=Project-Agreement.dc.html', label: busy ? 'Preparing…' : 'Prepare',
storm: opts('storm', ['Yes', 'No', 'Unknown']), ins: opts('ins', ['Yes', 'No', 'Unknown']) },
pgS51: { who: sI, came: opts('came', ['Signed PDF returned', 'Photo of the signed form', 'Paper signed in person']), fps: 'Binds to the contract ' + this.pgFpOf('contract-1041') + ' and the notice of cancellation ' + this.pgFpOf('notice-1041') + '.',
ackB: !!F.ack, ackGo: () => this.setState({ pgF: Object.assign({}, S().pgF, { ack: !(S().pgF || {}).ack }), shDirty: true }), label: busy ? 'Recording…' : 'Record' },
pgS53: { who: opts('who', (X.signers || []).map((s) => s.name)), ch: opts('ch', ['Email', 'Text']), how: opts('how', ['In writing', 'By voice']), label: busy ? 'Recording…' : 'Record' },
pgS54: { by: opts('by', Object.keys(PEOPLE).filter((k) => !gone(k)).map((k) => PEOPLE[k]).filter((p) => p.role !== 'gc').map((p) => p.name)), label: busy ? 'Recording…' : 'Record' },
pgS55: { rows: ver ? [['Quote version', 'v' + ver.v + (seeAmt ? ', ' + usd(ver.price) : '')], ['Signed returns', signed41 + ' of ' + (X.signers || []).length], ['Notice acknowledgments', (X.signers || []).filter((s, i) => sg.ack[i]).length + ' of ' + (X.signers || []).length],
['Oral notice', sg.oral ? sg.oral.by + ', ' + sg.oral.at : 'not recorded'], ['Price valid until', ver.until || 'not set']].map((r) => ({ k: r[0], v: r[1] })) : [],
routes: (X.signers || []).map((s, k) => ({ name: s.name, id: 'pg-f-route' + k, lid: 'pg-55-r' + k, err: E['route' + k] || '', bad: E['route' + k] ? 'true' : 'false',
opts: ['In person, paper', 'Text from my phone', 'Email from my mailbox'].map((v) => ({ label: v, pressed: (F.route || {})[k] === v ? 'true' : 'false',
pick: () => this.setState({ pgF: Object.assign({}, S().pgF, { route: Object.assign({}, (S().pgF || {}).route, { [k]: v }) }), pgE: Object.assign({}, S().pgE, { ['route' + k]: '' }), shDirty: true }) })) })),
label: busy ? 'Executing…' : 'Execute' },
pg41Save: { p50: () => this.pg41Save('PG-50'), p51: () => this.pg41Save('PG-51'), p52: () => this.pg41Save('PG-52'), p53: () => this.pg41Save('PG-53'), p54: () => this.pg41Save('PG-54'), p55: () => this.pg41Save('PG-55') },
pgOffLine: offline && (offAct || off41) ? (offAct || off41) + ' needs a connection. Nothing was saved.' : ''
});
return out;
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
