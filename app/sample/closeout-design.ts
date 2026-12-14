// The sample build's Project closeout board (logic rewrite, 2026-12-14). The design's own logic for the pinned Project-Closeout.dc.html, relocated here from
// app/ui/legacy/Project-Closeout.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no
// legacy file for this board any more). It is hand-owned from here: the live page (app/pages/project/closeout/) shares nothing with it and never imported it, and the
// sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  story, NOW, JOBS, moneyNow, SETTINGS, WARRANTY, permit, PEOPLE,
  role, person, gone, usd, COMPANY, panel,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Project-Closeout.dc.html', title: 'Project closeout', nav: 'pipeline', frame: 'project', tab: 'closeout', defaultJob: 'P-1032', area: null };
// PAGE end
export function sampleCloseout(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's and the company's names are the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Project closeout (B15) on P-1032: the trio (physical work, paperwork, balance), Not ready to close, the checklist, stage photos,
// punch list (P-89, P-90), documents (P-92, P-31, Replace), Record completion (P-91), the warranty pack, follow-up, callback (P-94),
// lien dates (P-68, P-70) and Close the job. P-1036 shows every card in first use; other jobs get the frame's first-use panel.
// Story facts written: 1032.physicalRecorded, 1032.paperworkRecorded, 1032.closed (the shared keys) and the page's own
// 1032.walkthrough, 1032.crewRating, 1032.check, 1032.docs, 1032.certificateStored, 1032.warrantyStored, 1032.registration,
// 1032.review, 1032.stormWatch, 1032.callbacks, 1032.colour, step.P-1032.
// Read from other pages: 1032.permits (Production), setting.WARRANTY (Settings), sentByApp.<doc id> and handedOver.<doc id> (P-31).
pageState() { return { pgF: {}, pgE: {}, pgMsg: '', pgFocus: '', pgFacts: {}, pgPhone: {}, pgShift: 0 }; }
pgFactsNow() { return Object.assign({}, (this.state || {}).pgFacts || {}, story()); }
// Several facts at once; the state mirror keeps the page right when browser storage is blocked.
pgPut(o) { Object.keys(o).forEach((k) => story(k, o[k])); this.setState({ shStory: story(), pgFacts: Object.assign({}, (this.state || {}).pgFacts, o) }); }
pgStamp() { return NOW.short + ', ' + NOW.time; }
pgOpenSheet(pop, e, F) {
const t = e && e.currentTarget ? e.currentTarget : (e && e.nodeType ? e : null);
this._pgF0 = Object.assign({}, F);
this.shOpen(pop, t, { pgF: Object.assign({}, F), pgE: {}, pgMsg: '', kitBusy: false, kitStale: false, kitStaleOk: false });
}
pgBad(errs) {
const keys = Object.keys(errs).filter((k) => errs[k]);
if (!keys.length) return false;
this.setState({ pgE: errs, pgFocus: 'pg-f-' + keys[0] });
return true;
}
pgSave(fn) { if (this.shOffline()) return; this.kitSave(() => this.kitRun(fn)); }
// Everything P-1032 shows, from the registry with the story store laid over it.
pgModel() {
const st = this.state || {}, f = this.pgFactsNow(), J = JOBS['P-1032'];
const pd = f['1032.punchDone'] || (st.kitPunchDone ? { by: 'Jaran', at: NOW.time } : null);
const fromStory = Object.keys(f).filter((k) => /^1032\.punch\.\d+$/.test(k) && f[k] && typeof f[k] === 'object').map((k) => Object.assign({ key: k }, f[k]));
const added = fromStory.concat((st.kitPunchAdded || []).filter((r) => !fromStory.some((x) => x.t === r.t && x.who === r.who)));
const punch = J.punch.map((p) => (p.state === 'open' && pd ? Object.assign({}, p, { state: 'done', on: 'Nov 14', photo: true, by: pd.by || 'Jaran', at: pd.at || NOW.time }) : p)).concat(added.map((p) => Object.assign({ added: true }, p)));
const open = punch.filter((p) => p.state === 'open');
const ph = st.pgPhone || {}, stages = J.stagePhotos.map((s) => ({ name: s[0], n: s[1], phone: ph[s[0]] || 0 })), missing = stages.filter((s) => !s.n);
const docs = f['1032.docs'] && typeof f['1032.docs'] === 'object' ? f['1032.docs'] : {}, cert = docs.certificate || [], warr = docs.warranty || [];
const physical = f['1032.physicalRecorded'], paperwork = f['1032.paperworkRecorded'], closed = f['1032.closed'];
// Money from the shared ledger reader (C2, moneyNow): held and released; outstanding as the Payments ledger has it.
const M = moneyNow('P-1032') || { inst: [], held: null, outstanding: null }, held = M.held, outstanding = M.outstanding;
const rel = M.inst.filter((i) => i.released && !i.paid).reduce((s, i) => (s === null || i.asks === null ? null : Math.round((s + i.asks) * 100) / 100), 0);
// Due at sign-off: what is outstanding beyond the held and released parts, so the parts add up (D112 row D4).
const due = outstanding === null || held === null || rel === null ? null : Math.max(0, Math.round((outstanding - held - rel) * 100) / 100);
const walk = f['1032.walkthrough'] && typeof f['1032.walkthrough'] === 'object' ? f['1032.walkthrough'] : null;
// Labor warranty years: the registry value unless Settings cleared it (setting.WARRANTY).
const wr = f['setting.WARRANTY'] && typeof f['setting.WARRANTY'] === 'object' ? f['setting.WARRANTY'] : null;
const labor = !(wr && wr.cleared) && this.kitIsSet(SETTINGS.find((s) => s.name === 'Labor warranty years')), years = labor ? (wr && wr.show) || WARRANTY.years + ' years' : '';
// The permit: the newest record saved on Production (1032.permits), else the registry's. Close waits for Completed or a recorded No (D84, D103).
const p0 = permit('P-1032'), ps = f['1032.permits'], pcur = Array.isArray(ps) && ps.length ? ps[ps.length - 1] : p0 ? { req: p0.required, status: p0.status, finaled: p0.finaled || '', inspections: p0.inspections || [] } : null;
const permitOk = !!pcur && (pcur.req === 'No' || (pcur.req === 'Yes' && pcur.status === 'Completed'));
return { f, J, punch, open, stages, missing, cert, warr, physical, paperwork, closed, held, rel, due, outstanding, paid: outstanding === 0, walk, labor, years, pcur, permitOk,
colour: f['1032.colour'] && typeof f['1032.colour'] === 'object' ? f['1032.colour'] : null,
check: f['1032.check'] && typeof f['1032.check'] === 'object' ? f['1032.check'] : {}, reg: f['1032.registration'] && typeof f['1032.registration'] === 'object' ? f['1032.registration'] : null };
}
pgInit(name) { const p = Object.values(PEOPLE).find((x) => x.name === name); return p ? p.init : String(name || '').slice(0, 2).toUpperCase(); }
pgPhysWhy(m) { return m.open.length ? (m.open.length === 1 ? '1 punch item is open.' : m.open.length + ' punch items are open.') : m.missing.length ? m.missing[0].name + ' has no uploaded photo.' : ''; }
pgWalkOpen(e) {
const st = this.state || {};
if (st.kitJob && st.kitJob !== 'P-1032') return;
this.pgOpenSheet('PG-WALK', e, { who: { lee: true, carson: true }, when: NOW.short + ', 3:00 pm', said: '', photos: 0, rate: '' });
}
pgCbOpen(e) { this.kitOpen('P-94', e, {}, { kitFor: 'P-1032' }); }
pgOpen(id) {
const st = this.state || {};
if ((st.kitJob || PAGE.defaultJob) !== 'P-1032') return;
if (id === 'walk') this.pgWalkOpen({ currentTarget: this.shEl('kit-fr-h1') });
if (id === 'callback') this.pgCbOpen({ currentTarget: this.shEl('pg-cb-b') });
}
pgFrameActs() {
const st = this.state || {};
if ((st.kitJob || PAGE.defaultJob) !== 'P-1032') return [];
return [{ label: 'Record the walkthrough', popup: 'dialog', go: (e) => this.pgWalkOpen(e) }, { label: 'Add punch item', popup: 'dialog', go: (e) => this.kitOpen('P-89', e, {}, { kitPunch: { job: 'P-1032' } }) }];
}
// The kit keeps a step move in state only; a close recorded earlier (step.P-1032) is laid back over the registry here.
// The send sheet (K8) reads 1032.docs itself now, so the page no longer wraps kitDocInfo (D11).
pgMount() {
if (this._pgMounted) return;
this._pgMounted = true;
const sp = story()['step.P-1032']; if (sp) this.setState({ kitStepOf: Object.assign({}, (this.state || {}).kitStepOf, { 'P-1032': sp }) });
}
// A document's record line (D62): the kit's kitDocRec (17.8).
pgDocRec(id) { return this.kitDocRec(id); }
pgPhotoTaken(job, tile) {
if (job !== 'P-1032') return;
const st = this.state || {}, stage = st.pgCamStage === 'Warranty pack' ? 'Warranty pack' : (st.kitF || {}).stage, ph = Object.assign({}, st.pgPhone || {});
if (stage === 'Warranty pack') this.setState({ pgShift: (st.pgShift || 0) + 1 }); else if (JOBS['P-1032'].stagePhotos.some((x) => x[0] === stage)) { ph[stage] = (ph[stage] || 0) + 1; this.setState({ pgPhone: ph }); }
}
pgCallback(pid, job) {
if (job !== 'P-1032') return;
const l = this.pgFactsNow()['1032.callbacks'];
this.pgPut({ '1032.callbacks': (Array.isArray(l) ? l : []).concat(pid) });
}
pgUpdate(p) {
const st = this.state || {};
if (st.pgFocus && st.pgFocus !== p.pgFocus) { setTimeout(() => { const el = this.shEl((this.state || {}).pgFocus); if (el) el.focus(); this.setState({ pgFocus: '' }); }, 0); }
}
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, R = role(who), owner = R === 'owner', sales = R === 'sales' || R === 'pm', gc = R === 'gc', me = person(who);
const job = st.kitJob || PAGE.defaultJob, pn = this.shPanel(), offline = this.shOffline(), F = st.pgF || {}, E = st.pgE || {}, busy = !!st.kitBusy, chips = {};
const set = (o) => this.setState({ pgF: Object.assign({}, S().pgF, o), pgE: Object.assign({}, S().pgE, Object.keys(o).reduce((m, k) => Object.assign(m, { [k]: '' }), {})), shDirty: true });
const inF = (k) => (e) => set({ [k]: e && e.target ? e.target.value : '' });
const base = { pgFull: false, pgNotStarted: job === 'P-1036', pgP: job, pgProdHref: 'Project-Production.dc.html#job=' + job,
pgAsOfText: 'As of 10:12 am', pgStaleLine: 'Carson changed this at 10:09 am. Reload to see it, then try again.', pgPayHref: 'Project-Payments.dc.html#job=' + job + '&s=ledger', pgTrioTitle: 'Three separate facts · P-1032', pgWkTitle: 'Record the walkthrough · P-1032', pgRvTitle: 'Draft the review request · P-1032', pgClTitle: 'Close the job · P-1032', pgRvTo: 'Lee Novak · (605) 555-0132', pgCertNote: 'Carson generates and sends the certificate and the warranty.', pgFuNote: 'Carson, Allen and Sales run the customer follow-up.', pgCallTitle: 'Call Lee one week after the walk', pgWatchLabel: 'Watch 3310 S Juniper Ln for storms',
pgNsCards: [['Three separate facts', 'trio'], ['Checklist', 'checklist'], ['Stage photos', 'photos'], ['Punch list', 'punch'], ['Documents', 'documents'], ['Warranty pack', 'warranty'], ['Follow-up', 'followup']].slice(1).map((c) => ({ t: c[0], s: c[1] })) };
if (job !== 'P-1032') return base;
const m = this.pgModel(), J = m.J, stamp = this.pgStamp(), init = me.init;
// Follow-up work on P-1032 goes to Eli, or after his access ends to the person his hand-over names, else the accountable person (D46).
const fuTo = (story()['eli.handover'] || {}).to, fuId = gone('eli') ? (PEOPLE[fuTo] ? fuTo : J.accountable) : 'eli', fu = PEOPLE[fuId].name.split(' ')[0];
const recWho = (s) => (typeof s === 'string' ? s : 'Recorded');
const tileCls = (ok) => 'pg-tile' + (ok ? ' is-ok' : ' is-warn');
// Trio
// The Owner and the General contractor record physical completion (delta 6, B15).
const physWhy = this.pgPhysWhy(m);
const pgPh = { word: m.physical ? 'Recorded' : 'Not recorded', meta: m.physical ? recWho(m.physical) : 'Needs 4 stages with photos and no open punch item', cls: tileCls(!!m.physical),
btn: !m.physical && (owner || gc), label: 'Record physical completion…', popup: 'dialog', off: !!physWhy, why: physWhy,
go: (e) => { if (!this.pgPhysWhy(this.pgModel())) this.pgOpenSheet('PG-91', e, { which: 'physical' }); } };
const bothDocs = m.cert.length > 0 && m.warr.length > 0;
const pgPw = { word: m.paperwork ? 'Recorded' : 'Not recorded', meta: m.paperwork ? recWho(m.paperwork) : 'Needs the completion certificate and the warranty', cls: tileCls(!!m.paperwork),
btn: owner && !m.paperwork, off: !bothDocs, why: bothDocs ? '' : 'Generate the completion certificate and the warranty first.', go: (e) => { if (bothDocs) this.pgOpenSheet('PG-91', e, { which: 'paperwork' }); } };
const balWord = m.paid ? 'Paid' : owner || sales ? 'Outstanding' : 'Not paid';
const pgBal = { word: owner && !m.paid ? 'Outstanding · ' + usd(m.outstanding) : balWord, cls: tileCls(m.paid), link: owner,
meta: owner ? (m.paid ? 'Nothing outstanding, held or waiting' : [m.held !== 0 ? usd(m.held) + ' held by the mortgage company' : '', m.rel !== 0 ? usd(m.rel) + ' released, not yet settled' : '', m.due !== 0 ? usd(m.due) + ' due at sign-off' : ''].filter(Boolean).join(' · ')) : sales ? 'Payment amounts are for the Owner' : 'Payments are for the Owner' };
// Not ready to close
const here = (s) => '#job=P-1032&s=' + s, rs = [];
if (m.open.length) rs.push({ t: m.open.length === 1 ? '1 punch item is open' : m.open.length + ' punch items are open', href: here('punch') });
m.missing.forEach((s) => rs.push({ t: s.name + ' has no uploaded photo', href: here('photos') }));
if (!m.open.length && !m.missing.length && !m.physical) rs.push({ t: 'Physical completion not recorded', href: here('trio') });
if (!m.cert.length) rs.push({ t: 'Completion certificate not generated', href: here('documents'), doc: true });
if (!m.warr.length) rs.push({ t: m.labor ? 'Warranty not generated' : 'Warranty: labor years not set', href: here('documents'), doc: true });
if (bothDocs && !m.paperwork) rs.push({ t: 'Paperwork completion not recorded', href: here('trio') });
if (!m.paid) rs.push({ t: owner ? 'Balance outstanding: ' + [m.held !== 0 ? usd(m.held) + ' held by the mortgage company' : '', m.rel !== 0 ? usd(m.rel) + ' released, not yet settled' : '', m.due !== 0 ? usd(m.due) + ' due at sign-off' : ''].filter(Boolean).join(', ') : gc ? 'Balance: Not paid' : 'Balance outstanding', href: owner ? 'Project-Payments.dc.html#job=P-1032&s=ledger' : here('trio') });
if (!m.permitOk) rs.push({ t: 'Permit: final inspection not passed', href: 'Project-Production.dc.html#job=P-1032&s=permit' });
const reasons = m.closed ? [] : rs.map((r) => Object.assign(r, { link: !(gc && r.doc), plain: gc && r.doc }));
// Close: the money and the permit reasons together (D84); the work facts once both are clear.
const cw0 = [!m.paid ? 'Not paid: ' + usd(m.outstanding) + ' outstanding' : '', !m.permitOk ? 'Permit: final inspection not passed' : ''].filter(Boolean);
const closeWhys = m.closed ? [] : cw0.length ? cw0 : [!m.physical ? 'Physical work not recorded' : !m.paperwork ? 'Paperwork not recorded' : ''].filter(Boolean);
const pc = m.pcur, pFin = pc ? pc.finaled || ((pc.inspections || []).find((i) => i.kind === 'Final' && i.result === 'Passed') || {}).day || 'date not entered' : '';
const permitLine = !m.permitOk || !pc ? '' : pc.req === 'No' ? 'Permit: recorded not required' + (pc.reason ? ': ' + pc.reason : '') + (pc.by ? ' · ' + pc.by : '')
  : 'Permit: final inspection passed ' + pFin + (pc.fromCity ? ' · From the City, ' + pc.fromCity + (pc.confirmedBy ? ', confirmed by ' + pc.confirmedBy : '') : '');
const seller = PEOPLE[J.soldBy], comm = owner && !m.closed && seller && seller.role === 'sales' ? 'Closing this job trues up ' + seller.name + '’s commission from the job’s actual costs.' : '';
// Checklist
const ck = (k, name, auto) => {
const r = m.check[k], done = auto ? auto.done : !!r;
const ev = auto ? auto.ev : r ? (r.kind === 'Photo' ? 'photo · On this phone' : r.kind === 'File' ? r.file : '“' + r.note + '”') : '';
return { name, done, word: done ? 'Done' : 'Missing', pill: done ? 'kit-pill is-sent' : 'kit-pill is-held-back', icon: done ? 'kitg-tick' : 'kitg-stop', icls: 'pg-ic' + (done ? ' is-ok' : ' is-miss'),
ev, href: auto && auto.href ? auto.href : '', evLink: !!(done && auto && auto.href), evText: !!(done && ev && !(auto && auto.href)), why: !done && auto ? auto.why || '' : '',
who: done ? (auto ? auto.who : r.init + ' · ' + r.at) : '', canMark: !done && !auto && (owner || gc), mark: (e) => this.pgOpenSheet('PG-MD', e, { line: k, name, kind: '' }), canWalk: false };
};
const photos = 'Survey2-Project.dc.html#job=P-1032&tab=photos';
const nUp = m.stages.reduce((a, s) => a + s.n, 0);
const checks = [
ck('photos', 'Stage photos', { done: !m.missing.length, ev: nUp + ' stage photos', href: photos, who: 'JA · Wed Nov 11', why: m.missing.length ? m.missing[0].name + ' has no uploaded photo.' : '' }),
ck('punch', 'Punch list', { done: !m.open.length, ev: 'photo of the fix', href: here('punch'), why: m.open.length ? (m.open.length === 1 ? '1 item is open.' : m.open.length + ' items are open.') : '', who: (() => { const d = m.punch.find((p) => p.by); return d ? this.pgInit(d.by) + ' · ' + NOW.short + ', ' + d.at : 'JA · Wed Nov 11'; })() }),
ck('cleanup', 'Cleanup', { done: true, ev: 'photo: driveway after the magnet sweep', href: photos, who: 'JA · Wed Nov 11, 11:00 am' }),
ck('inspection', 'Inspection documents'),
ck('packet', 'Warranty packet'),
(() => { const w = m.walk, done = !!w; return { name: 'Customer walkthrough', done, word: done ? 'Done' : 'Missing', pill: done ? 'kit-pill is-sent' : 'kit-pill is-held-back', icon: done ? 'kitg-tick' : 'kitg-stop', icls: 'pg-ic' + (done ? ' is-ok' : ' is-miss'),
ev: done ? 'walkthrough notes' + (w.photos ? ', ' + w.photos + (w.photos === 1 ? ' photo' : ' photos') : '') + (w.said ? ': “' + w.said + '”' : '') : '', href: '', evLink: false, evText: done, why: done ? 'There: ' + w.who.join(', ') + ' · ' + w.when : 'Walk with Lee today at 3:00 pm.',
who: done ? w.init + ' · ' + w.at : '', canMark: false, canWalk: !done, walk: (e) => this.pgWalkOpen(e) }; })()];
// Stage photos
const slug = (s) => s.toLowerCase().replace(/[^a-z]+/g, '-');
const pgStages = m.stages.map((s) => ({ name: s.name, n: String(s.n), word: s.n ? 'Uploaded' : 'Missing', pill: s.n ? 'kit-pill is-sent' : 'kit-pill is-held-back', cls: 'pg-stage sv-f' + (s.n ? '' : ' is-miss'),
phone: s.phone ? s.phone + ' on this phone, not counted until it uploads' : '', href: photos + '&stage=' + slug(s.name), aria: s.name + ': ' + s.n + ' uploaded' + (s.phone ? ', ' + s.phone + ' on this phone' : '') + '. Open the photos' }));
// Punch list
const canFix = owner || gc;
const pgPunch = m.punch.map((p) => { const done = p.state === 'done';
return { t: p.t, word: done ? 'Done' : 'Open', pill: done ? 'kit-pill is-sent' : 'kit-pill is-held-back', icon: done ? 'kitg-tick' : 'kitg-stop', icls: 'pg-ic' + (done ? ' is-ok' : ' is-miss'),
meta: done ? 'done ' + (p.on || 'Nov 14') + (p.by ? ' by ' + p.by + ', ' + p.at : '') + (p.photo ? ' · photo' : '') : 'open · ' + (p.who || 'Jaran') + (p.added ? ' · added ' + NOW.short + (p.photo ? ' · photo' : '') : ''),
canFix: !done && canFix, fix: (e) => this.kitOpen('P-90', e, {}, { kitPunch: { job: 'P-1032', added: p.added ? p : null } }) }; });
// Documents
const docRow = (k, id, name, list) => {
const cur = list[list.length - 1], rec = this.pgDocRec(id), noYears = k === 'warranty' && !m.labor, low = name.toLowerCase();
return { name, word: cur ? 'Stored · version ' + cur.v : 'Preview until generated', pill: cur ? 'kit-pill is-sent' : 'kit-pill is-draft', icon: cur ? 'kitg-tick' : 'kitg-stop', icls: 'pg-ic' + (cur ? ' is-ok' : ''),
prints: k === 'certificate' ? 'Property, agreement and contract version, completion date, scope, the company signature. “Completion is not payment.”' : 'Property, completion date, color and squares, labor warranty, how to make a claim, registration number.',
warranty: k === 'warranty', meta: cur ? 'Stored by ' + cur.by + ', ' + cur.at : '', sent: rec,
old: list.slice(0, -1).reverse().map((o) => ({ t: 'Version ' + o.v + ' · stored ' + o.at + ' · Superseded' })), hasOld: list.length > 1,
canGen: owner && !cur, genOff: !m.physical || noYears,
why: owner && !cur && !m.physical ? 'Generate once physical completion is recorded. The ' + (k === 'certificate' ? 'certificate' : 'warranty') + ' prints that date.' : owner && noYears ? 'Set the labor warranty years in Settings first. The warranty prints them.' : '',
gen: (e) => { const x = this.pgModel(); if (x.physical && (k !== 'warranty' || x.labor)) this.pgOpenSheet('PG-92', e, { doc: k, rep: false }); },
canSend: owner && !!cur, email: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: id } }), text: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: id } }),
sendMail: 'Send the ' + low + ' by email', sendText: 'Send the ' + low + ' by text',
canRep: owner && !!cur, repOff: noYears, rep: (e) => { if (k !== 'warranty' || this.pgModel().labor) this.pgOpenSheet('PG-92', e, { doc: k, rep: true }); },
href: 'Document.dc.html#doc=' + id + (cur ? '' : '&preview=1') + '&from=Project-Closeout.dc.html', openLabel: cur ? 'Open' : 'Open the preview' };
};
// Warranty pack
const reg = m.reg, shift = st.pgShift || 0, colour = m.colour ? m.colour.v : J.colour, packEd = owner || gc;
const pgWp = [
{ k: 'Color', v: colour, lab: 'entered', labCls: 'kit-lab is-entered', phone: m.colour ? 'Changed by ' + m.colour.by + ', ' + m.colour.at : '',
ed: packEd, edLabel: 'Change…', edAria: 'Change the color', edGo: (e) => this.pgOpenSheet('PG-REG', e, { what: 'colour', num: colour }) },
{ k: 'Squares', v: J.squares.toFixed(2) + ' from the measured contract', lab: 'measured', labCls: 'kit-lab is-measured' },
{ k: 'Shift-code photo', v: 'present', phone: shift ? shift + (shift === 1 ? ' more photo' : ' more photos') + ' on this phone, not counted until uploaded' : '' },
{ k: 'Store receipt', v: 'present' },
{ k: 'Manufacturer registration number', v: !reg ? 'not entered' : reg.state === 'none' ? 'Not required · ' + reg.by + ', ' + reg.at : reg.num, lab: reg && reg.state === 'num' ? 'entered' : '', labCls: 'kit-lab is-entered', miss: !reg, acts: !reg && packEd }];
const wpMiss = pgWp.filter((w) => w.miss).length;
// Follow-up
const call = m.f['call.P-1032'], rev = m.f['1032.review'] && typeof m.f['1032.review'] === 'object' ? m.f['1032.review'] : null, storm = !!m.f['1032.stormWatch'];
const cbs = Array.isArray(m.f['1032.callbacks']) ? m.f['1032.callbacks'] : [];
// Lien
const ln = this.kitLien(), lastDay = ln.last ? ln.last.replace(/, \d{4}$/, '') : null;
// Sheets
const opts = (list, key, cur) => list.map((o) => { const v = Array.isArray(o) ? o[0] : o, label = Array.isArray(o) ? o[1] : o; return { label, aria: Array.isArray(o) && o[2] ? o[2] : null, pressed: cur === v ? 'true' : 'false', pick: () => set({ [key]: cur === v && key === 'rate' ? '' : v }) }; });
const whoList = [['lee', 'Lee Novak'], ['carson', OWNER], ['eli', 'Eli'], ['gabe', 'Gabe'], ['jaran', 'Jaran']].filter((p) => p[0] === 'lee' || !gone(p[0]));
const fw = F.who || {}, pop = st.shPop, w91 = F.which === 'paperwork';
const rgC = F.what === 'colour';
const offAct = { 'PG-MD': 'Marking a line done', 'PG-WALK': 'Recording the walkthrough', 'PG-91': w91 ? 'Recording paperwork completion' : 'Recording physical completion', 'PG-92': 'Storing the document', 'PG-REV': 'Handing over the request', 'PG-REG': rgC ? 'Saving the color' : 'Saving the registration number', 'PG-CLOSE': 'Closing the job' }[pop];
const d92 = F.doc === 'warranty' ? 'warranty' : 'certificate', l92 = d92 === 'warranty' ? m.warr : m.cert, scope = J.sections.map((s) => s.name + ' ' + s.sq.toFixed(2) + ' at ' + s.pitch).join(', ');
const lines92 = d92 === 'certificate' ? [['Heading', 'Certificate of completion'], ['Property', J.addr + ', Sioux Falls'], ['Agreement', 'Roofing agreement from quote version 1 (contract v1)'], ['Work completed on', NOW.short + ', 2026'], ['Scope', 'Tear off and replace ' + J.squares.toFixed(2) + ' squares: ' + scope + '. Architectural shingle, ' + colour + '.'], ['Signed for the company', me.name + ', Owner'], ['Closing line', 'Completion is not payment.']]
: [['Heading', 'Workmanship warranty'], ['Property', J.addr + ', Sioux Falls'], ['Completion date', NOW.short + ', 2026'], ['Color and squares', colour + ' · ' + J.squares.toFixed(2) + ' squares'], ['Labor warranty', m.labor ? m.years : 'not set'], ['Claims', 'To make a claim, call ' + COMPANY.phone + '.'], ['Manufacturer registration', reg && reg.state === 'num' ? reg.num : reg && reg.state === 'none' ? 'not required' : 'not entered']];
const out = Object.assign(base, {
pgFull: true, pgNotStarted: false, pgOwner: owner, pgNotOwner: !owner, pgOffline: offline,
pgPh, pgPw, pgBal,
pgNrTitle: m.closed ? 'Closed' : reasons.length ? 'Not ready to close' : 'Ready to close', pgNrAny: reasons.length > 0, pgNrNone: !reasons.length, pgReasons: reasons,
pgNrCount: m.closed ? 'Closed' : reasons.length ? (reasons.length === 1 ? '1 reason' : reasons.length + ' reasons') : 'Ready', pgNrPill: reasons.length ? 'kit-pill is-held-back' : 'kit-pill is-sent',
pgNrDone: m.closed ? 'The job is in Paid.' : owner ? 'Physical work and paperwork are recorded and nothing is outstanding, held or waiting.' : 'Carson closes the job.',
pgCloseOn: owner && !m.closed, pgCloseOff: closeWhys.length > 0, pgCloseAny: closeWhys.length > 0, pgCloseWhy: closeWhys.map((t) => ({ t })), pgComm: comm, pgPermitLine: m.closed ? '' : permitLine,
pgCloseGo: (e) => { const x = this.pgModel(); if (x.physical && x.paperwork && x.paid && x.permitOk && !x.closed) this.pgOpenSheet('PG-CLOSE', e, {}); },
pgFu: fu, pgFuDue: fu + ' · due Sat Nov 21', pgCloseNote: 'Closing moves P-1032 to Paid and adds a follow-up task for ' + fu + ' on Mon Dec 14.', pgClosedLine: m.closed ? recWho(m.closed) + '. Follow-up task for ' + fu + ' on Mon Dec 14.' : '',
pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavail: pn.unavailable, pgRetry: pn.retry, pgAsOf: pn.offline,
pgFirstText: (panel('Checklist and punch list (Closeout)') || {}).first || 'Closeout starts when the install is recorded.',
pgChecks: checks, pgCkCount: checks.filter((c) => c.done).length + ' of 6 done',
pgStages, pgCamOn: owner || gc, pgCamGo: (e) => { this.setState({ pgCamStage: 'strip' }); this.kitOpen('P-98', e, {}, { kitCam: { job: 'P-1032', stage: 'Decking and repairs', section: 'Main front', shot: 'Main front decking' } }); },
pgPunch, pgPunchAdd: (e) => this.kitOpen('P-89', e, {}, { kitPunch: { job: 'P-1032' } }),
pgDocsOn: !gc, pgDocsDeny: gc, pgDocs: [docRow('certificate', 'certificate-1032', 'Completion certificate', m.cert), docRow('warranty', 'warranty-1032', 'Warranty', m.warr)],
pgLaborLine: m.labor ? 'Labor warranty: ' + m.years + ', set in Settings.' : 'Labor warranty: not set.', pgSetLink: owner && !m.labor,
pgWp, pgWpCount: wpMiss ? wpMiss + ' missing' : 'Complete', pgWpPill: wpMiss ? 'kit-pill is-held-back' : 'kit-pill is-sent', pgWpPhoto: owner || gc,
pgWpCam: (e) => { this.setState({ pgCamStage: 'Warranty pack' }); this.kitOpen('P-98', e, {}, { kitCam: { job: 'P-1032', stage: 'Before work', section: 'Garage', shot: 'Shift code on the bundle wrapper' } }); },
pgExport: (e) => this.kitOpen('P-120', e, {}, { kitExp: 'P-1032' }),
pgRegGo: (e) => this.pgOpenSheet('PG-REG', e, { what: 'num', num: '' }),
pgRg: rgC ? { title: 'Shingle color · P-1032', label: 'Color', help: 'It prints on the warranty. The change is kept with your name and the time.' }
  : { title: 'Manufacturer registration number', label: 'Registration number', help: 'It prints on the warranty. This is recorded and cannot be edited later. A correction is a new entry.' },
pgRegNo: () => { if (this.shOffline() || !packEd || this.pgModel().reg) return; this.pgPut({ '1032.registration': { state: 'none', by: me.name, at: stamp } });
this.shToast('Registration marked not required', () => this.pgPut({ '1032.registration': false })); },
pgFuOn: !gc, pgFuDeny: gc,
pgCallLine: call && typeof call === 'object' ? 'Called · ' + call.outcome + ', ' + call.time : '', pgCallGo: (e) => this.kitReasonOpen({ title: 'Log the call to Lee Novak', label: 'How it went', confirm: 'Log the call', list: ['Answered', 'No answer', 'Left message', 'Call back requested'], offAct: 'Logging the call' }, e,
(r, t) => { const v = { dir: 'Outgoing', outcome: r === 'Other' ? t : r, note: r === 'Other' ? '' : t, time: stamp }; this.pgPut({ 'call.P-1032': v }); this.shToast('Call logged on P-1032: ' + v.outcome, () => this.pgPut({ 'call.P-1032': false })); }),
pgRevLine: rev ? (rev.result ? 'Result: ' + rev.result + ' · logged ' + rev.resultAt : 'Handed over ' + rev.at + ' by ' + String(rev.by).replace(/\.$/, '') + '. ' + fu + ' sends it from his own phone.') : '',
pgRevGo: (e) => this.pgOpenSheet('PG-REV', e, { text: rev && rev.text ? rev.text : 'Hi Lee, this is ' + fu + ' with ' + COMPANY.name + '. Thank you for having us on your roof. If you have a minute, a short review of the work would help us a lot.' }),
pgResOff: !rev || !!rev.result || offline, pgResWhy: !rev ? 'Draft and hand over the request first.' : rev.result ? '' : offline ? 'Needs a connection' : '',
pgResGo: (e) => { const r0 = this.pgModel().f['1032.review']; if (!r0 || r0.result || this.shOffline()) return;
this.kitReasonOpen({ title: 'Log the review result', label: 'What happened', confirm: 'Log the result', list: ['Left a review', 'Said not now', 'No answer'], offAct: 'Logging the result' }, e,
(r, t) => { this.pgPut({ '1032.review': Object.assign({}, r0, { result: r === 'Other' ? t : r, resultAt: stamp }) }); this.shToast('Review result logged: ' + (r === 'Other' ? t : r), null, true); }); },
pgStormOn: storm ? 'true' : 'false', pgStormLine: storm ? 'On: 3310 S Juniper Ln is in the morning storm check.' : 'Off',
pgStormGo: () => { if (this.shOffline()) return; const v = !this.pgModel().f['1032.stormWatch']; this.pgPut({ '1032.stormWatch': v });
this.shToast(v ? 'Storm watch on for 3310 S Juniper Ln' : 'Storm watch off for 3310 S Juniper Ln', () => this.pgPut({ '1032.stormWatch': !v })); },
pgCbRule: owner || gc ? 'A callback takes no quote. Its cost posts to the original job.' : 'A callback takes no quote.',
pgCbLabel: owner || gc ? 'Create a callback…' : 'Ask for a callback…', pgCbOff: !m.physical, pgCbWhy: m.physical ? '' : 'Record physical completion first. A callback starts once the work is done.',
pgCbGo: (e) => { if (this.pgModel().physical) this.pgCbOpen(e); },
pgCbAny: cbs.length > 0, pgCbs: cbs.map((id) => ({ id, t: id + ' opened, linked to P-1032', href: 'Survey2-Project.dc.html#job=' + id })),
// Four lines (delta 10.3, B15); work days are the accepted ones only (kitWorkDays; a proposed day is a separate key, D65).
pgLienUnknown: ln.unknown ? ln.math : '', pgLienKnown: !ln.unknown, pgLienFile: ln.date || '',
pgLien: ln.unknown ? [] : [['Last day of work', lastDay || 'not recorded'], ['Last material delivery', ln.mat ? ln.mat.replace(/, \d{4}$/, '') : 'not recorded'], ['Counted from', ln.used]].map((x) => ({ k: x[0], v: x[1] })),
pgWorkAdd: (e) => this.kitOpen('P-68', e, {}, { kitWork: { job: 'P-1032', fix: null } }), pgLienGo: (e) => this.kitOpen('P-70', e),
// Sheet fields
pgF: Object.assign({ note: '', when: '', said: '', text: '', num: '' }, F), pgErr: E,
pgBadA: ['photo', 'file', 'note', 'when', 'text', 'num'].reduce((o, k) => Object.assign(o, { [k]: E[k] ? 'true' : 'false' }), {}),
pgIn: ['note', 'when', 'said', 'text', 'num'].reduce((o, k) => Object.assign(o, { [k]: inF(k) }), {}),
pgStaleOn: !!st.kitStale, pgStaleReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgF: Object.assign({}, this._pgF0 || {}), pgE: {}, shDirty: false }),
pgSaveOff: offline || busy, pgSaveLabel: busy ? 'Saving…' : 'Save', pgOffLine: offline && offAct ? offAct + ' needs a connection. Nothing was saved.' : '',
pgMdName: F.name || '', pgKinds: opts(['Photo', 'File', 'Note'], 'kind', F.kind), pgKPhoto: F.kind === 'Photo', pgKFile: F.kind === 'File', pgKNote: F.kind === 'Note',
pgPhotoLabel: F.photo ? 'Retake the photo' : 'Take a photo', pgPhotoTake: () => set({ photo: true }), pgFileName: F.file || 'No file chosen',
pgFileIn: (e) => { const f0 = e && e.target && e.target.files ? e.target.files[0] : null; if (!f0) return;
const ok = /^(application\/pdf|image\/jpeg|image\/png)$/.test(f0.type) || /\.(pdf|jpe?g|png)$/i.test(f0.name);
if (!ok) { this.setState({ pgE: Object.assign({}, S().pgE, { file: 'This file type is not accepted.' }) }); return; } set({ file: f0.name }); },
pgMdSave: () => { const x = S().pgF || {}, k = x.kind;
if (!(owner || gc)) return;
if (this.pgBad({ kind: k ? '' : 'Choose the evidence.', photo: k === 'Photo' && !x.photo ? 'Take a photo first.' : '', file: k === 'File' && !x.file ? 'Choose a file.' : '', note: k === 'Note' && !String(x.note || '').trim() ? 'Write the note.' : '' })) return;
this.pgSave(() => { const c = Object.assign({}, this.pgModel().check, { [x.line]: { kind: k, file: x.file || '', note: String(x.note || '').trim(), by: me.name, init, at: stamp } });
this.pgPut({ '1032.check': c }); this.kitDone(x.name + ' marked done by ' + me.name, null, true); }); },
pgWalkWho: whoList.map((p) => ({ label: p[1], pressed: fw[p[0]] ? 'true' : 'false', pick: () => set({ who: Object.assign({}, (S().pgF || {}).who, { [p[0]]: !((S().pgF || {}).who || {})[p[0]] }) }) })),
pgWalkPhoto: () => set({ photos: (Number((S().pgF || {}).photos) || 0) + 1 }), pgWalkPhotos: F.photos ? F.photos + (F.photos === 1 ? ' photo' : ' photos') + ' · On this phone' : 'No photos yet',
pgWalkGc: gc, pgRates: opts([['1', '1', '1, poor'], ['2', '2', '2'], ['3', '3', '3'], ['4', '4', '4'], ['5', '5', '5, very good']], 'rate', F.rate),
pgWalkSave: () => { const x = S().pgF || {}, names = whoList.filter((p) => (x.who || {})[p[0]]).map((p) => p[1]);
if (this.pgBad({ who: names.length ? '' : 'Choose who was there.', when: /\d/.test(String(x.when || '')) ? '' : 'Enter when, like Sat Nov 14, 3:00 pm.' })) return;
this.pgSave(() => { const rec = { who: names, when: String(x.when).trim(), said: String(x.said || '').trim(), photos: Number(x.photos) || 0, rate: gc ? x.rate || '' : '', by: me.name, init, at: stamp }, o = { '1032.walkthrough': rec };
if (gc && x.rate) o['1032.crewRating'] = { rate: Number(x.rate), at: stamp };
this.pgPut(o); this.kitDone('Walkthrough recorded by ' + me.name.replace(/\.$/, '') + '. The checklist line is done.', null, true); }); },
pg91: { title: w91 ? 'Record paperwork completion · P-1032' : 'Record physical completion · P-1032', fact: w91 ? 'Paperwork complete' : 'Physical work complete', label: busy ? 'Recording…' : 'Record',
ev: (w91 ? ['Completion certificate stored, version ' + m.cert.length, 'Warranty stored, version ' + m.warr.length, 'Both made for contract v1']
: ['4 of 4 stages have uploaded photos (' + nUp + ')', 'No punch item is open', m.walk ? 'Walkthrough recorded ' + m.walk.at + ' by ' + m.walk.by : 'Walkthrough not recorded yet; physical completion does not wait on it']).map((t) => ({ t })) },
pg91Save: () => { const x = S().pgF || {}, mm = this.pgModel(), w = x.which === 'paperwork';
if (!(owner || (gc && !w))) return; if (w ? !(mm.cert.length && mm.warr.length) || mm.paperwork : this.pgPhysWhy(mm) || mm.physical) return;
this.pgSave(() => { const v = 'Recorded ' + NOW.short.replace(/^\w+ /, '') + ' by ' + me.name; this.pgPut({ [x.which === 'paperwork' ? '1032.paperworkRecorded' : '1032.physicalRecorded']: v });
this.kitDone((x.which === 'paperwork' ? 'Paperwork' : 'Physical work') + ' complete on P-1032. Paid status is tracked separately.', null, true); }); },
pg92: { title: (F.rep ? 'Replace the ' : 'Generate the ') + (d92 === 'certificate' ? 'completion certificate' : 'warranty') + ' · P-1032', lines: lines92.map((l) => ({ k: l[0], v: l[1] })),
sign: d92 === 'certificate' ? 'Only the Owner or an Admin signs the certificate for the company.' : '',
rep: F.rep && l92.length ? 'This stores version ' + (l92.length + 1) + '. Version ' + l92.length + ' stays on file and reads Superseded.' : '',
href: 'Document.dc.html#doc=' + d92 + '-1032&preview=1&from=Project-Closeout.dc.html', label: busy ? 'Storing…' : F.rep ? 'Store as version ' + (l92.length + 1) : 'Store this copy' },
pg92Save: () => { const x = S().pgF || {}, k = x.doc === 'warranty' ? 'warranty' : 'certificate', mm = this.pgModel(), l = k === 'warranty' ? mm.warr : mm.cert;
if (!owner || !mm.physical || (!x.rep && l.length) || (k === 'warranty' && !mm.labor)) return;
this.pgSave(() => { const d = Object.assign({ certificate: [], warranty: [] }, this.pgModel().f['1032.docs'] || {}), v = l.length + 1;
d[k] = l.concat({ v, by: me.name, at: stamp }); this.pgPut({ '1032.docs': d, ['1032.' + k + 'Stored']: v });
this.kitDone((k === 'warranty' ? 'Warranty' : 'Completion certificate') + ' stored, version ' + v + (v > 1 ? '. Version ' + (v - 1) + ' is Superseded.' : ''), null, true); }); },
pgRevLabel: busy ? 'Handing over…' : 'Hand over',
pgRevSave: () => { const x = S().pgF || {}, t = String(x.text || '').trim();
if (gc) return; if (this.pgBad({ text: !t ? 'Write the request first.' : /\$/.test(t) ? 'Take the amount out. A review request carries no money.' : '' })) return;
this.pgSave(() => { this.pgPut({ '1032.review': { text: t, by: me.name, at: NOW.time } }); this.kitDone('Review request handed over to ' + fu + '’s phone. ' + fu + ' sends it, then logs the result.', null, true); }); },
pgRegSave: () => { const x = S().pgF || {}, n = String(x.num || '').trim();
if (!packEd) return;
if (x.what === 'colour') { if (this.pgBad({ num: n ? '' : 'Enter the color.' })) return;
this.pgSave(() => { this.pgPut({ '1032.colour': { v: n, by: me.name, at: stamp } }); this.kitDone('Color saved: ' + n, null, true); }); return; }
if (this.pgBad({ num: n ? '' : 'Enter the registration number.' })) return;
this.pgSave(() => { this.pgPut({ '1032.registration': { state: 'num', num: n, by: me.name, at: stamp } }); this.kitDone('Registration number ' + n + ' saved', null, true); }); },
pgCloseFacts: [{ t: 'Physical work: ' + recWho(m.physical) }, { t: 'Paperwork: ' + recWho(m.paperwork) }, { t: 'Balance: Paid. Nothing outstanding, held or waiting.' }].concat(permitLine ? [{ t: permitLine }] : []),
pgCloseLabel: busy ? 'Closing…' : 'Close the job',
pgCloseSave: () => { const mm = this.pgModel();
if (!owner || !(mm.physical && mm.paperwork && mm.paid && mm.permitOk) || mm.closed) return;
this.pgSave(() => { const id = 'fu' + Date.now(), v = 'Closed ' + NOW.short + ', ' + NOW.time + ' by ' + me.name;
this.pgPut({ '1032.closed': v, 'step.P-1032': 'paid' });
this.setState({ kitStepOf: Object.assign({}, S().kitStepOf, { 'P-1032': 'paid' }), shTasks: [{ id, title: 'Follow Up: check in with Lee Novak, 30 days after closing', job: 'P-1032', who: fuId, due: 'Mon Dec 14', group: 'later' }].concat(S().shTasks || []) });
this.kitDone('P-1032 closed and moved to Paid. Follow-up task for ' + fu + ' on Mon Dec 14.', null, true); }); }
});
return out;
}
// PAGE:LOGIC end
}
Component.page = PAGE;

return Component;
}
