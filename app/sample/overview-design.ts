// The sample build's Project overview board (logic rewrite, 2026-12-14). The design's own logic for the pinned Survey2-Project.dc.html, relocated here from
// app/ui/legacy/Survey2-Project.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no
// legacy file for this board any more). It is hand-owned from here: the live page (app/pages/project/overview/) shares nothing with it and never imported it, and the
// sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  story, STORY_TIMES, role, person, moneyDocs, JOBS, word, own,
  customer, usd, DOCS, moneyDoc, PEOPLE, NOW, may, step,
  moneyNow, READINESS, payGate, PHOTOS, panel, contractNow, salesLanguage,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Survey2-Project.dc.html', title: 'Project Overview', nav: 'pipeline', frame: 'project', tab: 'overview', defaultJob: 'P-1039', area: null };
// PAGE end
export function sampleOverview(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's and the company's names are the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Project overview (A-Survey2-Project, passes A and B). P-1039 full; P-1041, P-1036 and P-1032 compact (2.3): hub trio, Before the next step,
// Clocks (one line once both windows ended) with the lien line, House, Activity with filter chips, Job file with funding, claim details, documents and files.
// Inner tabs Summary · Photos · History (&tab=photos|history; &stage=<slug> picks a photo stage). Role branches: Owner; General contractor;
// everyone else gets the Sales branch, with "own" true on every job for the Project manager (D17).
pageState() { return { pgEdit: false, pgEditText: '', pgDraft: '', pgAct: 'all', pgHKind: 'all', pgHWho: 'all', pgStageSel: null, pgAdded: {}, pgPhAskOn: false,
pgModelAsk: false, pgFileF: { kind: 'Permit', note: '', name: '' }, pgFileErr: '', pgFileAsk: false, pgFilesM: {}, pgClaimF: {}, pgClaimM: {} }; }
pgGo(s) {
try { const b = document.querySelector('[data-s="' + s + '"]'); if (!b) return; b.scrollIntoView({ block: 'start' }); const h = b.querySelector('h2,h3') || b; if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); } catch (e) {}
}
// The frame's track has no data-s; give it one so &s=track lands on it.
pgTrackMark() { try { const t = document.querySelector('.kit-trk-w'); if (t && !t.hasAttribute('data-s')) t.setAttribute('data-s', 'track'); } catch (e) {} }
pgMount() { this.pgTrackMark(); }
pgUpdate(p) { this.pgTrackMark(); const st = this.state || {}, u = this._pgCall;
if (u && story()['call.' + u.job] === false) { this._pgCall = null; this.kitHistDrop(u.job, u.id); this.setState({ shStory: story() }); }
 if ((p.kitHash || {}).raw !== (st.kitHash || {}).raw && st.pgStageSel !== null) this.setState({ pgStageSel: null }); }
