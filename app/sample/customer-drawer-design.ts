// The sample build's Customer panel board (logic move, 2026-12-14). The design's own logic for the pinned CustomerDrawer.dc.html, relocated here from
// app/ui/legacy/CustomerDrawer.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  step, OPEN_JOBS, customer, JOBS, may, story, CUSTOMERS, role,
  own, person, PEOPLE, MESSAGES, STORY_TIMES, word, PANEL_WORDS, JOB_ORDER,
  gone, PHOTOS,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'CustomerDrawer.dc.html', title: 'Customer panel', nav: 'teamhub', frame: null, tab: null, defaultJob: null, area: 'customers' };
// PAGE end

export function sampleCustomerDrawer(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's name is the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Customer panel on any page. The page behind is a still of the Pipeline list and is inert. The panel is the PANEL:CUSTOMER block,
// copied whole from TeamHub-Customers.dc.html. #customer=<id> picks the customer (default Pat Lindgren); Close goes back.
pageState() { return Object.assign({ pgSwQ: '' }, this.cpState()); }
// Every customer the viewer may open, the five with a thread first.
pgSwList() { const T = this.cpThreads(), v = this.cpVisible(); return v.filter((c) => T[c.id]).concat(v.filter((c) => !T[c.id])); }
pgFromLink() { try { const r = document.referrer; if (!r) return false; const u = new URL(r); return u.origin === location.origin && u.pathname.split('/').pop() !== PAGE.file; } catch (e) { return false; } }
// Back to where the visit came from; with no page to go back to, the Pipeline (the link's own href, or set here for Esc and the scrim).
pgClose(e) {
if (this.pgFromLink()) { if (e && e.preventDefault) e.preventDefault(); try { history.back(); } catch (x) {} return; }
if (e && e.currentTarget && e.currentTarget.tagName === 'A') return;
try { location.href = 'Pipeline.dc.html'; } catch (x) {}
}
pgPick(id) {
this.shClose(true);
this.setState({ cpCust: id, cpEdit: '', pgSwQ: '' });
this.cpSeen(id);
try { history.replaceState(null, '', '#customer=' + id); } catch (e) {}
}
pageVals() {
const st = this.state || {}, talk = this.cpTalk(), c = this.cpCustomer(), T = this.cpThreads(), drafts = this.cpWaiting().length;
const stepOf = (j) => step((this.kitJobOf(j) || {}).step) || { name: 'Callback', color: '#8A97A6' };
const q = String(st.pgSwQ || '').trim().toLowerCase();
const items = this.pgSwList().filter((x) => !q || (x.name + ' ' + x.jobs.join(' ') + ' ' + ((this.kitJobOf(x.jobs[0]) || {}).addr || '')).toLowerCase().indexOf(q) >= 0)
.map((x) => { const s = stepOf(x.jobs[0]); return { name: x.name, sub: x.jobs.join(', ') + ' · ' + s.name + (talk && !T[x.id] ? ' · No messages yet' : ''), sw: 'background:' + s.color, cur: x.id === c.id ? 'true' : 'false', pick: () => this.pgPick(x.id) }; });
const vj = {}; this.cpVisible().forEach((x) => x.jobs.forEach((id) => { vj[id] = 1; }));
const still = OPEN_JOBS.filter((id) => vj[id]).map((id) => { const j = this.kitJobOf(id) || {}, s = stepOf(id); return { id, step: s.name, sw: 'background:' + s.color, cust: j.customer || '' }; });
return Object.assign({
pgSub: !talk ? 'Contact details, read only' : drafts ? drafts + (drafts === 1 ? ' draft waiting' : ' drafts waiting') : 'No drafts waiting',
pgFullHref: 'TeamHub-Customers.dc.html#customer=' + c.id, pgCloseGo: (e) => this.pgClose(e),
pgNote: c.note ? c.name + ': ' + c.note + '.' : '', pgHasNote: !!c.note,
pgSwAria: 'Switch customer. Open now: ' + c.name, pgSwX: st.shPop === 'PG-SWITCH' ? 'true' : 'false',
pgSwOpen: (e) => this.shOpen('PG-SWITCH', e.currentTarget, { pgSwQ: '' }), pgSwQ: st.pgSwQ || '', pgSwIn: (e) => this.setState({ pgSwQ: e.target.value }),
pgSwItems: items, pgSwNone: !items.length, pgStill: still, pgStillOn: still.length > 0 }, this.cpVals(true));
}
// #customer=<id> selects any customer record the viewer may open.
pgHash() {
const raw = ((this.state || {}).kitHash || {}).raw || '', o = {};
raw.split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) { try { o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
if (o.customer && customer(o.customer) && this.cpVisible().some((c) => c.id === o.customer)) { this.setState({ cpCust: o.customer, cpEdit: '' }); this.cpSeen(o.customer); }
}
pgScrollEnd() { setTimeout(() => { try { document.querySelectorAll('.th-msgs').forEach((el) => { el.scrollTop = el.scrollHeight; }); } catch (e) {} }, 0); }
pgMount() {
this.pgHash(); this.cpSync(); this.pgScrollEnd();
// Esc with no popup open closes the panel. Capture runs before the shell's own Esc, which closes an open popup first.
this._pgEsc = (e) => { if (e.key !== 'Escape') return; const s = this.state || {}, t = e.target, tag = t && t.tagName ? String(t.tagName).toLowerCase() : '';
if (s.shPop || s.shAsk || tag === 'input' || tag === 'textarea' || tag === 'select') return; this.pgClose(); };
try { window.addEventListener('keydown', this._pgEsc, true); } catch (e) {}
}
pgUnmount() { try { window.removeEventListener('keydown', this._pgEsc, true); } catch (e) {} }
pgUpdate(p) {
const s = this.state || {};
if (((s.kitHash || {}).raw || '') !== ((p.kitHash || {}).raw || '')) this.pgHash();
const k = [s.cpCust, (s.cpOut || []).length, (s.cpNotes || []).length, (s.kitDel || []).map((r) => r.status).join()].join('|');
if (k !== this._pgK) { this._pgK = k; this.pgScrollEnd(); }
this.cpSync();
this.cpFocusBack(p);
}
pgReset() {
this.setState({ pgSwQ: '' });
try { window.scrollTo(0, 0); const h = this.shEl('pg-h1'); if (h) h.focus({ preventScroll: true }); } catch (e) {}
}
// PANEL:CUSTOMER begin
// The customer panel: thread, reply drafts, the composer with its pre-send check and the K8 hand-off, Contact preferences,
// Documents sent, and its popups (Call confirm, File viewer, Link project or customer, Add teammate, file and photo picker).
// Drawn by B07 in TeamHub-Customers.dc.html and copied whole into CustomerDrawer.dc.html. The page sets state.cpCust to a CUSTOMERS id
// and returns this.cpVals() from pageVals(); it calls this.cpSync() from pgMount and pgUpdate, and this.cpFocusBack(prev) from pgUpdate.
cpState() { return { cpCust: 'pat-lindgren', cpMode: {}, cpText: {}, cpAtt: {}, cpRec: '', cpErr: {}, cpOut: [], cpNotes: [], cpEdit: '', cpEditText: '', cpDraftText: {}, cpNewDrafts: [], cpLinks: {}, cpTeam: {},
cpDetails: true, cpCall: null, cpFile: null, cpPick: null, cpPickSel: {}, cpPickErr: '', cpLinkFor: '', cpLinkQ: '', cpAddFor: '', cpAddBase: [], cpAddSel: {}, cpAddNoGc: false, cpDnc: {}, cpRead: {} }; }
// The five customer threads (6.10). "cust" is the customer; other "by" values are PEOPLE ids.
cpThreads() {
const t = (by, at, text, via) => ({ by, at, text, via });
return {
'pat-lindgren': { contact: 'Pat Lindgren', ini: 'PL', unread: 1, team: ['gabe', 'carson'], link: 'executed-1039',
  msgs: [{ day: 'Today' }, t('cust', '9:36 am', 'Signed the agreement yesterday. When can you start?', 'Text'), { sys: 'Gabe added ' + OWNER + ' to this customer for the paperwork' },
    { note: 'No start date yet. The federal cancel window ends Tue 11:59 pm.', by: 'carson', at: '9:38 am' }, t('cust', '9:40 am', 'Signed the agreement yesterday. When can you start?', 'Email')],
  draft: { id: 'pat-reply', since: 'Since 9:40 am', note: 'Promises no date', text: JOBS['P-1039'].replyDraft.text, channel: 'Text from my phone' },
  files: [{ name: 'P-1039-agreement-signed.pdf', kind: 'PDF', size: '340 KB', who: 'Gabe', when: 'Fri', doc: this.kitDocRec(null, 'P-1039-agreement-signed.pdf') }],
  docs: [['Executed copy, P-1039', 'Pat Lindgren', 'Email from my mailbox', 'Sent Fri 2:20 pm, confirmed by Carson'], ['Executed copy, P-1039', 'Sam Lindgren', 'Paper, in person', 'Handed Fri 2:12 pm']] },
'morgan-tate': { contact: 'Morgan Tate', ini: 'MT', unread: 1, team: ['gabe'],
  msgs: [{ day: 'Thursday' }, t('cust', '7:05 pm', 'What would the price be with the garage?', 'Email'), { day: 'Friday' }, { sys: 'Quote v1 sent by email · Fri 5:20 pm' }],
  draft: { id: 'morgan-reply', since: 'Since Thu 7:05 pm', note: 'Overdue · Gives no number', text: 'Thanks, Morgan. The garage has to be measured before we can price it. Gabe will call you to set a time.', channel: 'Email from my mailbox' },
  files: [], docs: [['Quote, P-1041 v1', 'Morgan Tate', 'Email from my mailbox', 'Sent Fri 5:20 pm']] },
'chris-jensen': { contact: 'Chris Jensen', ini: 'CJ', team: ['gabe', 'carson'], msgs: [{ day: 'Thursday' }, t('carson', '', 'Delivery is Wednesday at 7 am.', 'Text')], files: [], docs: [] },
'lee-novak': { contact: 'Lee Novak', ini: 'LN', team: ['eli', 'carson'], msgs: [{ day: 'Wednesday' }, t('cust', '', 'See you at the closeout walk.', 'Text')], files: [], docs: [] },
'dana-whitfield': { contact: 'Dana Whitfield', ini: 'DW', team: ['gabe'], msgs: [{ day: 'Friday' }, { call: 'Gabe called Dana · answered', meta: 'Fri 5:06 pm' }, t('cust', '5:10 pm', 'Saturday at 11 works.', 'Text')], files: [], docs: [] }
};
}
cpDayShort(d) { return { Today: 'today', Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri', Saturday: 'Sat', Sunday: 'Sun' }[d] || d; }
cpJobHref(id) { const j = this.kitJobOf(id) || {}; return this.kitFrTabHref(this.kitFrStepTab(j.step) || 'overview', id); }
cpVisible() { const who = (this.state || {}).shWho, m = may(who, 'customers'), mg = story()['merged.terry-olsen'] || ''; if (m === 'none') return []; return CUSTOMERS.filter((c) => role(who) === 'owner' || (c.id === mg ? ['P-1046', 'P-1029'] : c.jobs).some((j) => own(j, who))); } // D112.2
// Read-only customer access (the General contractor): the list, contact details and jobs; no thread, draft or document sent.
cpIni(n) { const w = String(n).split(/\s+/); return (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); }
cpTalk() { const m = may((this.state || {}).shWho, 'customers'); return m === 'do' || m === 'own'; }
cpCustomer() { const st = this.state || {}, v = this.cpVisible(), T = this.cpThreads(); return v.find((c) => c.id === st.cpCust) || v.find((c) => T[c.id]) || v[0] || CUSTOMERS[0]; }
cpMine(id) { const st = this.state || {}, me = person(st.shWho), T = this.cpThreads()[id], c = customer(id); const J = this.kitJobOf(c.jobs[0]) || {}, team = (T ? T.team : [J.accountable || J.soldBy || 'carson']).concat((st.cpTeam || {})['cust:' + id] || []);
return team.indexOf(me.id) >= 0 || (role(st.shWho) !== 'owner' && c.jobs.some((j) => own(j, st.shWho))); }
cpStory() { return Object.assign({}, story(), (this.state || {}).shStory || {}); }
cpDnc(id) { const m = (this.state || {}).cpDnc || {}; return m[id] !== undefined ? m[id] : !!this.cpStory()['dnc.' + id]; }
cpRowOf(id) { return ((this.state || {}).kitDel || []).find((r) => r.id === id) || null; }
cpDraftSent(id) { const T = this.cpThreads()[id], d = T && T.draft; if (!d) return false; const r = this.cpRowOf(d.id); return !!this.cpStory()['draftSent.' + id] || !!(r && r.status === 'Sent'); }
// Drafts waiting, company-wide in the order the rail counts them (P-1041 first), then drafts Sales sent to Carson in this visit.
cpWaiting() {
const st = this.state || {}, T = this.cpThreads(), vis = this.cpVisible().map((c) => c.id), out = [];
if (!this.cpTalk()) return out;
['morgan-tate', 'pat-lindgren'].forEach((id) => { if (vis.indexOf(id) >= 0 && !this.cpDraftSent(id)) out.push(Object.assign({ cust: id, by: 'carson', base: true }, T[id].draft, { text: (st.cpDraftText || {})[T[id].draft.id] || T[id].draft.text })); });
(st.cpNewDrafts || []).forEach((d) => { const r = this.cpRowOf(d.id); if (vis.indexOf(d.cust) >= 0 && !(r && r.status === 'Sent')) out.push(Object.assign({}, d, { text: (st.cpDraftText || {})[d.id] || d.text })); });
return out;
}
// Mark the customer thread read, and keep the rail's Activity count in step with drafts marked sent (story draftSent.<id>).
cpSeen(id) { const c = id || this.cpCustomer().id; if (!(this.state || {}).cpRead[c]) this.setState({ cpRead: Object.assign({}, (this.state || {}).cpRead, { [c]: true }) }); }
cpSync() {
const st = this.state || {}, done = st.shActDone || {}, add = {};
if (this.cpDraftSent('morgan-tate') && !done.d1) add.d1 = true;
if (this.cpDraftSent('pat-lindgren') && !done.d2) add.d2 = true;
if (Object.keys(add).length) this.setState({ shActDone: Object.assign({}, done, add) });
}
// P-30 closed and its trigger left the page (a draft card that became a bubble, a bubble that became Sent):
// focus that message's "Mark sent…" while it is handed, else the thread's composer. Never the page body.
cpFocusBack(p) {
const s = this.state || {}; if (p.shPop !== 'P-30' || s.shPop) return;
const a = document.activeElement; if (a && a !== document.body) return;
const r = this.cpRowOf(((p.kitSend || s.kitSend || {}).row || {}).id), b = (r && r.status === 'Handed' && this.shEl('cp-act-' + r.id)) || this.shEl('cp-msg-cust');
if (b) b.focus({ preventScroll: true });
}
cpErrSet(key, t) { this.setState({ cpErr: Object.assign({}, (this.state || {}).cpErr, { [key]: t }) }); }
cpRow(c, cur) {
const st = this.state || {}, j = this.kitJobOf(c.jobs[0]) || {}, s = step(j.step) || { name: 'Callback', color: '#8A97A6' };
let T = this.cpThreads()[c.id];
let day = '', last = null, lastDay = '';
(T ? T.msgs : []).forEach((x) => { if (x.day) day = x.day; else if (x.text) { last = x; lastDay = day; } });
const talk = this.cpTalk(), n = talk && T && T.unread && !(st.cpRead || {})[c.id] && role(st.shWho) === 'owner' ? T.unread : 0;
if (!talk) { T = null; last = null; }
const ini = T ? T.ini : this.cpIni(c.name), draft = this.cpWaiting().some((d) => d.cust === c.id);
return { id: c.id, ini, avc: 'th-avC', avs: '', name: T ? T.contact : c.name, chip: '', hasChip: false, when: !last ? '' : lastDay === 'Today' ? last.at : this.cpDayShort(lastDay) + (last.at ? ' ' + last.at : ''),
msg: !talk ? c.phone + ' · ' + (j.addr || j.where || 'no address yet') : last ? (last.by === 'cust' ? last.via + ': ' : last.by === person(st.shWho).id ? 'You: ' : PEOPLE[last.by].name + ': ') + last.text : 'No messages yet.', hasJob: true, job: c.jobs[0] + ' · ' + s.name, sw: 'background:' + s.color,
n, hasN: n > 0, unread: n > 0 ? '1' : '0', draft, cur: c.id === cur ? 'true' : 'false', pick: () => { this.setState({ cpCust: c.id, cpEdit: '' }); this.cpSeen(c.id); } };
}
// Attachment chips and file rows (any thread).
cpAttView(list) { return list.map((f) => ({ name: f.name, meta: f.kind === 'Voice' ? '' : f.kind + (f.size ? ' · ' + f.size : ''), isFile: f.kind === 'PDF', isPhoto: f.kind === 'Photo', isVoice: f.kind === 'Voice',
open: (e) => this.cpFileOpen(e, f) })); }
// A picked composer item (kind file / photo / voice) as the chip record the thread shows, by whoever sent it, today.
cpAttOf(a, by) { if (a.kind === 'voice') return { name: a.name, kind: 'Voice' }; const photo = a.kind === 'photo', f = MESSAGES.files.find((x) => x[0] === a.name) || [];
return { name: a.name, kind: photo ? 'Photo' : 'PDF', size: photo ? '' : f[1] || '', who: PEOPLE[by].name, when: 'today', doc: this.kitDocRec(null, a.name), job: a.job || '' }; }
cpFileOpen(e, f) {
this.shOpen('CP-FILE', e.currentTarget, { cpFile: f });
}
cpCallOpen(e, o) { this.shOpen('CP-CALL', e.currentTarget, { cpCall: o }); }
cpLinkOpen(e, key) { this.shOpen('CP-LINK', e.currentTarget, { cpLinkFor: key, cpLinkQ: '' }); }
cpAddOpen(e, key, members, noGc) { const sel = {}; members.forEach((m) => { sel[m] = true; }); this.shOpen('CP-ADD', e.currentTarget, { cpAddFor: key, cpAddBase: members.slice(), cpAddSel: sel, cpAddNoGc: !!noGc }); }
// The composer pieces every thread shares: text, attachments, picker, voice. send(e) is the thread's own Send.
cpCompose(key, job, send) {
const st = this.state || {}, S = () => this.state || {}, set = (o, cb) => this.setState(o, cb), rec = st.cpRec === key;
const atts = ((st.cpAtt || {})[key] || []).map((a, i) => ({ label: a.name, remove: () => set({ cpAtt: Object.assign({}, S().cpAtt, { [key]: ((S().cpAtt || {})[key] || []).filter((x, j) => j !== i) }) }) }));
return { id: 'cp-msg-' + key.split(':')[0], text: (st.cpText || {})[key] || '', onText: (e) => set({ cpText: Object.assign({}, S().cpText, { [key]: e.target.value }), cpErr: Object.assign({}, S().cpErr, { [key]: '' }) }),
key: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(e); } }, send, err: (st.cpErr || {})[key] || '', hasErr: !!(st.cpErr || {})[key],
atts, hasAtts: atts.length > 0, rec: rec ? 'true' : 'false', recLabel: rec ? 'Stop recording and keep the voice message' : 'Record a voice message', recOn: rec,
attach: (e) => this.shOpen('CP-PICK', e.currentTarget, { cpPick: { key, kind: 'file', job }, cpPickSel: {}, cpPickErr: '' }),
photo: (e) => this.shOpen('CP-PICK', e.currentTarget, { cpPick: { key, kind: 'photo', job }, cpPickSel: {}, cpPickErr: '' }),
voice: () => { if (S().cpRec === key) set({ cpRec: '', cpAtt: Object.assign({}, S().cpAtt, { [key]: ((S().cpAtt || {})[key] || []).concat({ kind: 'voice', name: 'Voice message 0:07' }) }) }); else set({ cpRec: key }); } };
}
// Hand one customer message to the K8 hand-off (P-30): it is queued as a delivery row, then handed, then marked sent.
cpHand(o, e, step2) {
const st = this.state || {}, ct = this.kitContacts(o.job)[0], t = e && e.currentTarget ? e.currentTarget : (e && e.nodeType ? e : null);
const row = this.cpRowOf(o.id) || { id: o.id, kind: 'message', label: (o.draft ? 'Reply to ' : 'Message to ') + ct.name, job: o.job, cust: o.base ? o.cust : '', custId: o.cust, by: o.by || person(st.shWho).id, atts: o.atts || [], channel: o.channel, to: ct, body: o.text, draft: !!o.draft, status: 'Queued', note: 'Ready to hand off' };
const patch = {};
if (!this.cpRowOf(o.id)) patch.kitDel = [row].concat(st.kitDel || []);
if (!(st.cpOut || []).some((x) => x.id === o.id)) patch.cpOut = (st.cpOut || []).concat({ id: o.id, cust: o.cust, text: o.text, channel: o.channel, draft: !!o.draft, base: !!o.base, atts: o.atts || [], by: o.by || person(st.shWho).id });
const go = () => { if (step2) this.kitOpen('P-30', t, { pstep: 2 }, { kitSend: Object.assign({}, (this.state || {}).kitSend || {}, { row: this.cpRowOf(o.id) || row }) }); else this.kitHandOff(this.cpRowOf(o.id) || row, t); };
if (Object.keys(patch).length) this.setState(patch, go); else go();
}
// Sales on an own job hand a message over at once from their own phone or mailbox (D64): no draft, no review, no P-30 step 1.
cpHandNow(o) {
const st = this.state || {}, ct = this.kitContacts(o.job)[0], by = person(st.shWho).id, note = 'Handed ' + STORY_TIMES.textHanded + ', awaiting confirmation';
const r0 = this.cpRowOf(o.id), row = r0 ? Object.assign({}, r0, { status: 'Handed', why: '', note, at: STORY_TIMES.textHanded }) : { id: o.id, kind: 'message', label: 'Message to ' + ct.name, job: o.job, cust: '', custId: o.cust, by, atts: o.atts || [], channel: o.channel, to: ct, body: o.text, draft: false, status: 'Handed', note, at: STORY_TIMES.textHanded };
const kitDel = r0 ? (st.kitDel || []).map((r) => (r.id === o.id ? row : r)) : [row].concat(st.kitDel || []);
story('kitDel.' + o.id, Object.assign({}, row, { shown: false, copied: false })); // a hand-over is a record (Links 12): kept in the story like every K8 status change
const cpOut = (st.cpOut || []).some((x) => x.id === o.id) ? st.cpOut : (st.cpOut || []).concat({ id: o.id, cust: o.cust, text: o.text, channel: o.channel, draft: false, base: false, atts: o.atts || [], by });
try { const w = navigator.clipboard && navigator.clipboard.writeText(o.text); if (w && w.catch) w.catch(() => {}); } catch (e) {}
this.setState({ kitDel, cpOut }, () => this.shToast('Handed to your ' + (o.channel === 'Email from my mailbox' ? 'mailbox' : 'phone') + ' · ' + ct.name));
}
cpVals(show) {
const st = this.state || {}, S = () => this.state || {}, set = (o, cb) => this.setState(o, cb), who = st.shWho, R = role(who), me = person(who), owner = R === 'owner', off = this.shOffline(), pn = this.shPanel();
const talk = this.cpTalk(), c = this.cpCustomer(), id = c.id, job = c.jobs[0], J = this.kitJobOf(job) || {}, T = (talk && this.cpThreads()[id]) || null, key = 'cust:' + id, sto = this.cpStory();
const ct = this.kitContacts(job)[0], cons = ct.consent || { call: 'unknown', text: 'unknown', email: 'unknown' }, dnc = this.cpDnc(id), first = (T ? T.contact : c.name).split(' ')[0];
const mode = (st.cpMode || {})[id] || 'text', chan = mode === 'email' ? 'Email from my mailbox' : 'Text from my phone';
// D64: Sales on an own job hand over at once; Allen, and Sales on a job not theirs, leave a draft for Carson.
const sales = R === 'sales', salesOwn = sales && own(job, who), review = !owner && !salesOwn;
const handStops = (ch) => (this.cpDnc(id) ? [{ ok: false, t: 'Customer opted out. Nothing is sent to ' + first + '.' }] : []).concat(this.kitHandChecks({ kind: 'message', to: ct, channel: ch, job }, R).filter((x) => !x.ok));
const word = (v) => (v === 'yes' ? 'yes' : v === 'no' || v === 'none' ? 'no' : 'unknown');
const s0 = step(J.step) || { name: 'Callback', color: '#8A97A6' };
// Thread
const msgs = [];
(T ? T.msgs : []).forEach((x) => {
if (x.day) msgs.push({ isDay: true, text: x.day });
else if (x.sys) msgs.push({ isSys: true, text: x.sys });
else if (x.call) msgs.push({ isCall: true, text: x.call, meta: x.meta });
else if (x.note) msgs.push({ isNote: true, text: x.note, meta: PEOPLE[x.by].name + ' · ' + x.at, atts: [], hasAtts: false });
else if (x.by === 'cust') msgs.push({ isIn: true, ini: T.ini, who: T.contact, meta: x.via + (x.at ? ' · ' + x.at : ''), text: x.text, atts: [], hasAtts: false });
else msgs.push({ isOut: true, text: x.text, meta: x.via + ' · ' + PEOPLE[x.by].name + (x.at ? ' · ' + x.at : ''), atts: [], hasAtts: false, acts: false });
});
// Anything added during this visit is today: one Today divider above the first of it when the thread is not on Today yet.
let onToday = (((T ? T.msgs : []).filter((x) => x.day).pop()) || {}).day === 'Today';
const today = () => { if (onToday) return false; onToday = true; return true; };
(st.cpNotes || []).filter((n) => n.cust === id).forEach((n) => { if (today()) msgs.push({ isDay: true, text: 'Today' }); msgs.push({ isNote: true, text: n.text, meta: PEOPLE[n.by].name + ' · ' + n.at + (n.off ? ' · ' + PANEL_WORDS.offline : ''), atts: this.cpAttView(n.atts), hasAtts: n.atts.length > 0 }); });
const outs = (st.cpOut || []).filter((o) => o.cust === id);
// Handed and sent messages kept in the story (kitDel.<id>) come back after a reload.
(st.kitDel || []).slice().reverse().forEach((r) => { if (r.kind === 'message' && r.custId === id && !outs.some((o) => o.id === r.id)) outs.push({ id: r.id, cust: id, text: r.body, channel: r.channel, draft: !!r.draft, base: !!r.cust, atts: r.atts || [], by: r.by }); });
if (T && T.draft && this.cpDraftSent(id) && !outs.some((o) => o.id === T.draft.id)) outs.unshift({ id: T.draft.id, cust: id, text: (st.cpDraftText || {})[T.draft.id] || T.draft.text, channel: T.draft.channel, draft: true, base: true, atts: [], story: true });
outs.forEach((o) => {
const r = this.cpRowOf(o.id), status = o.story ? 'Sent' : r ? r.status : 'Queued', via = o.channel === 'Email from my mailbox' ? 'Email' : 'Text', dev = via === 'Email' ? 'mailbox' : 'phone';
if (o.draft && status === 'Queued') return;
if (today()) msgs.push({ isDay: true, text: 'Today' });
const byName = PEOPLE[o.by || 'carson'].name, byFirst = byName.split(' ')[0];
const line = status === 'Sent' ? via + ' · Sent ' + STORY_TIMES.textHanded + ' · ' + byName : status === 'Handed' ? 'Handed to ' + byFirst + '’s ' + dev + ' ' + STORY_TIMES.textHanded : status === 'Failed' ? 'Failed: ' + (r.why || 'not sent') : 'Not handed to ' + byFirst + '’s ' + dev + ' yet';
msgs.push({ isOut: true, oid: o.id, text: o.text, meta: line, atts: this.cpAttView(o.atts || []), hasAtts: (o.atts || []).length > 0, acts: status !== 'Sent', actLabel: status === 'Handed' ? 'Mark sent…' : 'Hand off again…',
act: (e) => { if (salesOwn && status !== 'Handed') { const b = handStops(o.channel); if (b.length) { this.cpErrSet(key, b[0].t); return; } this.cpHandNow(Object.assign({ job }, o)); return; } this.cpHand(Object.assign({ job }, o), e, status === 'Handed'); } });
});
// Reply drafts on this customer. Owner reviews and sends; Sales read "Waiting on Carson".
const waiting = this.cpWaiting(), mineD = waiting.filter((d) => d.cust === id && (this.cpRowOf(d.id) || {}).status !== 'Handed');
const consentStop = (ch) => { const w = ch === 'Email from my mailbox' ? 'email' : 'text'; return cons[w] === 'yes' ? '' : 'No consent to ' + w + ' on file for ' + ct.name + '.'; };
const drafts = mineD.map((d) => {
const n = waiting.indexOf(d) + 1, editing = st.cpEdit === d.id, stop = dnc ? 'Customer opted out' : consentStop(d.channel), w = d.channel === 'Email from my mailbox' ? 'email' : 'text';
return { id: d.id, day: !d.base && today(), atts: this.cpAttView(d.atts || []), head: 'Reply draft ' + n + ' of ' + waiting.length, meta: (d.by !== 'carson' ? 'By ' + PEOPLE[d.by].name + ' · ' : '') + d.since + ' · ' + d.note, text: d.text, editing, notEditing: !editing,
canSend: owner, waitLine: !owner, sendLabel: dnc ? 'Customer opted out' : 'Send ' + w, blocked: !!stop || off, why: stop || (off ? 'Sending needs a connection. Nothing was saved.' : ''), hasWhy: !!stop || off,
edit: () => set({ cpEdit: d.id, cpEditText: d.text }), editText: st.cpEditText || '', editIn: (e) => set({ cpEditText: e.target.value }),
save: () => { const v = String(S().cpEditText || '').trim(); if (!v) return; set({ cpDraftText: Object.assign({}, S().cpDraftText, { [d.id]: v }), cpEdit: '' }); this.shToast('Draft saved'); },
cancel: () => set({ cpEdit: '' }), saveOff: !String(st.cpEditText || '').trim(),
send: (e) => { if (stop || this.shOffline()) return; this.cpHand({ id: d.id, cust: id, job, text: d.text, channel: d.channel, draft: true, base: !!d.base, atts: d.atts || [] }, e); } };
});
// Composer: Text, Email (both through the pre-send check and P-30) or Internal note (saves at once).
const hand = { kind: 'message', to: ct, channel: chan, job };
const checks = (dnc ? [{ ok: false, t: 'Customer opted out. Nothing is sent to ' + first + '.' }] : []).concat(owner || salesOwn ? this.kitHandChecks(hand, R) : []);
const stops = checks.filter((x) => !x.ok);
const since = cons.since ? ', ' + cons.since : '';
const consentLine = 'May text: ' + word(cons.text) + (cons.text === 'yes' ? since : '') + ' · May email: ' + word(cons.email) + (cons.email === 'yes' ? since : '');
const comp = this.cpCompose(key, job, (e) => {
const s = S(), txt = String((s.cpText || {})[key] || '').trim(), atts = ((s.cpAtt || {})[key] || []).map((a) => this.cpAttOf(a, me.id)), md = (s.cpMode || {})[id] || 'text';
if (md === 'note' ? !txt && !atts.length : !txt) { this.cpErrSet(key, md === 'note' ? 'Write the note first.' : 'Write the message first.'); return; }
const clear = { cpText: Object.assign({}, s.cpText, { [key]: '' }), cpAtt: Object.assign({}, s.cpAtt, { [key]: [] }), cpErr: Object.assign({}, s.cpErr, { [key]: '' }), cpRec: '' };
if (md === 'note') { set(Object.assign(clear, { cpNotes: (s.cpNotes || []).concat({ cust: id, text: txt, atts, by: me.id, at: '10:12 am', off: this.shOffline() }) })); return; }
if (this.cpDnc(id)) return;
if (review) { set(Object.assign(clear, { cpNewDrafts: (s.cpNewDrafts || []).concat({ id: 'draft-' + Date.now(), cust: id, by: me.id, text: txt, since: 'Since 10:12 am', note: 'For Carson to review', channel: md === 'email' ? 'Email from my mailbox' : 'Text from my phone', atts }) })); this.shToast('Sent to Carson for review'); return; }
if (stops.length) { this.cpErrSet(key, stops[0].t); return; }
const mid = 'msg-' + Date.now(), trg = e && e.currentTarget;
if (salesOwn) { if (this.shOffline()) return; set(clear, () => this.cpHandNow({ id: mid, cust: id, job, text: txt, channel: md === 'email' ? 'Email from my mailbox' : 'Text from my phone', atts })); return; }
set(clear, () => this.cpHand({ id: mid, cust: id, job, text: txt, channel: md === 'email' ? 'Email from my mailbox' : 'Text from my phone', atts }, trg));
});
const modes = [['text', 'Text'], ['email', 'Email'], ['note', 'Internal note']].map((m) => ({ label: m[0] === 'note' ? 'Internal note' : m[1], lock: m[0] === 'note', on: mode === m[0] ? 'true' : 'false',
pick: () => set({ cpMode: Object.assign({}, S().cpMode, { [id]: m[0] }), cpErr: Object.assign({}, S().cpErr, { [key]: '' }) }) }));
const sendLabel = mode === 'note' ? 'Save note' : dnc ? 'Customer opted out' : review ? 'Send to Carson' : mode === 'email' ? 'Send email' : 'Send text';
Object.assign(comp, { modes, isNote: mode === 'note', notNote: mode !== 'note', consentLine, checks: checks.map((x) => ({ t: x.t, icon: x.ok ? 'kitg-tick' : 'kitg-stop', cls: x.ok ? 'cp-ck' : 'cp-ck is-stop' })), hasChecks: !review && mode !== 'note',
salesLine: review && mode !== 'note', reviewLine: sales ? 'On a job that is not yours, Carson reviews a customer message before it goes out. Yours waits for him as a draft.' : 'Carson reviews every customer message before it goes out. Yours waits for him as a draft.', sendLabel, sendOff: mode !== 'note' && dnc, ph: mode === 'note' ? 'Write an internal note. The customer can’t see this.' : (mode === 'email' ? 'Email ' : 'Text ') + (T ? T.contact : c.name), noteOn: mode === 'note' });
// Details
const T0 = this.cpThreads()[id], team = (T0 ? T0.team : [J.accountable || J.soldBy || 'carson']).concat(((st.cpTeam || {})[key] || [])).filter((v, i, a) => PEOPLE[v] && a.indexOf(v) === i);
const links = c.jobs.map((j) => { const jj = this.kitJobOf(j) || {}, sj = step(jj.step) || s0; return { sw: 'background:' + sj.color, title: j + ' · ' + (jj.addr || jj.where || 'no address yet'), sub: 'Project · ' + sj.name, href: this.cpJobHref(j) }; }).concat(((st.cpLinks || {})[key] || []).filter((l) => !/#customer=/.test(l.href) || this.cpVisible().some((x) => x.id === l.href.split('#customer=')[1])));
const files = (T ? T.files : []).map((f) => Object.assign({}, f, { job, meta: f.kind + ' · ' + f.size + ' · ' + f.who + ', ' + f.when, open: (e) => this.cpFileOpen(e, Object.assign({ job }, f)),
canSend: !!f.doc && !dnc, sendAria: 'Send ' + (f.doc ? this.kitDocInfo(f.doc).label : f.name) + ' to the customer', send: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: f.doc } }) }));
const pc = J.consent && J.consent.pat ? J.consent : null, recd = cons.since ? 'recorded ' + cons.since + '; who recorded it is not on file' : 'when and who recorded it are not on file';
const pref = (label, v) => ({ label, value: word(v).replace(/^./, (x) => x.toUpperCase()), meta: v === 'yes' || v === 'no' || v === 'none' ? '' : 'not asked yet', cls: v === 'yes' ? 'cp-pv is-yes' : v === 'unknown' || !v ? 'cp-pv is-unk' : 'cp-pv is-no' });
const prefs = [pref('May call', cons.call), pref('May text', cons.text), pref('May email', cons.email)];
const dncSet = (v) => { story('dnc.' + id, v); set({ cpDnc: Object.assign({}, S().cpDnc, { [id]: v }), shStory: story() }); };
// Documents sent: each row names its path (by email, by text, on paper, email from the app): the drawn ones, those handed over through P-31,
// and the app's own emails with their delivery word (Sent, Delivered, Not delivered) and reason (D62).
const path = (ch) => ({ 'Email from my mailbox': 'By email', 'Text from my phone': 'By text', 'Paper, in person': 'On paper, in person' }[ch] || ch);
const docs = (T ? T.docs : []).map((d) => ({ label: d[0] + ' to ' + d[1], channel: path(d[2]), note: d[3], status: 'Sent', pill: 'kit-pill is-sent' }))
.concat((st.kitDel || []).filter((r) => r.doc && c.jobs.indexOf(r.job) >= 0 && (r.status === 'Handed over' || (r.status === 'Sent' && r.channel !== 'Email from the app' && !!r.by) || (r.channel === 'Email from the app' && /^(Sent|Delivered|Not delivered)$/.test(r.status))))
.map((r) => ({ label: r.label, channel: path(r.channel), note: r.note.split(' · ')[0].replace(/^(Handed over|Sent) by (email|text) by /, ''), status: r.status, pill: 'kit-pill is-' + r.status.toLowerCase().replace(/\s+/g, '-'),
  why: r.why ? 'Reason: ' + r.why : '', hasWhy: !!r.why })));
const canCall = cons.call === 'yes' && !dnc, callWhy = dnc ? 'Customer opted out' : 'No consent to call on file';
const callOpen = (video) => (e) => { if (!canCall) return; this.cpCallOpen(e, { name: ct.name, phone: ct.phone, video }); };
const cp = { show: !!show, id, name: T ? T.contact : c.name, full: c.name, ini: T ? T.ini : this.cpIni(c.name), sub: !talk ? 'Customer · ' + (ct.phone || 'no phone on file') : T ? 'Text · ' + ct.phone : 'Customer · ' + job,
job: job + ' · ' + s0.name, sw: 'background:' + s0.color, jobHref: this.cpJobHref(job), jobAria: 'Open ' + job + ', ' + s0.name,
canCall, noCall: !canCall, callWhy, callAria: canCall ? 'Voice call' : 'Voice call: ' + callWhy.toLowerCase(), videoAria: canCall ? 'Video call' : 'Video call: ' + callWhy.toLowerCase(), call: callOpen(false), video: callOpen(true),
talk, ro: !talk, canTeam: talk, add: (e) => this.cpAddOpen(e, key, team, true), dnc, dncLine: 'Customer opted out. Nothing is sent to ' + first + '. Internal notes still save.',
msgs, ready: pn.ready, first: pn.first || (pn.ready && !T && !msgs.length), emptyLine: 'No messages yet.', loading: pn.loading, unavailable: pn.unavailable, retry: pn.retry,
drafts, hasDrafts: drafts.length > 0, comp, offLine: off && mode !== 'note',
dSub: 'Customer · ' + (J.addr ? J.addr : J.where || 'no address yet'),
facts: [['Phone', ct.phone || 'no phone on file'], ['Email', ct.email || 'no email on file'], ['Address', J.addr ? (/,/.test(J.addr) ? J.addr : J.addr + ', Sioux Falls') : String(J.where || 'no address yet').replace(/^./, (x) => x.toUpperCase())]]
.map((f) => ({ k: f[0], v: f[1], parts: f[0] === 'Email' && ct.email ? f[1].split(/(?=[@.])/) : [f[1]] })), // an email wraps at @ or a dot (<wbr>), never mid-word
people: team.map((pid) => { const p = PEOPLE[pid]; return { ini: p.init, avs: p.avatar, name: p.name + (pid === me.id ? ' (you)' : ''), role: p.roleName }; }),
links, link: (e) => this.cpLinkOpen(e, key), files, hasFiles: files.length > 0, noFiles: !files.length,
prefs, prefWhen: cons.call === 'yes' || cons.text === 'yes' || cons.email === 'yes' ? recd.replace(/^./, (x) => x.toUpperCase()) + '.' : '', hasPrefWhen: cons.call === 'yes' || cons.text === 'yes' || cons.email === 'yes', erec: pc ? 'Electronic records: ' + pc.pat.erecords : 'Electronic records: not agreed', sam: pc ? 'Sam Lindgren: no consent on file to call, text or email. Paper only.' : '', hasSam: !!pc,
dncAct: talk, dncOn: dnc ? 'true' : 'false', dncLabel: dnc ? 'Do not contact is on' : 'Do not contact',
dncToggle: () => { const was = this.cpDnc(id); dncSet(!was); this.shToast(was ? 'Do not contact cleared for ' + c.name : 'Do not contact recorded for ' + c.name, () => dncSet(was)); },
docs, hasDocs: docs.length > 0, noDocs: !docs.length, seeHref: T && T.link ? 'Customer-Link.dc.html#link=' + T.link : '', canSee: !!(T && T.link), seeLabel: 'See what ' + first + ' sees',
canMerge: owner && /^terry-olsen/.test(id), merge: (e) => this.kitOpen('P-126', e),
details: st.cpDetails !== false, detailsOn: st.cpDetails !== false ? 'true' : 'false', detailsToggle: () => set({ cpDetails: S().cpDetails === false }) };
// Popups
const call = st.cpCall || { name: '', phone: '' };
const f = st.cpFile || { name: '', kind: 'PDF' };
const lk = st.cpLinkFor || '', had = ((st.cpLinks || {})[lk] || []).map((l) => l.href), lq = String(st.cpLinkQ || '').trim().toLowerCase();
const jobsL = JOB_ORDER.filter((j) => JOBS[j] && (owner || own(j, who))).map((j) => { const jj = JOBS[j], s = step(jj.step) || s0; return { title: j + ' · ' + (jj.addr || jj.where || 'no address yet'), sub: 'Project · ' + s.name, sw: 'background:' + s.color, href: this.cpJobHref(j) }; });
const custL = may(who, 'customers') === 'none' ? [] : this.cpVisible().map((x) => ({ title: x.name, sub: 'Customer · ' + x.jobs.join(', '), sw: 'background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #8A97A6;border-radius:50%', href: 'TeamHub-Customers.dc.html#customer=' + x.id }));
const linkItems = jobsL.concat(custL).filter((x) => had.indexOf(x.href) < 0 && (!lq || (x.title + ' ' + x.sub).toLowerCase().indexOf(lq) >= 0)).slice(0, 8).map((x) => Object.assign(x, {
pick: () => { const L = Object.assign({}, S().cpLinks); L[lk] = (L[lk] || []).concat({ sw: x.sw, title: x.title, sub: x.sub, href: x.href }); this.setState({ cpLinks: L }, () => { this.shClose(true); this.shToast('Linked ' + x.title.split(' · ')[0]); }); } }));
const addBase = st.cpAddBase || [], addSel = st.cpAddSel || {};
const addPeople = Object.keys(PEOPLE).filter((k) => (!gone(k) || addBase.indexOf(k) >= 0) && !(st.cpAddNoGc && PEOPLE[k].role === 'gc')).map((k) => ({ name: PEOPLE[k].name + (k === me.id ? ' (you)' : ''), role: PEOPLE[k].roleName, on: addSel[k] ? 'true' : 'false', fixed: addBase.indexOf(k) >= 0,
pick: () => { if (addBase.indexOf(k) >= 0) return; this.setState({ cpAddSel: Object.assign({}, S().cpAddSel, { [k]: !(S().cpAddSel || {})[k] }) }); } }));
const addDone = () => { const s = S(), k = s.cpAddFor, add = Object.keys(s.cpAddSel || {}).filter((x) => s.cpAddSel[x] && (s.cpAddBase || []).indexOf(x) < 0);
if (!add.length) { this.shClose(true); return; }
this.setState({ cpTeam: Object.assign({}, s.cpTeam, { [k]: ((s.cpTeam || {})[k] || []).concat(add) }) }, () => { this.shClose(true); this.shToast(add.map((x) => PEOPLE[x].name).join(' and ') + ' added'); }); };
const pk = st.cpPick || { kind: 'file', key: '', job: '' }, psel = st.cpPickSel || {};
// A file tied to a stored customer document shows only to a viewer who may open it: never the General contractor; Sales on own jobs (D2, K8).
const fileDoc = (n) => this.kitDocRec(null, n), docOk = (d) => !!d && R !== 'gc' && own(this.kitDocInfo(d).job, who);
const pItems = (pk.kind === 'file' ? MESSAGES.files.filter((x) => x[1] !== 'photo' && (!fileDoc(x[0]) || docOk(fileDoc(x[0])))).map((x) => ({ name: x[0], meta: 'PDF · ' + x[1] })) : pk.job && PHOTOS[pk.job] ? this.kitPhotoList(pk.job).map((p) => ({ name: p.subject.replace(/^./, (x) => x.toUpperCase()), meta: 'Photo · ' + p.state })) : [])
.map((x, i) => Object.assign(x, { on: psel[i] ? 'true' : 'false', pick: () => this.setState({ cpPickSel: Object.assign({}, S().cpPickSel, { [i]: !(S().cpPickSel || {})[i] }), cpPickErr: '' }) }));
const pickUse = () => { const s = S(), p = s.cpPick || {}, chosen = pItems.filter((x, i) => (s.cpPickSel || {})[i]);
if (!chosen.length) { this.setState({ cpPickErr: 'Choose at least one.' }); return; }
this.setState({ cpAtt: Object.assign({}, s.cpAtt, { [p.key]: ((s.cpAtt || {})[p.key] || []).concat(chosen.map((x) => ({ kind: p.kind, name: x.name, job: p.job }))) }) }, () => this.shClose(true)); };
return { cp, cpCallName: call.name, cpCallPhone: call.phone || '', cpCallTel: 'tel:+1' + String(call.phone || '').replace(/\D/g, ''), cpCallVideo: !!call.video, cpCallVoice: !call.video,
cpCallTitle: call.video ? 'Start a video call from your phone' : 'Call ' + call.name + ' at ' + call.phone + '?', cpCallGo: () => { this.shClose(true); this.shToast((call.video ? 'Video call to ' : 'Calling ') + call.name + ' from your phone'); },
cpFileName: f.name, cpFileMeta: f.kind + (f.size ? ' · ' + f.size : '') + ' · ' + (f.who || OWNER) + ', ' + (f.when || 'today'), cpFileIsPdf: f.kind === 'PDF', cpFileIsPhoto: f.kind !== 'PDF',
cpFileDoc: docOk(f.doc), cpFileDocHref: 'Document.dc.html#doc=' + (f.doc || '') + '&from=' + PAGE.file, cpFileDown: () => this.shToast('Saved to your downloads: ' + f.name),
cpLinkQ: st.cpLinkQ || '', cpLinkIn: (e) => this.setState({ cpLinkQ: e.target.value }), cpLinkItems: linkItems, cpLinkNone: !linkItems.length,
cpAddPeople: addPeople, cpAddDone: addDone, cpAddTitle: /^cust:/.test(st.cpAddFor || '') ? 'Add teammate' : 'Add people',
cpPickTitle: pk.kind === 'file' ? 'Attach a file' : 'Add a photo', cpPickItems: pItems, cpPickNone: !pItems.length, cpPickAny: pItems.length > 0,
cpPickNoneLine: pk.kind === 'file' ? 'No files on file yet.' : 'Link a job to this chat to choose from its photos.', cpPickErr: st.cpPickErr || '', cpPickHasErr: !!st.cpPickErr, cpPickUse: pickUse };
}
// PANEL:CUSTOMER end
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