pgReset() { this.setState({ pgEdit: false, pgAct: 'all', pgHKind: 'all', pgHWho: 'all', pgStageSel: null }); try { window.scrollTo(0, 0); const h = document.getElementById('kit-fr-h1'); if (h) h.focus(); } catch (e) {} }
pgSentAt() { const st = this.state || {}, f = Object.assign({}, story(), st.shStory || {}), v = f['1039.replySent']; return v ? (typeof v === 'string' ? v : STORY_TIMES['1039.replySent']) : ((st.shActDone || {}).d2 ? STORY_TIMES['1039.replySent'] : ''); }
pgRich(job) { return ['P-1039', 'P-1041', 'P-1036', 'P-1032'].indexOf(job) >= 0 && this.kitFrMode(PAGE.file, job).indexOf('redirect:') !== 0; }
pgFrameActs() {
const st = this.state || {}, R = role(st.shWho), job = st.kitJob || PAGE.defaultJob, j = this.kitJobOf(job) || {};
if (!this.pgRich(job)) return [];
if (R === 'gc') return [{ label: 'Message office', href: 'TeamHub.dc.html#chat=carson' }];
if (job === 'P-1039') return [{ label: 'Open agreement', href: 'Project-Agreement.dc.html#job=P-1039' },
this.pgSentAt() ? { label: 'Message customer', href: 'CustomerDrawer.dc.html#customer=pat-lindgren' } : { label: 'Message customer', go: () => this.pgGo('wait') }];
const tab = this.kitFrStepTab(this.kitStepNow(job)) || 'overview', name = (this.kitFrTabs().find((t) => t[0] === tab) || [0, 'Overview'])[1];
return [{ label: 'Open ' + name, href: this.kitFrTabHref(tab, job) }, { label: 'Message customer', href: 'CustomerDrawer.dc.html#customer=' + j.cust }];
}
pgCallLogged(job, outcome) {
const n = person((this.state || {}).shWho);
this._pgCall = { job, id: this.kitHistAdd(job, { src: 'Calls', kind: 'Customer', rec: 'Call', what: 'Call logged by ' + n.name.split(' ')[0] + (outcome ? ': ' + outcome : '') }) };
this.setState({ shStory: story() });
}
// Invoices, receipts and credit memos made in the walk (moneyDocs, not the registry's), in the DOCS shape; the Owner sees them (C2).
pgMoneyDocs(job) { return moneyDocs(job).filter((m) => !m.reg).map((m) => { const di = this.kitDocInfo(m.id); return { id: m.id, kind: m.kind, job, label: di.label, state: di.state, owner: true, stored: true }; }); }
// P-1041's sections: the registry plus story 1041.measure (add, edit, correct, retract), as Survey2-Quote pgSecs41 merges them.
// Measured = an area and a pitch that does not cross 7.00/12. A draft area stays on the row as a draft.
pgSecs41(F) {
const J = JOBS['P-1041'], ev = Array.isArray(F['1041.measure']) ? F['1041.measure'] : [], n2 = (x) => Number(x).toFixed(2), pt = (p) => (p.lo === p.hi ? n2(p.lo) : n2(p.lo) + ' to ' + n2(p.hi)) + '/12';
const out = J.sections.map((s) => Object.assign({}, s, { key: s.name.split(' ').pop().toLowerCase(), draft: s.measured ? null : s.sq, sq: s.measured ? s.sq : null }));
ev.forEach((e) => { const s = e && out.find((x) => x.key === e.key); if (e && e.t === 'add' && e.rec) out.push(Object.assign({}, e.rec));
else if (s && e.t === 'edit') Object.assign(s, e.set || {}); else if (s && e.t === 'correct') s[e.field] = e.val; else if (s && e.t === 'retract') s[e.field] = null; });
return out.map((s) => { const p = s.pitch && typeof s.pitch === 'object' ? s.pitch : null, ps = p ? pt(p) : s.pitch || null, m = s.sq != null && !!ps && (!p || p.lo === p.hi || p.hi < 7 || p.lo >= 7);
return Object.assign({}, s, { pitch: ps, measured: m, sq: s.sq != null ? s.sq : s.draft != null ? s.draft : null }); });
}
// The viewer's language on kit words that have a row (the Documents list); other text comes back as it is.
pgW(t) { return word(t, this.shLang()); }
// Files on a job (D74, D83): story files.<job number>, a list of { name, kind, note, who, whoId, when }. A state mirror keeps a write when storage is blocked.
pgFilesOf(job) { const n = job.slice(2), m = ((this.state || {}).pgFilesM || {})[job], s = story()['files.' + n]; const base = Array.isArray(m) ? m : Array.isArray(s) ? s : []; return ((JOBS[job] || {}).files || []).filter((x) => !base.some((y) => y && y.name === x.name)).concat(base); }
pgFileMay(f, job, who) {
const R = role(who), me = person(who);
if (f.kind === 'Permit') return true;
if (R === 'gc') return f.whoId === me.id;
if (f.kind === 'Supplier') return R === 'owner';
return R === 'owner' || own(job, who);
}
pgFileAdd(job, row) { const list = this.pgFilesOf(job).concat(row); story('files.' + job.slice(2), list); this.setState({ pgFilesM: Object.assign({}, (this.state || {}).pgFilesM, { [job]: list }), shStory: story() }); return list; }
// Claim details (D41, D73): story claim.<job number> = { insurer, number, deductible, payer, loss, adjuster, adjusterPhone, by, at }.
pgClaimOf(job) { const m = ((this.state || {}).pgClaimM || {})[job], s = story()['claim.' + job.slice(2)]; return m || (s && typeof s === 'object' ? s : (JOBS[job] || {}).claim || {}); }
// One event list per job, newest first, read by Activity and History. kind: Customer, Paperwork, Money, Field. pay: an amount for the Owner only.
// amt: a customer amount (Owner, Project manager, Sales on own jobs). cust: done by the customer.
pgEvents(job) {
const st = this.state || {}, J = JOBS[job] || {}, C = OWNER, NR = 'not recorded', cu = J.customer, f = Object.assign({}, story(), st.shStory || {});
const e = (when, src, who, whoId, kind, rec, what, x) => Object.assign({ when, src, who, whoId, kind, rec, what }, x || {});
let L = [];
if (job === 'P-1039') {
const A = J.agreement, pat = customer(J.cust).name.split(' and ')[0] + ' Lindgren', sent = this.pgSentAt();
L = [e('Nov 14 9:40 am', 'Inbox · email', pat, null, 'Customer', 'Message', pat + ' asked: “When can you start?”', { cust: true, toWait: !sent }),
e('Nov 14 9:36 am', 'Inbox · text', pat, null, 'Customer', 'Message', pat + ': “' + J.messages[0].text + '”', { cust: true }),
e('Nov 13', 'Rooftec · payments', C, 'carson', 'Money', 'Payment schedule', 'Payment schedule entered: ' + J.schedule.map((s) => s.name + ' ' + usd(s.amount)).join(' · ') + '. ' + J.invoiced + '.', { owner: true }),
e('Nov 13 2:20 pm', 'Rooftec · agreement', C, 'carson', 'Paperwork', 'Contract', 'Executed copy to Pat by email, ' + A.copies[0].at),
e('Nov 13 2:12 pm', 'Rooftec · agreement', NR, null, 'Paperwork', 'Contract', 'Executed copy to Sam on paper, ' + A.copies[1].at),
e('Nov 13 2:10 pm', 'Rooftec · agreement', C, 'carson', 'Paperwork', 'Agreement', 'Agreement executed; signed copy bound; cancellation notice given, two copies'),
e('Nov 13 1:55 pm', 'Rooftec · agreement', customer(J.cust).name, null, 'Paperwork', 'Agreement', 'Signed ' + A.signed, { cust: true }),
e('Nov 13 1:50 pm', 'Rooftec · agreement', 'Gabe', 'gabe', 'Paperwork', 'Agreement', 'Oral notice of cancellation given'),
e('Nov 12 4:05 pm', 'Rooftec · agreement', C, 'carson', 'Paperwork', 'Agreement', 'Agreement prepared; ownership check: ' + A.ownership),
e('Nov 11 4:18 pm', 'Inbox · email', pat, null, 'Paperwork', 'Quote v3', 'Customer wrote “We accept version 3.” Recorded as acceptance evidence', { cust: true }),
e('Nov 10 9:02 am', 'Rooftec · quote', C, 'carson', 'Paperwork', 'Quote v3', 'Quote v3 approved by Carson, price valid until ' + J.versions[0].validUntil, { amt: usd(J.versions[0].price) }),
e('Oct 24 10:30 am', 'Notes', C, 'carson', 'Field', 'Note and photos', 'Inspection notes written; 12 photos taken'),
e('Oct 24 9:00 am', 'Calendar', C, 'carson', 'Field', 'Visit', 'Inspection, booked online by the homeowner on Oct 20'),
e('Oct 20 7:52 pm', 'Website', pat, null, 'Customer', 'Lead', 'First visit from a web search, then the inspection form', { cust: true })];
if (sent) L.unshift(e('Nov 14 ' + sent, 'Inbox · email', C, 'carson', 'Customer', 'Message', 'Reply sent by Carson, ' + sent));
}
if (job === 'P-1041') {
const v1 = J.versions[0], v2 = J.versions[1], ins = J.inspection;
L = [e('Nov 13 5:40 pm', 'Rooftec · quote', NR, null, 'Paperwork', 'Quote v2', 'Quote v2 prepared: ' + v2.scope + (this.kitBlockers('P-1041').length ? '. Blocked: ' + this.kitBlockers('P-1041')[0].replace(/^Quote v2 is blocked: /, '') : '')),
e('Nov 13 5:20 pm', 'Rooftec · quote', NR, null, 'Paperwork', 'Quote v1', 'Quote v1 sent ' + v1.sent.replace(' Fri 5:20 pm', '')),
e('Nov 13 4:55 pm', 'Rooftec · quote', C, 'carson', 'Paperwork', 'Quote v1', 'Quote v1 approved by ' + v1.approvedBy + ', price valid until ' + v1.validUntil, { amt: usd(v1.price) }),
e('Nov 12 7:05 pm', 'Inbox · email', cu, null, 'Customer', 'Message', J.email.from + ': “' + J.email.text + '”', { cust: true }),
e('Nov 9 10:00 am', 'Inspection', 'Gabe', 'gabe', 'Field', 'Inspection', 'Inspection: ' + ins.slice(ins.indexOf(': ') + 2) + '; four photos'),
e('Nov 6', 'Measure', 'Gabe', 'gabe', 'Field', 'Measure', 'First visit: ' + J.sections.filter((s) => s.measured).map((s) => s.name + ' ' + s.sq.toFixed(2) + ' sq at ' + s.pitch).join(' and ') + ' measured; five photos')];
}
if (job === 'P-1036') {
const A = J.agreement, d = J.schedule[0], o = J.order, w = J.workOrder, co = J.changeOrder, pm = J.permit;
L = [e('Nov 13 5:10 pm', 'Rooftec · payments', C, 'carson', 'Money', 'Deposit', 'Deposit settled by ' + d.tender + ', ref ' + d.ref + '; receipt ' + d.receipt, { pay: usd(d.amount) }),
e('Nov 13 4:52 pm', 'Photos', 'Jaran', 'jaran', 'Field', 'Photos', '4 site photos taken; still on Jaran’s phone'),
e('Nov 13 4:40 pm', 'Rooftec · change order', co.by, 'gabe', 'Paperwork', 'Change order v' + co.v, 'Change order v' + co.v + ' prepared and sent for approval: “' + co.reason + '”'),
e('Nov 13', 'Materials', NR, null, 'Field', 'Order', 'Order acknowledged by the supplier, ref ' + o.ref),
e('Nov 12 3:02 pm', 'Production', 'Jaran', 'jaran', 'Field', 'Work order v' + w.v, 'Work order v' + w.v + ' accepted by Jaran'),
e('Nov 12 2:30 pm', 'Production', NR, null, 'Field', 'Work order v' + w.v, 'Work order v' + w.v + ' published, based on ' + w.basedOn),
e('Nov 12', 'Materials', o.by, 'jaran', 'Field', 'Order', 'Order purchased at ' + o.supplier + ', ref ' + o.ref + '; delivery ' + o.delivery),
e('Nov 12', 'Production', pm.by, 'jaran', 'Paperwork', 'Permit', 'Permit applied for, ' + pm.authority),
e('Nov 4 9:02 am', 'Rooftec · agreement', C, 'carson', 'Paperwork', 'Agreement', 'Hold released by Owner override: “' + A.overrideReason + '”'),
e('Oct 30 3:30 pm', 'Rooftec · agreement', NR, null, 'Paperwork', 'Agreement', 'Agreement executed'),
e('Oct 28', 'Rooftec · quote', cu, null, 'Paperwork', 'Quote v2', 'Quote v2 accepted', { cust: true, amt: usd(J.versions[1].price) })];
}
if (job === 'P-1032') {
const A = J.agreement, l0 = J.ledger[0], l1 = J.ledger[1], pm = J.permit, ins = pm.inspections[0], sw = J.punch[1];
L = [e('Nov 12', 'Rooftec · payments', C, 'carson', 'Money', 'Progress', 'Progress payment ' + l1.state.toLowerCase() + ', ' + l1.payer + ' ' + l1.tender + ', ref ' + l1.ref, { pay: usd(l1.amount) }),
e('Nov 12', 'Production', ins.by, 'jaran', 'Paperwork', 'Permit', 'Final inspection requested for ' + ins.day + '; result: ' + ins.result.toLowerCase()),
e('Nov 12', 'Materials', NR, null, 'Field', 'Order', J.supplier.creditNote.replace(/^3/, 'Three')),
e('Nov 11', 'Inbox · text', J.customer, null, 'Customer', 'Message', 'Lee: “' + J.messages[0].text + '”', { cust: true }),
e('Nov 11', 'Production', 'Jaran', 'jaran', 'Field', 'Work days', 'Last work day: ' + J.workDays[2].slice(J.workDays[2].indexOf('(') + 1, -1)),
e('Nov 11', 'Closeout', NR, null, 'Field', 'Punch list', 'Punch item done: ' + sw.t + ', with a photo'),
e('Nov 9', 'Production', pm.postedBy, 'jaran', 'Field', 'Permit', 'Permit card posted in the window, with a photo'),
e('Nov 9', 'Rooftec · payments', C, 'carson', 'Money', 'Invoice', 'Progress invoice stored', { owner: true }),
e('Nov 6 4:20 pm', 'Production', C, 'carson', 'Field', 'Readiness', J.readinessSigned),
e('Nov 6', 'Materials', NR, null, 'Field', 'Order', 'Everything delivered'),
e('Nov 4', 'Production', NR, null, 'Paperwork', 'Permit', 'Permit issued, No. ' + pm.number),
e('Nov 2', 'Rooftec · payments', C, 'carson', 'Money', 'Deposit', 'Deposit settled from the ' + l0.payer + ' by ' + l0.tender + ', ref ' + l0.ref, { pay: usd(l0.amount) }),
e('Oct 30 8:40 am', 'Rooftec · agreement', C, 'carson', 'Paperwork', 'Agreement', 'Hold released ' + A.holdReleased.replace(' Fri Oct 30, 8:40 am', '')),
e('Oct 30', 'Rooftec · payments', C, 'carson', 'Money', 'Invoice', 'Deposit invoice stored', { owner: true }),
e('Oct 26 11:00 am', 'Rooftec · agreement', NR, null, 'Paperwork', 'Agreement', 'Agreement executed'),
e('Oct 23', 'Rooftec · quote', J.customer, null, 'Paperwork', 'Quote v1', 'Quote v1 accepted', { cust: true, amt: usd(J.versions[0].price) })];
}
const fx = (x) => e(String(x.when || '').replace(', ', ' '), 'Files', x.who, x.whoId, x.kind === 'Supplier' ? 'Money' : 'Paperwork', 'File', 'File added: ' + x.name + ' (' + x.kind + ')', { file: x }), fv = this.pgFilesOf(job).filter((x) => this.pgFileMay(x, job, st.shWho)), fl = fv.filter((x) => !x.seed).reverse().map(fx), fs0 = fv.filter((x) => x.seed).map(fx);
const dl = DOCS.filter((d) => d.job === job).map((d) => ({ d, r: this.kitDocRec(d.id) })).concat(this.pgMoneyDocs(job).map((d) => { const m = moneyDoc(d.id) || {}; return { d, r: this.kitDocRec(d.id) || 'Stored by ' + String(m.by || 'Carson').split(' ')[0] + ', ' + (m.at || STORY_TIMES.other) }; })).filter((x) => x.r).map((x) => { const nm = x.r.replace(/^.* by (\w+), .*$/, '$1'), pid = Object.keys(PEOPLE).find((k) => PEOPLE[k].name.split(' ')[0] === nm) || null;
const tm = /, (?:Nov (\d+), )?(?:(Fri) )?(\d+:\d+ [ap]m)/.exec(x.r);
return e(tm ? 'Nov ' + (tm[1] || (tm[2] ? 13 : 14)) + ' ' + tm[3] : 'Nov 14 ' + NOW.time, 'Rooftec · documents', pid ? PEOPLE[pid].name : nm, pid, 'Paperwork', x.d.kind, x.r + ' · ' + x.d.label, { owner: !!x.d.owner, w: true }); });
const tk = (w) => { const m = /^(\w{3}) (\d+)(?: (\d+):(\d+) ([ap])m)?/.exec(String(w)); if (!m) return 0; return ((({ Oct: 10, Nov: 11 }[m[1]] || 0) * 100 + +m[2]) * 100 + (m[3] ? (+m[3] % 12) + (m[5] === 'p' ? 12 : 0) : 24)) * 100 + (m[4] ? +m[4] : 0); };
const L2 = L.slice(); dl.filter((x) => !/^Nov 14/.test(x.when)).forEach((x) => { const i = L2.findIndex((y) => tk(y.when) < tk(x.when)); L2.splice(i < 0 ? L2.length : i, 0, x); });
const top = this.kitHist(job).slice(); dl.filter((x) => /^Nov 14/.test(x.when)).forEach((x) => { const i = top.findIndex((y) => tk(y.when) < tk(x.when)); top.splice(i < 0 ? top.length : i, 0, x); });
return fl.concat(top, L2, fs0);
}
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, me = person(who), R = role(who), owner = R === 'owner', gc = R === 'gc', sb = !owner && !gc;
const job = st.kitJob || PAGE.defaultJob, J = JOBS[job] || {}, n = job.slice(2), mine = own(job, who), offline = this.shOffline(), pn = this.shPanel();
const full = job === 'P-1039', rich = this.pgRich(job), am = may(who, 'amounts'), seeAmt = am === 'do' || am === 'read' || (am === 'own' && mine);
const fa = Object.assign({}, story(), st.shStory || {}), H = st.kitHash || {}, raw = String(H.raw || ''), sm = raw.match(/(?:^|&)stage=([^&]*)/), hStage = sm ? decodeURIComponent(sm[1]) : '';
const tab = H.tab === 'photos' || H.tab === 'history' ? H.tab : hStage ? 'photos' : 'summary';
const out = { pgRich: rich, pgOther: !rich, pgShow: full && tab === 'summary', pgCompact: rich && !full && tab === 'summary', pgSum: tab === 'summary', pgTabPh: rich && tab === 'photos', pgTabHi: rich && tab === 'history', pgOwner: owner };
if (!rich) {
const j = this.kitJobOf(job) || {}, sid = this.kitStepNow(job), t2 = this.kitFrStepTab(sid) || 'overview';
const tabName = (this.kitFrTabs().find((t) => t[0] === t2) || [0, 'Overview'])[1], fact = this.kitFrFacts(job)[sid];
return Object.assign(out, { pgOtherLine: (step(sid) || { name: 'No step' }).name + (fact ? ': ' + fact : '') + '. Customer: ' + (j.customer || 'not entered') + '. The ' + tabName + ' tab holds the details of this step.',
pgOtherModel: this.kitModelOf(job).has ? 'A model is attached to this job.' : 'No model yet. A model appears here when one is attached to the job.',
pgOtherHref: this.kitFrTabHref(t2, job), pgOtherLabel: 'Open ' + tabName });
}
const base = 'Survey2-Project.dc.html#job=' + job;
out.pgTabs = [['summary', 'Summary', ''], ['photos', 'Photos', '&tab=photos'], ['history', 'History', '&tab=history']].map((t) => ({ label: t[1], href: base + t[2], cur: tab === t[0] ? 'page' : null }));
const pay = owner, word = (paid, unk) => (unk ? 'Unknown' : paid ? 'Paid' : gc ? 'Not paid' : 'Outstanding');

// ---- Hub trio (words only) and the balance word
const MN = moneyNow(job) || {}, sched = (MN.inst || []).length > 0, paidAll = MN.outstanding === 0, bal = word(paidAll, !sched); // the Payments ledger (moneyNow)
const phys = job === 'P-1032' && fa['1032.physicalRecorded'] ? 'Recorded' : 'Not recorded', papr = job === 'P-1032' && fa['1032.paperworkRecorded'] ? 'Recorded' : 'Not recorded';
const tri = (k, v, href, tabName) => ({ k, v, href, aria: k + ': ' + v + '. Open ' + tabName, go: 'Open ' + tabName, cls: 'pg-tri-v' + (v === 'Unknown' ? ' is-unk' : v === 'Paid' || v === 'Recorded' ? ' is-ok' : '') });
Object.assign(out, { pgTrio: [tri('Physical work', phys, 'Project-Closeout.dc.html#job=' + job, 'Closeout'), tri('Paperwork', papr, 'Project-Closeout.dc.html#job=' + job, 'Closeout'), tri('Balance', bal, 'Project-Payments.dc.html#job=' + job, 'Payments')],
pgBalUnk: !sched, pgBalChip: !sched && owner, pgBalChipT: !sched && !owner });

// ---- Before the next step. P-1039: five rows from the registry (6.3, READINESS); other jobs: kitBlockers. Unknown counts as blocking.
const after = (this.props || {}).clock === 'after windows', hold = fa['1039.holdReleased'] ? 'released' : after ? 'releasable' : 'held';
const ini = (p) => ({ init: PEOPLE[p].init, av: PEOPLE[p].avatar, who: PEOPLE[p].name });
let rail = [], r0 = [];
if (full) {
const R4 = READINESS[3][1], r4 = R4.slice(R4.indexOf(' · ') + 3), ck = 'unknown · Mail grace · CLK-6 · counsel', permitPart = r4.slice(r4.lastIndexOf('; ') + 2);
const holdTxt = hold === 'held' ? r4 : hold === 'releasable' ? 'hold: mail grace not set, both windows ended; ' + permitPart : 'hold released by Owner override; ' + permitPart;
const cut = holdTxt.indexOf(ck), crew = fa['1039.crew'], waste = this.kitWasteOf('P-1039'), dep = fa['1039.depositInvoiced'];
r0 = [{ id: 'windows', word: after || hold === 'released' ? 'Done' : 'Wait', block: false, text: (after || hold === 'released' ? 'Cancellation windows ended ' : 'Cancellation windows open until ') + JOBS['P-1039'].clocks.ftc.replace(/^Tue Nov 17, /, 'Tue ') + ' · no action', p: null },
{ id: 'hold', word: 'Not ready', block: true, pre: cut >= 0 ? holdTxt.slice(0, cut) : holdTxt, chip: cut >= 0, post: cut >= 0 ? holdTxt.slice(cut + ck.length) : '', p: 'carson',
href: hold === 'releasable' ? 'Project-Agreement.dc.html#job=P-1039&s=hold' : 'Project-Production.dc.html#job=P-1039&s=readiness', act: hold === 'releasable' ? 'Owner override…' : 'Open readiness', may: owner },
{ id: 'deposit', word: 'Not ready', block: true, text: READINESS[1][1].split(' · ')[1].replace(/^d/, 'D'), p: 'carson', href: 'Project-Payments.dc.html#job=P-1039&s=schedule', act: payGate('P-1039').cancelled ? 'Open Payments' : 'Create the deposit invoice', may: owner, money: true, done: !!dep },
{ id: 'crew', word: 'Not ready', block: true, text: READINESS[4][1].split(' · ')[1].replace(/^n/, 'N'), p: 'jaran', href: 'Project-Production.dc.html#job=P-1039&s=crew', act: 'Assign crew', may: owner || gc || R === 'pm', done: !!crew },
{ id: 'waste', word: 'Not ready', block: true, text: J.wasteNote, p: 'carson', href: 'Project-Materials.dc.html#job=P-1039', act: 'Enter waste', may: owner, done: !!waste }].filter((r) => !r.done);
rail = r0.filter((r) => !gc || r.id === 'crew' || r.id === 'waste');
} else {
const dropped = (t) => (job === 'P-1032' && /punch/.test(t) && fa['1032.punchDone']) || (/^Final/.test(t) && ['invoiced', 'paid'].some((k) => ((MN.inst || []).find((i) => i.name === 'Final') || {})[k]));
const tgt = (t) => /readiness/i.test(t) ? ['Project-Production.dc.html#job=' + job + '&s=readiness', 'Open readiness', J.accountable] : /change order/i.test(t) ? ['Project-Production.dc.html#job=' + job + '&s=changes', 'Open the change order', 'carson']
: /punch/i.test(t) ? ['Project-Closeout.dc.html#job=' + job + '&s=punch', 'Open the punch list', 'jaran'] : /invoic/i.test(t) ? ['Project-Payments.dc.html#job=' + job, 'Open Payments', 'carson'] : ['Survey2-Quote.dc.html#job=' + job, 'Open Quote', J.accountable];
r0 = this.kitBlockers(job).filter((t) => !dropped(t)).map((t, i) => { const g = tgt(t); return { id: 'b' + i, word: 'Not ready', block: true, text: t, p: g[2], href: g[0], act: g[1], may: true }; });
// The General contractor reads crew, readiness, materials and punch rows only (plan row "Before the next step").
rail = gc ? r0.filter((r) => /crew|readiness|material|punch/i.test(r.text)) : r0;
}
const cap = (x) => (x ? x.charAt(0).toUpperCase() + x.slice(1) : x);
const railRows = rail.map((r) => Object.assign({ pre: '', post: '', chip: false }, r, { pre: cap(r.text !== undefined ? r.text : r.pre) }, r.p ? ini(r.p) : { init: '', av: '', who: 'no one' }, {
cls: 'pg-rail-r' + (r.block ? ' is-block' : ''), wcls: 'pg-rw' + (r.block ? ' is-block' : ''), hasP: !!r.p, link: !!r.href && !!r.may, read: !!r.href && !r.may, readLabel: 'See it on ' + ((this.kitFrTabs().find((x) => x[2] === String(r.href || '').split('#')[0]) || [0, 'Overview'])[1]),
chipBtn: !!r.chip && owner, chipTxt: !!r.chip && !owner, noP: !r.p, whoLine: r.p ? ', for ' + PEOPLE[r.p].name : ', no one needs to act' }));
const nb = railRows.filter((r) => r.block).length;
Object.assign(out, { pgRail: railRows, pgRailNone: !nb, pgRailNoneText: gc && r0.some((r) => r.block) ? 'No crew or materials item is blocking the next step.' : 'Nothing is blocking the next step.', pgRailCount: nb ? (nb === 1 ? '1 thing blocks' : nb + ' things block') + ' the next step. Unknown counts as blocking.' : '' });

// ---- Clocks. P-1039 full (every role reads it; the General contractor and Sales get no buttons); the others one line.
const ln = this.kitLien(job), lienOn = job !== 'P-1041';
const lienTxt = ln.unknown ? 'Unknown: no work day and no material delivery is recorded yet. The deadline is 120 days after the last day of work or of material delivery, whichever is later, and it counts from that later date.'
: 'File before ' + ln.date + '. It counts from ' + ln.used + ', ' + (ln.used === 'the last day of work' ? ln.last : ln.mat) + ': 120 days after the last day of work or of material delivery, whichever is later (last day of work ' + (ln.last || 'not recorded') + ', last material delivery ' + (ln.mat || 'not recorded') + ').';
const clkLine = job === 'P-1036' ? 'Both windows ended ' + J.agreement.ftcEnded + '. Hold released ' + J.agreement.holdReleased + '.' : job === 'P-1032' ? 'Both windows ended ' + J.agreement.windowsEnded + '. Hold released ' + J.agreement.holdReleased + '.' : 'No agreement yet, so no clock is running.';
Object.assign(out, { pgLienOn: lienOn, pgLienText: lienTxt, pgLien: (e) => this.kitOpen('P-70', e, {}, { kitFor: job }), pgClkLine: clkLine });

// ---- House: the model (first use until a model file is attached, D19), photos, roof plan or sections
const md = this.kitModelOf(job), plist = this.kitPhotoList(PHOTOS[job] ? job : 'P-1041').map((p, i) => Object.assign({ i }, p));
Object.assign(out, { pgMNone: !md.has, pgMHas: md.has, pgMBg: md.src ? 'background:center/contain no-repeat url(' + md.src + ')' : '', pgMAria: 'Model of ' + (J.addr || job),
pgCanAttach: owner && !md.has, pgMCapOn: md.has || (owner && !md.has), pgModelAsk: !!st.pgModelAsk, pgModelAskGo: () => { if (!S().pgModelAsk) this.setState({ pgModelAsk: true }); },
pgModelAttach: (e) => { const f0 = e && e.target && e.target.files ? e.target.files[0] : null; if (!f0 || !/^image\//.test(f0.type)) return; let u = ''; try { u = URL.createObjectURL(f0); } catch (x) { return; }
this.setState({ kitModels: Object.assign({}, S().kitModels, { [job]: u }) }); this.shToast('Model file attached to ' + job + '.', () => this.setState({ kitModels: Object.assign({}, S().kitModels, { [job]: null }) })); },
pgModel: (e) => this.kitOpen('P-34', e, {}, { kitFor: job }), pgHouseH: full ? 'House: model, photos and roof plan' : 'House: model, photos and sections',
pgPhHref: base + '&tab=photos', pgToHouse: () => this.pgGo('house'), pgToWait: () => this.pgGo('wait') });
const photo = (i) => (e) => this.kitOpen('P-32', e, { i }, { kitPhotoJob: job, kitPick: false });
if (full) out.pgPhoto = { p0: photo(0), p1: photo(1), p2: photo(2), p3: photo(3), p4: photo(4) };
const pTot = plist.length;
out.pgAllLabel = 'All ' + pTot + ' photos';
out.pgHTiles = (job === 'P-1032' ? plist.slice(-3) : plist.slice(0, 5)).map((p) => ({ subject: p.subject, state: p.state, aria: 'Photo: ' + p.subject + ', ' + p.state + '. Open the photo', view: photo(p.i) }));
out.pgSecs = (job === 'P-1041' ? this.pgSecs41(fa) : J.sections || []).map((s) => ({ t: s.name + (s.sq ? ', ' + s.sq.toFixed(2) + ' sq' : '') + (s.pitch ? ' at ' + s.pitch : ''), href: 'Project-Measure.dc.html#job=' + job + '&s=sections', lock: s.measured, draft: !s.measured, note: s.measured ? '' : s.note || '' }));

// ---- Activity (K2 panel states) with filter chips: Money for the Owner only; the General contractor reads Field rows only
const ev = this.pgEvents(job), seeEv = (x) => (!x.pay && !x.owner || owner) && (x.kind !== 'Money' || owner);
const kinds = gc ? ['Field'] : ['Customer', 'Paperwork'].concat(owner ? ['Money'] : [], ['Field']), act = gc ? 'Field' : kinds.indexOf(st.pgAct) >= 0 ? st.pgAct : 'all';
const what = (x) => x.what + (x.pay && owner ? ' · ' + x.pay : x.amt && seeAmt ? ' · ' + x.amt : '');
const feed = ev.filter(seeEv).filter((x) => act === 'all' || x.kind === act).map((x) => ({ when: x.when, src: x.src, what: x.w ? this.pgW(what(x)) : what(x), toWait: !!x.toWait && !gc }));
Object.assign(out, { pgActChips: gc ? [] : [{ k: 'all', label: 'All' }].concat(kinds.map((k) => ({ k, label: k }))).map((c) => ({ label: c.label, on: act === c.k ? 'true' : 'false', pick: () => this.setState({ pgAct: c.k }) })),
pgChipsOn: !gc, pgGcScope: gc, pgFeed: feed, pgFeedNone: !feed.length, pgFeedNoneText: 'No ' + (act === 'all' ? '' : act.toLowerCase() + ' ') + 'activity on this job yet.',
pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgAsOf: pn.offline, pgRetry: pn.retry,
pgFirstText: (panel('Activity feed (Overview)') || {}).first || 'Nothing has happened on this job yet.',
pgCanCall: may(who, 'leads') === 'do', pgCall: (e) => this.kitOpen('P-17', e, {}, { kitFor: job }),
pgWaitLink: gc ? '' : owner ? 'Draft reply is waiting for your OK, at the top' : 'Draft reply is waiting for Carson’s OK, at the top' });

// ---- History: read only. Owner everything; Sales branch own actions and customer events; General contractor his own actions. No amount but the Owner's.
const hv = ev.filter(seeEv).filter((x) => owner || (gc ? x.whoId === me.id : x.whoId === me.id || x.cust));
const hk = ['Customer', 'Paperwork', 'Money', 'Field'].filter((k) => hv.some((x) => x.kind === k)), hKind = hk.indexOf(st.pgHKind) >= 0 ? st.pgHKind : 'all';
const hw = hv.map((x) => x.who).filter((v, i, a) => a.indexOf(v) === i && v !== 'not recorded'), hWho = hw.indexOf(st.pgHWho) >= 0 ? st.pgHWho : 'all';
const hRows = hv.filter((x) => (hKind === 'all' || x.kind === hKind) && (hWho === 'all' || x.who === hWho)).map((x) => ({ when: x.when, who: x.who, what: what(x), rec: x.rec }));
Object.assign(out, { pgHRows: hRows, pgHiSome: hRows.length > 0, pgHiNone: !hRows.length, pgHiNoneText: !hv.length ? (gc ? 'None of your actions are recorded on this job yet.' : 'Nothing on this job is yours to see here yet.') : 'Nothing matches these filters.',
pgHiScope: owner ? 'Every recorded action on ' + job + ', newest first. History is read only: nothing here can be edited or deleted.' : gc ? 'Your own actions on ' + job + ', newest first. History is read only.' : 'Your own actions and the customer’s, newest first. History is read only.',
pgHKinds: [{ k: 'all', label: 'All kinds' }].concat(hk.map((k) => ({ k, label: k }))).map((c) => ({ label: c.label, on: hKind === c.k ? 'true' : 'false', pick: () => this.setState({ pgHKind: c.k }) })),
pgHWhos: [{ v: 'all', label: 'Everyone' }].concat(hw.map((v) => ({ v, label: v }))), pgHWho: hWho, pgHWhoIn: (e) => this.setState({ pgHWho: e && e.target ? e.target.value : 'all' }),
pgCanExport: owner, pgExport: (e) => this.kitOpen('EXP', e, {}, { kitFor: job }) });

// ---- Photos tab: grouped by stage, K9 tiles; full on a job assigned to the General contractor, read only on any other
const stages = ['Inspection'].concat(job === 'P-1041' ? ['First visit'] : [], job === 'P-1036' ? ['Site'] : [], ['Before work', 'Decking and repairs', 'Underlayment and flashing', 'Finished roof and cleanup']);
let tiles = plist.map((p) => ({ subject: p.subject, stage: p.stage, state: p.state, by: p.by, when: p.when, btn: true, i: p.i }));
tiles = tiles.concat(((st.pgAdded || {})[job] || []).map((a) => ({ subject: a.subject, stage: a.stage, state: 'Uploaded', btn: false, long: 'Added by ' + a.by + ', ' + a.when })));
const slug = (s) => s.toLowerCase().replace(/[^a-z]+/g, '-'), selRaw = st.pgStageSel !== null && st.pgStageSel !== undefined ? st.pgStageSel : hStage ? (stages.find((s) => slug(s) === hStage) || 'all') : 'all';
const sel = selRaw === 'all' || stages.indexOf(selRaw) >= 0 ? selRaw : 'all';
const TS = (s) => (/phone/.test(s) ? ['kit-tile is-phone', 'kitg-phone'] : ['kit-tile is-uploaded', 'kitg-cloud']);
const mkT = (t) => { const ph = /phone/.test(t.state), since = ph ? (job === 'P-1039' ? 'Oct 24' : t.when) : '';
return { subject: t.subject, word: t.state, icon: TS(t.state)[1], cls: TS(t.state)[0], btn: !!t.btn, flat: !t.btn, view: t.btn ? photo(t.i) : () => {},
long: t.long || (ph ? t.state + ' since ' + since + '. It uploads when that phone has signal.' : ''), aria: 'Photo: ' + t.subject + '. ' + t.state + '. Open the photo' }; };
const gcFull = !gc || J.crew === me.id, canAddPh = gcFull && !offline;
const upN = tiles.filter((t) => !/phone/.test(t.state)).length, onPh = tiles.length - upN;
const addStage = sel === 'all' ? stages[0] : sel;
Object.assign(out, { pgStChips: [{ k: 'all', label: 'All stages · ' + tiles.length }].concat(stages.map((s) => ({ k: s, label: s + ' · ' + tiles.filter((t) => t.stage === s).length }))).map((c) => ({ label: c.label, on: sel === c.k ? 'true' : 'false', pick: () => this.setState({ pgStageSel: c.k }) })),
pgStages: stages.filter((s) => sel === 'all' || s === sel).map((s, gi) => { const ts = tiles.filter((t) => t.stage === s).map(mkT);
return { name: s, n: String(ts.length), hid: 'pg-stg-' + slug(s), tiles: ts, empty: !ts.length, emptyText: /^(Inspection|First visit|Site)$/.test(s) ? 'No photos yet.' : 'No photos yet. Closeout needs at least one uploaded photo of this stage.' }; }),
pgPhSum: tiles.length + (tiles.length === 1 ? ' photo' : ' photos') + ' on ' + job + ': ' + upN + ' uploaded' + (onPh ? ' · ' + onPh + ' still on a phone, saved there until it has signal' : '') + '.',
pgPhCanAdd: canAddPh, pgPhOffline: gcFull && offline, pgPhRO: !gcFull, pgPhROText: 'Read only: this job is not assigned to you.',
pgPhAskOn: !!st.pgPhAskOn && canAddPh, pgPhAskText: 'Choose one or more photos. They go into ' + addStage + (sel === 'all' ? '; pick a stage above to file them elsewhere.' : '.'),
pgPhAsk: () => { if (!S().pgPhAskOn) this.setState({ pgPhAskOn: true }); },
pgPhAdd: (e) => { const fs = e && e.target && e.target.files ? Array.from(e.target.files).filter((f) => /^image\//.test(f.type)) : []; if (!fs.length || this.shOffline()) return;
const was = Object.assign({}, S().pgAdded), add = fs.map((f) => ({ subject: f.name.replace(/\.[^.]+$/, ''), stage: addStage, by: me.name, when: 'Nov 14, ' + NOW.time }));
this.setState({ pgAdded: Object.assign({}, was, { [job]: ((was[job]) || []).concat(add) }), pgPhAskOn: false });
this.shToast((add.length === 1 ? '1 photo' : add.length + ' photos') + ' added to ' + addStage + '.', () => this.setState({ pgAdded: was })); } });

// ---- Job file: values link to their source; documents open the send sheet (P-31, delta 10.2, D62); funding and claim details (D41, D73); files (D74)
const v = (J.versions || []).filter((x) => x.state === 'accepted').pop(), vTxt = v ? 'Quote v' + v.v + ', accepted ' + String(v.accepted).replace(/^by email /, '').replace(/, \d.*$/, '') : 'none yet', qHref = 'Survey2-Quote.dc.html#job=' + job;
const exec = (J.agreement || {}).executed, cHref = 'Document.dc.html#doc=contract-' + n;
const crew = J.crew ? PEOPLE[J.crew].name : 'Not assigned', crewHref = 'Project-Production.dc.html#job=' + job + '&s=crew', prod = 'Architectural shingle' + (J.colour ? ', ' + J.colour : '');
const ap41 = fa['1041.approved'] && typeof fa['1041.approved'] === 'object' ? fa['1041.approved'] : null, b41 = job === 'P-1041' ? this.kitBl41() : null, apV = ap41 ? ap41.v || 2 : b41 && b41.approved ? 2 : 0;
const quoteRow = job === 'P-1041' ? ['Quote', 'v1 ' + (seeAmt ? usd(J.versions[0].price) + ', ' : '') + 'superseded · ' + (apV ? 'v' + apV + ' approved' + (seeAmt && ap41 ? ', ' + usd(ap41.price) : '') : b41.garage && b41.addOn ? 'v2 draft, waits for approval' : 'v2 draft, total unknown'), qHref] : null;
const cNow = contractNow(job), cDelta = cNow.amount === null || typeof J.contract !== 'number' ? null : Math.round((cNow.amount - J.contract) * 100) / 100;
const contractRow = J.contract && exec ? ['Contract', seeAmt ? usd(cNow.amount) : 'executed ' + exec.replace(/, \d.*$/, ''), seeAmt ? cHref : ''] : ['Contract', 'none yet', ''];
const coRow = J.changeOrder ? ['Change order', 'v' + J.changeOrder.v + ' ' + J.changeOrder.state + (seeAmt ? ', ' + (J.changeOrder.change > 0 ? '+' : '') + usd(J.changeOrder.change) : ''), 'Project-Production.dc.html#job=' + job + '&s=changes'] : null;
const relA = (MN.inst || []).filter((i) => i.released && !i.paid).reduce((s, i) => s + (i.asks || 0), 0), pndA = Math.max(0, Math.round(((MN.pending || 0) - relA) * 100) / 100);
const coll = !sched ? 'no payment schedule yet' : MN.collected === 0 ? 'nothing collected yet'
: usd(MN.collected) + ' collected · ' + (MN.held > 0 ? usd(MN.held) + ' held by the mortgage company · ' : '') + (relA > 0 ? usd(relA) + ' released, not yet settled · ' : '') + (pndA > 0 ? usd(pndA) + ' not yet cleared · ' : '') + usd(MN.outstanding) + ' outstanding';
const sqN = (J.squares || J.measuredTotal || 0) + ((b41 && b41.garageSq) || 0), sqRow = ['Measured', sqN ? sqN.toFixed(2) + ' billable squares' + (J.squares ? ', all measured' : ' measured so far') : 'nothing measured', 'Project-Measure.dc.html#job=' + job + '&s=sections'];
let file;
if (gc) file = [v ? ['Accepted version', vTxt, qHref] : ['Quote', 'no accepted version yet', qHref], sqRow, ['Collected', bal, 'Project-Payments.dc.html#job=' + job], ['Product line', prod, 'Pricebook.dc.html#sku=shingle'], ['Crew', crew, crewHref]];
else if (sb) file = [quoteRow || contractRow, quoteRow ? null : ['Accepted version', vTxt, qHref], coRow, sqRow, ['Balance', bal, 'Project-Payments.dc.html#job=' + job]];
else file = [quoteRow || contractRow, quoteRow ? null : ['Accepted version', vTxt, qHref], coRow, sqRow, job === 'P-1039' ? ['Signers', '2 of 2 signed', 'Project-Agreement.dc.html#job=P-1039&s=signers'] : null,
sched ? ['Installments', (MN.inst || []).length + ', entered for this job, sum to contract', 'Project-Payments.dc.html#job=' + job + '&s=schedule'] : null, ['Collected', coll, 'Project-Payments.dc.html#job=' + job + '&s=ledger'],
['Product line', prod, 'Pricebook.dc.html#sku=shingle'], ['Crew', crew, crewHref]];
file.push(['Sales language', salesLanguage(job), !gc && (owner || mine) && ['P-1041', 'P-1036', 'P-1039'].indexOf(job) >= 0 ? 'Project-Lead.dc.html#job=' + job + '&tab=lead' : '']);
out.pgFile = file.filter(Boolean).map((r) => ({ k: r[0], v: r[1], href: r[2], plain: !r[2] }));
out.pgDepChip = owner && full;
// Funding line: no amount, so every role reads it; the General contractor reads only the word (D41).
const ins = J.funding === 'insurance', claimMay = ins && !gc && (owner || mine);
out.pgFund = ins && !gc && J.fundingLine ? J.fundingLine : 'Funding: ' + (J.funding || 'not chosen');
const cl = this.pgClaimOf(job), ne = (x) => (x && String(x).trim() ? String(x).trim() : 'not entered');
const papers = this.pgFilesOf(job).filter((f) => f.kind === 'Insurance');
out.pgClaimOn = claimMay; out.pgClaimSum = 'Insurer ' + ne(cl.insurer) + ' · claim ' + ne(cl.number) + ' · ' + papers.length + (papers.length === 1 ? ' paper' : ' papers');
out.pgClaimX = st.shPop === 'PG-CLAIM' ? 'true' : 'false';
const CF = Object.assign({}, st.pgClaimF || {});
const cField = (k, label, hint) => ({ k, id: 'pg-cl-' + k, label, hint: hint || '', val: CF[k] !== undefined ? CF[k] : (cl[k] || ''), inp: (e) => this.setState({ pgClaimF: Object.assign({}, S().pgClaimF, { [k]: e && e.target ? e.target.value : '' }), shDirty: true }) });
Object.assign(out, { pgClaimFields: [cField('insurer', 'Insurer'), cField('number', 'Claim number'), cField('deductible', 'Deductible, as the customer gave it'), cField('loss', 'Date of loss', 'Like Oct 9, 2026'), cField('adjuster', 'Adjuster’s name'), cField('adjusterPhone', 'Adjuster’s phone')],
pgClaimPayer: CF.payer !== undefined ? CF.payer : (cl.payer || ''), pgClaimPayers: [{ v: '', label: 'not entered' }, { v: 'the insurer', label: 'The insurer' }, { v: 'the homeowner', label: 'The homeowner' }, { v: 'the mortgage company', label: 'The mortgage company' }],
pgClaimPayerIn: (e) => this.setState({ pgClaimF: Object.assign({}, S().pgClaimF, { payer: e && e.target ? e.target.value : '' }), shDirty: true }),
pgClaimView: [['Insurer', cl.insurer], ['Claim number', cl.number], ['Deductible, as the customer gave it', cl.deductible], ['Who pays', cl.payer], ['Date of loss', cl.loss], ['Adjuster’s name', cl.adjuster], ['Adjuster’s phone', cl.adjusterPhone]].map((r) => ({ k: r[0], v: ne(r[1]) })),
pgPapers: papers.map((f) => ({ name: f.name, line: f.who + ', ' + f.when })), pgPapersNone: !papers.length,
pgClaimOff: offline, pgClaimOffLine: offline, pgPaperOn: !offline,
pgClaimOpen: (e) => { this.shOpen('PG-CLAIM', e.currentTarget, { pgClaimF: {}, pgPaperAsk: false }); },
pgClaimSave: () => { if (this.shOffline()) return; const f = Object.assign({}, this.pgClaimOf(job), S().pgClaimF || {}, { by: me.name, at: 'Nov 14, ' + NOW.time });
story('claim.' + n, f); this.setState({ pgClaimM: Object.assign({}, S().pgClaimM, { [job]: f }), pgClaimF: {}, shStory: story(), shDirty: false }, () => this.shClose(true)); this.shToast('Claim details saved for ' + job, null, true); },
pgPaperAsk: !!st.pgPaperAsk, pgPaperAskGo: () => { if (!S().pgPaperAsk) this.setState({ pgPaperAsk: true }); },
pgPaperAdd: (e) => { const f0 = e && e.target && e.target.files ? e.target.files[0] : null; if (!f0 || this.shOffline()) return;
this.pgFileAdd(job, { name: f0.name, kind: 'Insurance', note: '', who: me.name, whoId: me.id, when: 'Nov 14, ' + NOW.time }); this.setState({ pgPaperAsk: false }); this.shToast('Paper added: ' + f0.name, null, true); } });
// Documents of this job that the viewer may open, each with its record line and, for the roles in 10.2, "Send…" (P-31).
const kindQ = (d) => /^(Quote|Contract|Notice of cancellation)$/.test(d.kind), gcKinds = /^(Pick list|Work order|Inspection report|Completion certificate|Warranty)$/;
const mdx = moneyDocs(job), docs = DOCS.filter((d) => d.job === job && !(d.kind === 'Credit memo' && !d.stored && mdx.some((m) => !m.reg && m.kind === 'Credit memo' && m.of === 'invoice-' + n + '-' + d.id.split('-')[2]))).concat(owner ? this.pgMoneyDocs(job) : []).filter((d) => (owner ? true : gc ? gcKinds.test(d.kind) : mine && !d.owner && !/^(Invoice|Receipt|Credit memo)$/.test(d.kind)));
const execRec = job === 'P-1039' ? 'Executed copies: ' + J.agreement.copies.map((c) => c.to + ' by ' + c.how + ', ' + c.at).join(' · ') : '';
out.pgSendL = this.pgW('Send…');
out.pgDocs = docs.map((d) => { const di = this.kitDocInfo(d.id), rec = this.kitDocRec(d.id) || (d.id === 'contract-1039' ? execRec : ''), canSend = di.stored && !/internal|superseded/.test(d.label + ' ' + di.state) && /^(Quote|Contract|Notice of cancellation|Change order|Invoice|Receipt|Credit memo|Completion certificate|Warranty)$/.test(d.kind) && (owner || (!gc && kindQ(d) && mine));
return { label: this.pgW(d.label.replace(', ' + job, '')), href: 'Document.dc.html#doc=' + d.id, state: this.pgW(di.state), rec: this.pgW(rec), hasRec: !!rec, send: canSend, sendAria: 'Send ' + d.label.replace(', ' + job, '') + ' to the customer',
go: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: d.id } }) }; });
out.pgDocsNone = !docs.length; out.pgDocsNoneText = gc ? 'The customer documents on this job stay with the office.' : sb && !mine ? 'This is not your job. Its documents stay with the person it belongs to and the office.' : 'No document on this job yet.';
// Files (D74): add on the jobs you work on; a file a person may not open is not listed.
const fl = this.pgFilesOf(job).filter((f) => this.pgFileMay(f, job, who));
const FF = Object.assign({ kind: 'Permit', note: '', name: '' }, st.pgFileF || {});
const opens = { Permit: 'Everyone who can open this job can open it.', Insurance: 'The Owner, an Admin, the Project manager and Sales on their own jobs can open it. The General contractor cannot.', Supplier: 'Only the Owner and an Admin can open it.', Other: 'The Owner, an Admin, the Project manager and Sales on their own jobs can open it.' }[FF.kind];
Object.assign(out, { pgFiles: fl.slice().reverse().map((f) => ({ name: f.name, line: f.kind + ' · added by ' + f.who + ', ' + f.when, note: f.note || '' })), pgFilesNone: !fl.length,
pgCanFile: owner || gc || mine, pgFileX: st.shPop === 'PG-FILE' ? 'true' : 'false', pgFF: FF, pgFileOpens: opens, pgFileErr: st.pgFileErr || '', pgFileAskOn: !!st.pgFileAsk,
pgFileKinds: ['Permit', 'Insurance', 'Supplier', 'Other'].map((k) => ({ v: k })), pgFileOff: offline, pgFileJob: 'Add a file to ' + job,
pgFileOpen: (e) => this.shOpen('PG-FILE', e.currentTarget, { pgFileF: { kind: 'Permit', note: '', name: '' }, pgFileErr: '', pgFileAsk: false }),
pgFileAskGo: () => { if (!S().pgFileAsk) this.setState({ pgFileAsk: true }); },
pgFilePick: (e) => { const f0 = e && e.target && e.target.files ? e.target.files[0] : null; this.setState({ pgFileF: Object.assign({}, S().pgFileF, { name: f0 ? f0.name : '' }), pgFileErr: '', shDirty: true }); },
pgFileKind: (e) => this.setState({ pgFileF: Object.assign({}, S().pgFileF, { kind: e && e.target ? e.target.value : 'Permit' }), shDirty: true }),
pgFileNote: (e) => this.setState({ pgFileF: Object.assign({}, S().pgFileF, { note: e && e.target ? e.target.value : '' }), shDirty: true }),
pgFileSave: () => { const f = Object.assign({ kind: 'Permit', note: '', name: '' }, S().pgFileF || {}); if (this.shOffline()) return;
if (!f.name) { this.setState({ pgFileErr: 'Choose a file first.' }); return; }
this.pgFileAdd(job, { name: f.name, kind: f.kind, note: String(f.note || '').trim().slice(0, 120), who: me.name, whoId: me.id, when: 'Nov 14, ' + NOW.time });
this.setState({ shDirty: false }, () => this.shClose(true)); this.shToast(f.kind + ' file added to ' + job + ': ' + f.name, null, true); } });
if (!full) return out;

// ================= P-1039 only: track, Waiting on you, the full clocks
const fr = this.kitFrVals(st, who, person(who), offline), tbase = 'Survey2-Project.dc.html#job=P-1039&s=activity';
const cx39 = !!fa['1039.cancelled']; // cancelled: materials blocked for good; Lost & Dead keeps the kit's word, fact and link
out.kitFrTrack = (fr.kitFrTrack || []).map((s) => {
const o = Object.assign({}, s);
if (s.sid === 'opportunity-leads' || s.sid === 'leads') o.href = tbase;
if (s.sid === 'materials') { if (cx39) o.word = 'Blocked'; else { o.word = hold === 'released' ? 'Next' : 'Held'; o.fact = hold === 'held' ? 'release unknown' : hold === 'releasable' ? 'mail grace not set' : 'ready to order'; } }
if (s.sid === 'paid') o.fact = pay ? (MN.collected > 0 ? usd(MN.collected) + ' collected of ' + usd(MN.contract) : 'nothing collected yet of ' + usd(J.contract)) : '';
if (s.sid === 'follow-up') o.href = 'Project-Closeout.dc.html#job=P-1039&s=warranty';
if (s.sid === 'lost-dead' && !cx39) { o.fact = 'cancel on the Agreement tab'; o.href = 'Project-Agreement.dc.html#job=P-1039&s=cancel'; o.link = !gc; o.text = gc; if (gc) o.fact = 'only if lost'; }
o.aria = s.name + ': ' + o.word + (o.fact ? ', ' + o.fact : '') + (o.link ? '. Open its tab' : '');
return o;
});
const frac = after ? (120 + 5 / 60) / 144 : 0.2375;
const sentAt = this.pgSentAt(), sent = !!sentAt, d1 = !!(st.shActDone || {}).d1, left = (d1 ? 0 : 1) + (sent ? 0 : 1);
const draft = st.pgDraft || J.replyDraft.text, consent = J.consent.pat.email === 'yes', editing = !!st.pgEdit;
const canEdit = owner || (sb && mine), text = String(st.pgEditText || '');
// After both windows P-59 has no refund line (the windows have ended).
const lane = (k) => (e) => this.kitClockOpen(k, e, 'P-1039', after ? Object.assign({ start: J.agreement.executed }, J.clocks, { refundIfCancelledToday: '' }) : null);
return Object.assign(out, {
pgNowLine: after ? 'Wednesday, November 18 · 12:05 am Central' : NOW.line,
// The drawn sample job's own text, as holes so the live page holds none of it (A28 P2): each returns exactly the design's old text.
pgThumbAria: 'House at 2207 W Kestrel Ct: photos and roof plan, jump to the house section', pgThumbText: 'House: 12 photos, roof plan',
pgAskText: 'Pat Lindgren asked: “Signed the agreement yesterday. When can you start?”', pgReplyLabel: 'Reply to Pat Lindgren',
pgStreet: 'W Kestrel Ct', pgStillLine: (left === 1 ? '1 draft' : left + ' drafts') + ' still waiting: Morgan Tate’s question about the garage price, P-1041.',
pgOrderHref: 'Project-Materials.dc.html#job=P-1039', pgOvrHref: 'Project-Agreement.dc.html#job=P-1039&s=hold',
pgMainHref: 'Project-Measure.dc.html#job=P-1039&s=sections', pgGarHref: 'Project-Measure.dc.html#job=P-1039&s=sections',
pgMainAria: 'Main house, 14.60 squares at 6.00 over 12, measured and locked. Open it on the Measure tab', pgGarAria: 'Garage, 8.20 squares at 4.00 over 12, measured and locked. Open it on the Measure tab',
// Waiting on you: the Owner sends; Sales and the Project manager edit their own draft and send it to Carson; the General contractor reads it.
pgWaitOn: !gc, pgWaitH: owner ? 'Waiting on you' : 'Waiting on Carson', pgDraftOpen: !sent, pgSent: sent, pgSentAt: sentAt, pgDraftText: draft, pgShowText: !editing, pgEditing: editing,
pgDraftsLeft: left === 1 ? '1 draft' : left + ' drafts',
pgCanSend: owner, pgCanEdit: canEdit, pgEditX: editing ? 'true' : 'false', pgOffline: offline,
pgSendOff: !consent || editing, pgSendWhy: !consent ? 'No email consent on record for Pat.' : owner && editing ? 'Save or cancel your edit first.' : owner ? 'Nothing goes out until you send it from your own mailbox.' : 'Carson reviews every reply before it goes out.',
pgSend: (e) => { if (!consent || S().pgEdit) return; this.kitHandOff(Object.assign(this.kitPatReply(), { channel: 'Email from my mailbox', body: S().pgDraft || J.replyDraft.text }), e && e.currentTarget); },
pgEdit: () => { if (S().pgEdit) { this.setState({ pgEdit: false }); return; } this.setState({ pgEdit: true, pgEditText: S().pgDraft || J.replyDraft.text, kitStale: false }); setTimeout(() => { try { const t = document.getElementById('pg-draft-in'); if (t) t.focus(); } catch (x) {} }, 0); },
pgEditText: text, pgEditIn: (e) => this.setState({ pgEditText: e && e.target ? e.target.value : '' }),
pgSaveOff: offline || !text.trim(), pgSaveEmpty: !offline && !text.trim(), pgSaveLabel: owner ? 'Save draft' : 'Send to Carson',
pgEditSave: () => {
const t = String(S().pgEditText || '').trim(); if (!t || this.shOffline()) return;
this.kitSave(() => { const prev = S().pgDraft; this.setState({ pgDraft: t, pgEdit: false, kitStale: false });
this.shToast(owner ? 'Draft saved' : 'Sent to Carson for review', () => this.setState({ pgDraft: prev })); });
},
pgEditCancel: () => this.setState({ pgEdit: false, kitStale: false }),
pgReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgEditText: S().pgDraft || J.replyDraft.text }),
// Clocks: every role reads them; only the Owner gets Order materials and the override.
pgNowFrac: String(frac), pgNowTag: after ? 'Now · Wed 12:05 am' : 'Now · Sat 10:12 am',
pgDays: ['Fri 13', 'Sat 14', 'Sun 15', 'Mon 16', 'Tue 17', 'Wed 18'].map((d, i) => ({ label: d, cls: i === (after ? 5 : 1) ? 'is-today' : '' })),
pgWinCls: after ? 'pg-done' : 'pg-leg', pgSdText: (after ? 'ended' : 'ends') + ' Mon 2:10 pm', pgFtcText: (after ? 'ended' : 'ends') + ' Tue 11:59 pm',
pgHeld: hold === 'held', pgReleasable: hold === 'releasable', pgReleased: hold === 'released',
pgDiaCls: 'pg-dia' + (hold !== 'held' ? ' is-open' : ''), pgOvrText: hold === 'released' ? 'used, the hold is released' : after ? 'open since Wed 12:00 am' : 'opens Wed 12:00 am',
pgLane: { sd: 'SD right to cancel: ' + (after ? 'ended' : 'ends') + ' Mon Nov 16, 2:10 pm, 72 elapsed hours. Open how it is counted',
ftc: 'FTC cooling-off: ' + (after ? 'ended' : 'ends') + ' Tue Nov 17, 11:59 pm; Saturday counts, Sunday does not. Open how it is counted',
hold: 'Order hold: ' + (hold === 'held' ? 'at least to Tue Nov 17, 11:59 pm, release unknown until mail grace is set' : hold === 'releasable' ? 'held, mail grace not set; the Owner override may release it' : 'released by Owner override') + '. Open how it is counted',
override: 'Owner override: ' + (after ? 'open since' : 'opens') + ' Wed Nov 18, 12:00 am. Open how it is counted' },
pgClock: { sd: lane('sd'), ftc: lane('ftc'), hold: lane('hold'), override: lane('override') },
pgOrderHeld: owner && hold !== 'released', pgOrderGo: owner && hold === 'released', pgOvrWait: owner && hold === 'held', pgOvrGo: owner && hold === 'releasable',
pgGcHoldOn: gc, pgGcHold: hold === 'released' ? 'Released. Materials can be ordered.' : 'Held until the paperwork clears.',
pgHoldX: st.shPop === 'PG-HOLD' ? 'true' : 'false', pgHoldWhy: (e) => this.shToggle('PG-HOLD', e),
pgHoldLine: hold === 'held' ? 'held until the later window ends plus mail grace' : hold === 'releasable' ? 'held: mail grace not set. Both windows have ended.' : 'released by Owner override. Materials can be ordered.',
pgHoldLineOn: !gc, pgChipLink: owner && hold !== 'released', pgChipText: !owner && hold !== 'released',
pgOvrLineOn: owner, pgOvrLine: hold === 'held' ? 'opens after both windows end, Wed 12:00 am. The form is on the Agreement tab; it records your reason and needs every signer’s acknowledgment.' : hold === 'releasable' ? 'open since Wed 12:00 am. The form is on the Agreement tab; it records your reason.' : 'used. The hold is released.',
pgHoldReasons: (hold === 'held' ? ['Both cancellation windows are still running: SD until Mon Nov 16, 2:10 pm and FTC until Tue Nov 17, 11:59 pm.', 'After that the hold lasts the mail grace (CLK-6), which counsel has not set. Until it is set, the hold has no release time.', 'Once both windows end, only an Owner override releases it. That opens Wed Nov 18, 12:00 am.']
: ['Both cancellation windows have ended.', 'Mail grace (CLK-6) is not set, so the hold has no release time of its own.', 'The Owner override on the Agreement tab can release it now, with your written reason.']).map((t) => ({ t }))
});
}
// PAGE:LOGIC end
}
Component.page = PAGE;

return Component;
}
