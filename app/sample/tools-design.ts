// The sample build's Tools board (logic move, 2026-12-14). The design's own logic for the pinned Tools.dc.html, relocated here from
// app/ui/legacy/Tools.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  may, role, JOBS, PEOPLE, WEEK, NOW, COMING, gone,
  person, PANEL_WORDS, NOTES, usd, story, DOCS, moneyDocs, own,
  GRANTS, panel, step, STORY_TIMES, COMPANY, OPEN_JOBS, TASKS, QUESTIONS,
  WEBSITE, MONEY,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Tools.dc.html', title: 'Rooftec Tools', nav: 'tools', frame: null, tab: null, defaultJob: null, area: 'tools' };
// PAGE end

export function sampleTools(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's name is the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// PAGE:LOGIC (B06): the five rail tools full screen. Calendar (week and day, event popover, legal-date chips, bookings),
// Notes (list and editor), Tasks (list, board, the two saved question lists), Activity (filters, Needs attention, Audit), Website (stats, inquiries).
pageState() {
return { pgTool: 'cal', pgWk: 'this', pgCv: 'week', pgDay: 6, pgEv: null, pgEvState: {}, pgEvGone: {}, pgArrived: {}, pgTypeOff: {}, pgBkTab: 'up', pgCopied: false, pgFiled: {},
pgNote: 'install-day', pgNoteQ: '', pgNotesNew: [], pgTitles: {}, pgChecks: {}, pgFmt: {}, pgSaved: '', pgTkView: 'list', pgList: 'tasks', pgTaskJob: '', pgTaskDue: 'Today', pgTaskErr: '',
pgActF: 'all', pgActSel: '', pgNaRes: {}, pgNaTry: {}, pgNaBusy: {}, pgNaWho: {}, pgRange: '7d', pgReqDone: {} };
}
pgTools(who) { return [['cal', 'Calendar', 'shg-cal'], ['notes', 'Notes', 'shg-note'], ['tasks', 'Tasks', 'shg-tasks'], ['inbox', 'Activity', 'shg-inbox'], ['stats', 'Website', 'shg-stats']].filter((t) => t[0] !== 'stats' || may(who, 'website') !== 'none'); }
pgGo(tool, focus) {
const st = this.state || {}, ok = this.pgTools(st.shWho).some((t) => t[0] === tool), k = ok ? tool : 'cal';
this.setState({ pgTool: k });
try { const h = String(window.location.hash || ''); if (!/^#tool-/.test(h) || h.split('&')[0] !== '#tool-' + k) window.history.replaceState(null, '', '#tool-' + k); } catch (e) {}
if (focus) setTimeout(() => { const b = this.shEl('pg-tab-' + k); if (b) b.focus(); }, 0);
}
pgToolFull(tool) { this.pgGo(String(tool || '').replace(/^tool-/, ''), true); }
pgHash() {
let raw = ''; try { raw = String(window.location.hash || '').replace(/^#/, ''); } catch (e) {}
const parts = raw.split('&'), t = (parts[0].match(/^tool-(cal|notes|tasks|inbox|stats)$/) || [])[1], o = {};
parts.slice(1).forEach((kv) => { const i = kv.indexOf('='); if (i > 0) o[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1)); });
if (t) this.pgGo(t);
if (o.note && this.pgNoteList().some((n) => n.id === o.note)) this.setState({ pgTool: 'notes', pgNote: o.note });
if (o.new === 'visit' && this.pgApptOk()) setTimeout(() => this.pgApptOpen(this.shEl('pg-newappt')), 0);
}
pgMount() {
this.pgHash();
this._pgSel = () => this.pgSelChange();
try { document.addEventListener('selectionchange', this._pgSel); } catch (e) {}
this.pgBodySync();
}
pgUnmount() { try { document.removeEventListener('selectionchange', this._pgSel); } catch (e) {} clearTimeout(this._pgSaveT); clearTimeout(this._pgCopyT); }
pgUpdate(p) {
const st = this.state || {};
if ((st.kitHash || {}).raw !== ((p || {}).kitHash || {}).raw && p && p.kitHash) this.pgHash();
if (st.shWho !== (p || {}).shWho && !this.pgTools(st.shWho).some((t) => t[0] === st.pgTool)) this.setState({ pgTool: 'cal' });
this.pgBodySync();
if (this._pgP26 && p && p.shPop === 'P-26' && st.shPop !== 'P-26') { const id = this._pgP26; this._pgP26 = null;
if (!st.shPop) setTimeout(() => { const a = document.activeElement; if (a && a !== document.body && a.isConnected) return; const el = this.shEl(id) || this.shEl('pg-task-in'); if (el) el.focus(); }, 30); }
}
// New appointment: Owner, Project manager and Sales book any kind; the General contractor adds install, delivery and closeout events (delta 6, B06).
pgApptOk() { const w = (this.state || {}).shWho; return may(w, 'leads') === 'do' || role(w) === 'gc'; }
pgApptOpen(t) { this.kitOpen('P-20', t, role((this.state || {}).shWho) === 'gc' ? { kind: 'Closeout walk' } : undefined); }
pgReset() { this.setState({ pgWk: 'this', pgCv: 'week', pgDay: 6, pgNoteQ: '', pgList: 'tasks', pgTkView: 'list', pgActF: 'all', pgActSel: '', pgRange: '7d', pgTaskErr: '' }); }

// ---- Calendar data (6.7): this week from WEEK, next week from COMING; legal and money dates as all-day chips
pgAp(t) { const h = parseInt(t, 10); return h >= 7 && h <= 11 ? 'am' : 'pm'; }
pgMin(t) { const m = String(t || '').match(/(\d{1,2}):(\d{2})\s*(am|pm)?/); if (!m) return 0; let h = Number(m[1]) % 12; const ap = m[3] || this.pgAp(t); if (ap === 'pm') h += 12; return h * 60 + Number(m[2]); }
pgFull(t) { return /am|pm/.test(t) ? t : t + ' ' + this.pgAp(t); }
pgMoved1036() {
const r = (this.state || {}).shStory ? (this.state.shStory['1036.rescheduled'] || null) : null; if (!r || !r.line) return null;
const i = (r.line.match(/Install (\w{3} \w{3} \d{1,2})/) || [])[1], d = (r.line.match(/Delivery (\w{3} \w{3} \d{1,2})/) || [])[1];
return { install: i || null, delivery: d || i || null, reason: r.reason || '' };
}
pgNextDay(text) { const m = String(text || '').match(/Nov (\d{1,2})$/); const n = m ? Number(m[1]) : 0; return n >= 15 && n <= 21 ? n - 15 : -1; }
pgEvents() {
const st = this.state || {}, s = st.shStory || {}, out = [];
const visit = ['First visit', 'Roof inspection', 'Estimate review', 'Quote call', 'Closeout walk'];
const addr = (job) => { const j = job ? JOBS[job] : null; return j ? (j.addr || '') : ''; };
const ppl = (note, w) => { const seg = String(note || '').split(' · ').find((x) => /^(Carson|Gabe|Eli|Jaran)\b/.test(x)); return seg ? seg.replace(new RegExp('^Carson\\b(?! ' + OWNER.slice(OWNER.indexOf(' ') + 1) + ')'), OWNER) : w && PEOPLE[w] ? PEOPLE[w].name : ''; };
WEEK.forEach((w, d) => w.items.forEach((x, i) => {
const past = d < 6 || this.pgMin(x.at) + 30 <= this.pgMin(NOW.time);
out.push({ id: 'w' + d + '-' + i, wk: 'this', d, at: x.at, atFull: this.pgFull(x.at), end: x.end ? this.pgFull(x.end) : '', kind: x.kind, job: x.job || null, title: x.title, note: x.note, step: x.step, who: x.who || null,
todo: !!x.todo, overdue: !!x.overdue, past, date: w.day.slice(0, 3) + ' ' + w.date, addr: addr(x.job), base: x.todo ? 'To-do' : 'Confirmed', visit: visit.indexOf(x.kind) >= 0 });
}));
const mv = this.pgMoved1036();
COMING.forEach((x, i) => {
if (/window ends|override opens/.test(x.title)) return;
const book = !x.job && /Booking request/.test(x.title);
if (book && st.shBooking === 'declined') return;
let d = this.pgNextDay(x.on), date = x.on, moved = '';
if (x.job === 'P-1036' && mv && mv.install) { const nd = this.pgNextDay(mv.install); if (nd < 0) moved = mv.install; else { d = nd; date = mv.install; } }
const base = book ? (st.shBooking === 'accepted' ? 'Confirmed' : 'Booking request') : x.kind === 'Install' || x.kind === 'Delivery' ? 'Tentative' : x.job === 'P-1044' ? 'Proposed' : x.kind === 'Team' ? 'To-do' : 'Confirmed';
const j = x.job ? JOBS[x.job] : null;
out.push({ id: 'c' + i, wk: 'next', d, at: x.at ? x.at.replace(/ (am|pm)$/, '') : '', atFull: x.at || '', end: x.job === 'P-1036' ? '5:00 pm' : '', kind: x.kind, job: x.job, title: book && st.shBooking === 'accepted' ? 'Roof inspection · 1408 E Aspen Ridge Pl' : x.title.replace(/ \((Carson|Gabe|Eli|Jaran)\)$/, ''),
note: book ? 'Booked online Fri 7:42 pm · matches no job' : x.job === 'P-1036' ? 'Jaran · ' + (mv ? 'moved' + (mv.reason ? ': ' + mv.reason : '') : 'delivery 7:00 am, install to 5:00 pm') : x.title.indexOf('Lee Novak') >= 0 ? 'Eli' : j ? PEOPLE[j.accountable] ? PEOPLE[j.accountable].name : '' : '',
step: j ? j.step : book ? 'opportunity-leads' : 'follow-up', who: book ? 'eli' : x.title.indexOf('Lee Novak') >= 0 ? 'eli' : j ? j.accountable : null, todo: base === 'To-do', overdue: false, past: false, date, addr: book ? '1408 E Aspen Ridge Pl' : addr(x.job),
base, visit: visit.indexOf(x.kind) >= 0 || book, book, movedOut: moved, delivery: x.job === 'P-1036' ? (mv ? mv.delivery : 'Wed Nov 18') + ', 7:00 am' : '' });
});
Object.keys(s).filter((k) => /^visit\.\d+$/.test(k) && s[k] && typeof s[k] === 'object').forEach((k) => {
const v = s[k], d = this.pgNextDay(v.date), dThis = WEEK.findIndex((w) => v.date === w.day.slice(0, 3) + ' ' + w.date);
if (d < 0 && dThis < 0) return;
out.push({ id: k, wk: d >= 0 ? 'next' : 'this', d: d >= 0 ? d : dThis, at: String(v.start || '').replace(/ (am|pm)$/, ''), atFull: v.start || '', end: v.end || '', kind: v.kind, job: v.job || null, title: (v.job ? v.job + ' ' : '') + String(v.kind || '').toLowerCase(),
note: (PEOPLE[v.who] || {}).name || '', step: v.job && JOBS[v.job] ? JOBS[v.job].step : 'leads', who: v.who, todo: false, overdue: false, past: false, date: v.date, addr: addr(v.job), base: v.state || 'Proposed', visit: true, fresh: true });
});
out.forEach((e) => {
e.ppl = ppl(e.note, e.who);
const m = Object.keys(s).find((k) => /^visit\.\d+$/.test(k) && s[k] && s[k].moved && s[k].job === e.job && s[k].moved === e.date + ', ' + e.atFull && k !== e.id);
const gone = (st.pgEvGone || {})[e.id] || s['eventState.' + e.id] === 'Cancelled';
e.state = gone ? 'Cancelled' : m ? 'Moved to ' + s[m].date + ', ' + s[m].start : e.movedOut ? 'Moved to ' + e.movedOut : (st.pgEvState || {})[e.id] || s['eventState.' + e.id] || e.base;
e.off = !!gone || !!m || !!e.movedOut;
});
return out;
}
pgChips() {
const mv = this.pgMoved1036();
const dI = mv ? this.pgNextDay(mv.install) : 3, dD = mv ? this.pgNextDay(mv.delivery) : 3;
const C = [
{ id: 'sd', d: 1, job: 'P-1039', label: 'P-1039 SD window ends 2:10 pm', clock: 'sd' }, { id: 'ftc', d: 2, job: 'P-1039', label: 'P-1039 FTC window ends 11:59 pm', clock: 'ftc' },
{ id: 'del', d: dD, job: 'P-1036', label: 'P-1036 delivery 7:00 am', href: 'Project-Materials.dc.html#job=P-1036&tab=deliveries' },
{ id: 'inst', d: dI, job: 'P-1036', label: 'P-1036 install', href: 'Project-Production.dc.html#job=P-1036&s=schedule' },
{ id: 'ovr', d: 3, job: 'P-1039', label: 'P-1039 override opens', clock: 'override' }];
return C.filter((c) => c.d >= 0);
}
pgEvOpen(ev, e) { this.shOpen('PG-EV', e && e.currentTarget, { pgEv: ev.id });
// The kit anchors the popover under its event with no flip; bring all of it into view.
setTimeout(() => { const p = this.shEl('pg-ev'); if (p) try { p.scrollIntoView({ block: 'nearest' }); } catch (x) {} }, 60); }

// ---- Notes (6.10): registry notes, notes saved from the rail, new notes made here
pgSeed(id) {
const B = {
'install-day': '<p>Crew plan for <span class="tl-jobchip" contenteditable="false" style="--c:#B3381C"><i></i>P-1036 · 915 N Prairie Rose Dr</span> on Wed Nov 18, 7:00 am. Lead on site: <span class="tl-mention" contenteditable="false">@Jaran</span>. Sign-off: <span class="tl-mention" contenteditable="false">@Carson</span>.</p><h3>Before tear-off</h3><p>Dog in the back yard. Keep the side gate shut.</p><p>Dumpster swap at 1 pm. The dumpster spot is not chosen yet.</p>',
'price-question': '<p>No price in a first reply. A price goes to a customer only on a quote version Carson approved.</p><p>Say what happens next instead: the inspection, then a written quote.</p>',
'p1043-inspection': '<p><span class="tl-mention" contenteditable="false">@Carson</span> the garage is a separate roof. It is not measured, and neither in nor out of scope yet.</p><p>Front and back measured Nov 10: 11.20 squares each at 5.00/12.</p>',
'hail-map': '<p>Hail reported Fri Nov 13: 1.25 in at 4:52 pm. The east side walk starts on E 26th St from S Sycamore Ave eastward.</p>',
'kestrel-window': '<p><span class="tl-jobchip" contenteditable="false" style="--c:#10236C"><i></i>P-1039 · 2207 W Kestrel Ct</span> executed Fri Nov 13, 2:10 pm.</p><p>SD window ends Mon Nov 16, 2:10 pm. FTC window ends Tue Nov 17, 11:59 pm (Sunday not counted). No start date before then.</p>' };
if (B[id]) return B[id];
const r = ((this.state || {}).shNotes || []).find((x) => 'r-' + x.id === id);
return r ? '<p>' + String(r.text).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</p>' : '';
}
pgNoteList() {
const st = this.state || {}, me = person(st.shWho);
const rail = (st.shNotes || []).map((x) => ({ id: 'r-' + x.id, title: x.text.length > 42 ? x.text.slice(0, 40) + '…' : x.text, meta: (x.off ? PANEL_WORDS.offline : 'Saved · ' + me.name + ' · just now'), who: me.id, text: x.text }));
return (st.pgNotesNew || []).concat(rail).concat(NOTES.map((n) => Object.assign({}, n)));
}
pgBodySync() {
const st = this.state || {}, el = this.shEl('pg-note-body'); if (!el) { this._pgBodyEl = null; return; }
const id = st.pgNote; this._pgBody = this._pgBody || {};
if (el === this._pgBodyEl && id === this._pgBodyFor) return;
this._pgBodyEl = el; this._pgBodyFor = id;
el.innerHTML = this._pgBody[id] !== undefined ? this._pgBody[id] : this.pgSeed(id);
}
pgSelChange() {
const el = this.shEl('pg-note-body'); if (!el) return;
let sel = null; try { sel = window.getSelection(); } catch (e) {} if (!sel || !sel.rangeCount) return;
const r = sel.getRangeAt(0); if (!el.contains(r.startContainer)) return;
this._pgRange = r.cloneRange();
let f = {}; try { f = { bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), strike: document.queryCommandState('strikeThrough'), h: String(document.queryCommandValue('formatBlock') || '').toLowerCase() === 'h3' }; } catch (e) {}
const o = (this.state || {}).pgFmt || {};
if (o.bold !== f.bold || o.italic !== f.italic || o.strike !== f.strike || o.h !== f.h) this.setState({ pgFmt: f });
}
pgEdit(fn) {
const el = this.shEl('pg-note-body'); if (!el) return;
el.focus();
try { const sel = window.getSelection(); let r = this._pgRange && el.contains(this._pgRange.startContainer) ? this._pgRange : null;
if (!r) { r = document.createRange(); r.selectNodeContents(el); r.collapse(false); } sel.removeAllRanges(); sel.addRange(r); } catch (e) {}
try { fn(); } catch (e) {}
this.pgSelChange(); this.pgTyped();
}
pgTyped() {
const st = this.state || {}, el = this.shEl('pg-note-body'); this._pgBody = this._pgBody || {};
if (el) this._pgBody[st.pgNote] = el.innerHTML;
if (st.pgSaved !== 'editing') this.setState({ pgSaved: 'editing' });
clearTimeout(this._pgSaveT); this._pgSaveT = setTimeout(() => this.setState({ pgSaved: 'saved' }), 1000);
}

// ---- Activity rows (shell P-13 rows plus Approvals, Paperwork, Money); Needs attention and Audit
pgActs() {
const st = this.state || {}, who = st.shWho, me = person(who), R = me.role, owner = R === 'owner', sales = R === 'sales' || R === 'pm', gc = R === 'gc', s = st.shStory || {};
const coOk = !!s['1036.changeOrderApproved'];
// P-1041 quote v2 row follows the store (D112.1), like ap1: kitBl41() for approved, only the open reasons counted.
const b41 = this.kitBl41(), r41 = b41.open.map((n) => (n === 'Detached garage' ? 'Garage' : n) + ' not measured.').concat(b41.addOn ? [] : ['Pitch add-on has no amount.']);
const A = [
{ id: 'd1', kind: 'cust', ini: 'CD', who: 'Carson', title: 'Reply draft waiting · overdue', text: 'P-1041, the price question. Since Thu 7:05 pm. Gives no number.', job: 'P-1041', when: 'Thu 7:05 pm', href: 'TeamHub-Customers.dc.html#customer=morgan-tate', only: 'owner' },
{ id: 'd2', kind: 'cust', ini: 'CD', who: 'Carson', title: 'Reply draft waiting', text: 'P-1039, “When can you start?” Draft 2 of 2. Promises no date.', job: 'P-1039', when: '9:40 am', href: 'TeamHub-Customers.dc.html#customer=pat-lindgren', only: 'owner' },
{ id: 'a1', kind: 'cust', ini: 'PL', who: 'Pat Lindgren', title: 'Pat Lindgren replied', text: gc ? 'The reply is in the customer thread, which the office and sales answer.' : '“Signed the agreement yesterday. When can you start?”', job: 'P-1039', when: '9:36 am', href: 'TeamHub-Customers.dc.html#customer=pat-lindgren', reply: 'P-30' },
{ id: 'a2', kind: 'ment', to: 'carson', ini: 'EL', who: 'Eli', title: 'Eli mentioned you in P-1043 notes', text: '“@Carson the garage is a separate roof”', job: 'P-1043', when: '9:05 am', href: 'Tools.dc.html#tool-notes&note=p1043-inspection', reply: true },
{ id: 'a3', kind: 'team', ini: 'JA', who: 'Jaran', title: 'Jaran’s phone has 4 photos waiting since Fri 4:52 pm', text: 'Site photos for P-1036: driveway, side gate and two possible dumpster spots. He is off today.', job: 'P-1036', when: 'Fri 4:52 pm', href: 'Survey2-Project.dc.html#job=P-1036&tab=photos', reply: true },
{ id: 'a4', kind: 'money', ini: '$', who: 'Chris Jensen', title: owner ? 'Deposit settled · ' + usd(2530) : 'Payment recorded · P-1036', text: owner ? 'Chris Jensen’s deposit check 2291 was recorded for P-1036.' : 'A payment was recorded on P-1036. Payment amounts are for the Owner.', job: 'P-1036', when: 'Fri 5:10 pm', href: owner ? 'Project-Payments.dc.html#job=P-1036&s=ledger' : 'Survey2-Project.dc.html#job=P-1036' },
{ id: 'a5', kind: 'team', ini: 'GA', who: 'Gabe', title: 'Gabe moved P-1041 to Proposal', text: 'Quote v1 handed over by email by Gabe, Fri 5:20 pm.', job: 'P-1041', when: 'Fri 5:20 pm', href: 'Survey2-Quote.dc.html#job=P-1041', reply: true },
{ id: 'ap1', kind: 'appr', ini: 'GA', who: 'Gabe', title: owner ? (coOk ? 'Change order v3 for P-1036 approved' : 'Change order v3 for P-1036 needs your approval') : 'Change order v3 for P-1036: sent to Carson for approval · Fri 4:40 pm', text: 'Customer asked for a ridge vent in place of the six box vents. Prepared by Gabe.', job: 'P-1036', when: 'Fri 4:40 pm', href: 'Project-Production.dc.html#job=P-1036&s=changes', approve: owner && !coOk },
{ id: 'ap2', kind: 'appr', ini: 'CD', who: 'Carson', title: b41.approved ? 'Quote v' + ((story()['1041.approved'] || {}).v || 2) + ' for P-1041 approved' : r41.length ? 'Quote v2 for P-1041 is blocked: ' + r41.length + (r41.length === 1 ? ' reason' : ' reasons') : 'Quote v2 for P-1041 waits for approval', text: r41.length && !b41.approved ? r41.join(' ') : (b41.garageSq ? 'Garage measured.' : 'Garage left off v2.') + ' Pitch add-on set.', job: 'P-1041', when: 'Fri 5:40 pm', href: 'Survey2-Quote.dc.html#job=P-1041&s=versions' },
{ id: 'ap3', kind: 'appr', ini: 'CD', who: 'Carson', title: 'Carson approved quote v1 for P-1041 with a typed price', text: 'Approved Fri Nov 13, 4:55 pm. Superseded at 5:40 pm.', job: 'P-1041', when: 'Fri 4:55 pm', href: 'Survey2-Quote.dc.html#job=P-1041&s=versions' },
{ id: 'pa1', kind: 'paper', ini: 'CD', who: 'Carson', title: 'P-1039 SD window ends Mon 2:10 pm', text: 'The SD right to cancel runs 72 elapsed hours from execution. Times are Central.', job: 'P-1039', when: 'Fri 2:10 pm', href: 'Project-Agreement.dc.html#job=P-1039&s=clocks', clock: 'sd' },
{ id: 'pa2', kind: 'paper', ini: 'CD', who: 'Carson', title: 'P-1039 FTC window ends Tue 11:59 pm', text: 'Saturdays count; Sunday and the holiday table do not. Times are Central.', job: 'P-1039', when: 'Fri 2:10 pm', href: 'Project-Agreement.dc.html#job=P-1039&s=clocks', clock: 'ftc' },
{ id: 'a6', kind: 'paper', ini: 'PL', who: 'Pat Lindgren', title: 'Agreement executed for Pat and Sam Lindgren', text: 'Cancellation windows run until Tue 11:59 pm.', job: 'P-1039', when: 'Fri 2:10 pm', href: 'Project-Agreement.dc.html#job=P-1039' },
{ id: 'pa3', kind: 'paper', ini: 'CD', who: 'Carson', title: 'Executed-copy link for Pat Lindgren works until the end of Nov 30', text: 'Handed over by email by Carson, Fri 2:20 pm.', job: 'P-1039', when: 'Fri 2:20 pm', href: 'Project-Agreement.dc.html#job=P-1039&s=log' },
{ id: 'mo2', kind: 'money', ini: '$', who: 'Carson', title: 'P-1032 progress check held by the mortgage company · ' + usd(6480), text: 'Held since Thu Nov 12.', job: 'P-1032', when: 'Thu Nov 12', href: 'Project-Payments.dc.html#job=P-1032&s=ledger', only: 'owner' }];
// A sent document names its path (D62): "Quote v2 sent by email by Gabe" when the app sent it, "… handed over by email" or "by text" otherwise.
// Rows come from the K8 delivery records (kitDelSeed: the seed and the story kitDel.<row id>) and from the story facts sentByApp.<document id>
// and handedOver.<document id> that no record carries. Status, channel, who (by) and when (at) come from the record (K8); the note is the fallback.
const sentRow = (id, docId, note, tail, r) => { const d = DOCS.find((x) => x.id === docId), m = String(note || '').match(/^(Sent|Handed over) (by email|by text|in person) by ([^,]+), ([^·]+?)\s*(?:·\s*(.*))?$/) || (r && r.by && r.at ? ['', '', '', '', '', ''] : null);
if (!d || !m) return null; if (r) { m[1] = r.channel === 'Email from the app' ? 'Sent' : 'Handed over'; m[2] = /^Text/.test(r.channel) ? 'by text' : /^Paper/.test(r.channel) ? 'in person' : 'by email'; if (r.by && PEOPLE[r.by]) m[3] = PEOPLE[r.by].name.split(' ')[0]; if (r.at) m[4] = r.at; } const p = Object.keys(PEOPLE).map((k) => PEOPLE[k]).find((x) => x.name.split(' ')[0] === m[3]) || me, v = (d.label.match(/ v(\d+)/) || [])[1];
return { id, kind: 'cust', ini: p.init, who: m[3], title: d.kind + (v ? ' v' + v : '') + ' ' + (m[1] === 'Sent' ? 'sent' : 'handed over') + ' ' + m[2] + ' by ' + m[3], text: tail || m[5] || d.label, job: d.job, when: m[4].trim().replace(/^Nov 14, /, '').replace(/^Nov 13, /, 'Fri '), href: this.shJobHref(d.job) }; };
const recs = (this.kitDelSeed ? this.kitDelSeed() : []).filter((r) => r.doc);
const facts = Object.keys(s).filter((k) => /^(sentByApp|handedOver)\./.test(k) && typeof s[k] === 'string'), now = (r) => facts.some((k) => s[k] === r.note) || /^(Nov 14|\d)/.test(r.at || '');
const recRow = (r) => sentRow('del-' + r.id, r.doc, r.note, r.label + ' · ' + r.channel + ' · ' + r.status + (r.why ? ': ' + r.why : ''), r);
// A record the story also carries as a fact, or stamped today (at "Nov 14, …"), was sent now: one row, at the top, built from the record. Seed records stay at the bottom.
const fresh = facts.filter((k) => !recs.some((r) => r.note === s[k])).map((k) => sentRow(k, k.replace(/^\w+\./, ''), s[k])).concat(recs.filter(now).map(recRow)).filter(Boolean);
const filed = recs.filter((r) => !now(r)).map(recRow).filter(Boolean);
// Money documents made in the walk (C2, moneyDocs: story moneyDoc.<id>): one Owner-only row each, newest at the top.
const cap = (x) => String(x || '').charAt(0).toUpperCase() + String(x || '').slice(1).toLowerCase();
Object.keys(JOBS).forEach((jid) => moneyDocs(jid).filter((d) => !d.reg).forEach((d) => { const p = Object.keys(PEOPLE).map((k) => PEOPLE[k]).find((x) => x.name.split(' ')[0] === String(d.by || '').split(' ')[0]) || PEOPLE.carson, amt = usd(d.kind === 'Invoice' && typeof d.asks === 'number' ? d.asks : d.amount), inst = String(d.inst || '').toLowerCase();
A.unshift({ id: 'md-' + d.id, kind: 'money', only: 'owner', ini: p.init, who: d.by || p.name, job: d.job, when: String(d.at || d.on || '').replace(/^Nov 14, /, ''), href: 'Project-Payments.dc.html#job=' + d.job + '&s=documents',
title: d.kind === 'Receipt' ? 'Payment settled · ' + amt + ' · ' + inst : d.kind === 'Credit memo' ? 'Credit memo created · ' + amt + ' off the ' + inst + ' invoice' : cap(inst) + ' invoice created for ' + d.job + ' · ' + amt,
text: d.kind + ', ' + d.job + (d.why ? ' · ' + d.why : '') + ' · ' + d.id }); }));
A.unshift.apply(A, fresh); A.push.apply(A, filed);
const ok = (a) => { if (a.only === 'owner') return owner; if (a.kind === 'money') return owner || (sales && own(a.job, who));
if (a.kind === 'ment') return a.to === me.id; if (R === 'gc') return a.kind === 'team' || (a.kind === 'cust' && own(a.job, who) && !/^(d|sentByApp|handedOver)/.test(a.id)); if (a.kind === 'cust' || a.kind === 'appr' || a.kind === 'paper') return owner || own(a.job, who); return true; };
return A.filter(ok);
}
pgNeeds() {
const st = this.state || {}, who = st.shWho, me = person(who), s = st.shStory || {};
const N = [
{ id: 'n-photos', what: '4 photos waiting on Jaran’s phone since Fri 4:52 pm', job: 'P-1036', owner: 'jaran', step: 'Open the crew phone on Wi-Fi. The photos upload by themselves; nothing is lost while they wait.', still: 'Jaran’s phone is offline. The 4 photos stay on it.', href: 'Survey2-Project.dc.html#job=P-1036&tab=photos' },
{ id: 'n-carson', what: '1 photo waiting on Carson’s phone since Oct 24', job: 'P-1039', owner: 'carson', step: 'Open Rooftec on Carson’s phone on Wi-Fi to send it.', still: 'Carson’s phone has not checked in since 9:40 am.', href: 'Survey2-Project.dc.html#job=P-1039&tab=photos' },
{ id: 'n-price', what: 'Daily price check today 5:00 am found no price list to read', job: null, owner: 'carson', step: 'Prices stay as captured from the stores’ online listings on Nov 15. Enter new prices in the Pricebook by hand.', still: 'The check found no price list again.', href: 'Pricebook.dc.html#tab=suppliers' },
{ id: 'n-backup', what: 'Backup 3:17 am today: no off-site copy yet', job: null, owner: 'carson', step: 'Set up the off-site copy in Settings, Data and backups. Until then phones keep every photo.', still: 'The backup ran again; the off-site copy is still not set up.', href: 'Settings.dc.html#data' },
{ id: 'n-restore', what: 'Restore check has not been run', job: null, owner: 'carson', step: 'Name a second person in Settings, Data and backups, then run the restore check.', still: 'No second person is named yet.', href: 'Settings.dc.html#data' }];
Object.keys(s).filter((k) => k.indexOf('notice.') === 0 && s[k] && s[k].text).forEach((k) => N.unshift({ id: k, what: String(s[k].text), job: null, owner: 'carson', step: 'Open it, fix what stopped it, then send it again.', still: 'It has not gone through.', href: String(s[k].href || 'Tools.dc.html#tool-inbox') }));
return N.filter((n) => me.role === 'owner' || ((st.pgNaWho || {})[n.id] || n.owner) === me.id);
}
pgAudit() {
const s = (this.state || {}).shStory || {}, add = [];
Object.keys(s).forEach((k) => { const v = s[k]; if (!v) return; let m;
if ((m = k.match(/^lead\.(P-\d+)$/))) add.push(['Today ' + NOW.time, (PEOPLE[v.soldBy] || {}).name || OWNER, 'Created lead ' + m[1] + ' (' + (v.source || 'no source') + ')']);
else if (/^visit\.\d+$/.test(k)) add.push(['Today ' + NOW.time, (PEOPLE[v.who] || {}).name || OWNER, (v.moved ? 'Moved ' : 'Saved ') + String(v.kind || 'visit').toLowerCase() + ', ' + v.date + ', ' + v.start + (v.job ? ' · ' + v.job : '')]);
else if ((m = k.match(/^(\d{4})\.rescheduled$/))) add.push(['Today ' + NOW.time, OWNER, 'Rescheduled P-' + m[1] + ': ' + v.line]);
else if ((m = k.match(/^grant\.(\w+)\.(\w+)$/))) add.push(['Today ' + NOW.time, OWNER, 'Turned ' + (v ? 'on' : 'off') + ' “' + ((GRANTS.find((g) => g.id === m[2]) || {}).label || m[2]) + '” for ' + ((PEOPLE[m[1]] || {}).name || m[1])]);
else if ((m = k.match(/^export\.(.+)$/))) add.push(['Today ' + v, OWNER, 'Exported ' + (m[1] === 'company' ? 'every record and photo' : m[1])]);
else if ((m = k.match(/^setting\.(.+)$/))) add.push(['Today ' + NOW.time, OWNER, 'Set ' + m[1]]); });
Object.keys(JOBS).forEach((jid) => moneyDocs(jid).filter((d) => !d.reg).forEach((d) => { const p = Object.keys(PEOPLE).map((k) => PEOPLE[k]).find((x) => x.name.split(' ')[0] === String(d.by || '').split(' ')[0]) || PEOPLE.carson, amt = usd(d.kind === 'Invoice' && typeof d.asks === 'number' ? d.asks : d.amount), inst = String(d.inst || '').toLowerCase();
add.unshift(['Today ' + String(d.at || NOW.time).replace(/^Nov 14, /, ''), p.name, d.kind === 'Receipt' ? 'Recorded the ' + inst + ' payment on ' + d.job + ' as settled, ' + amt : d.kind === 'Credit memo' ? 'Created a credit memo on ' + d.job + ', ' + amt + ' off the ' + inst + ' invoice' : 'Created the ' + inst + ' invoice for ' + d.job + ', ' + amt]); }));
return add.concat([
['Fri Nov 13, 5:10 pm', OWNER, 'Recorded the P-1036 deposit, check 2291'], ['Fri Nov 13, 4:55 pm', OWNER, 'Approved quote v1 for P-1041 with a typed price'],
['Fri Nov 13, 4:40 pm', 'Gabe', 'Prepared change order v3 for P-1036'], ['Fri Nov 13, 2:10 pm', OWNER, 'Recorded the P-1039 agreement as executed'],
['Thu Nov 12, 2:30 pm', OWNER, 'Published work order v1 for P-1036'], ['Thu Nov 12', 'Jaran', 'Recorded the P-1036 purchase, West store order 4471'],
['Tue Nov 10, 9:02 am', OWNER, 'Approved quote v3 for P-1039'], ['Mon Nov 9, 10:40 am', 'Gabe', 'Changed an inspection answer on P-1041'],
['Thu Nov 5', OWNER, 'Entered Pricebook prices'], ['Wed Nov 4, 9:02 am', OWNER, 'Released the P-1036 order hold by Owner override']]).map((r) => ({ when: r[0], who: r[1], what: r[2] }));
}
pgLeadFiled(pid) { const f = this._pgFiling; this._pgFiling = null; if (f) this.setState({ pgFiled: Object.assign({}, (this.state || {}).pgFiled, { [f]: pid }) }); }

pageVals() {
const st = this.state || {}, S = () => this.state || {}, set = (o) => this.setState(o), who = st.shWho, me = person(who), R = me.role, owner = R === 'owner', gc = R === 'gc', sales = R === 'sales';
const pn0 = this.shPanel(), empty = !!(this.props || {}).emptyStates, off = this.shOffline(), story0 = st.shStory || {};
const pn = { ready: pn0.ready && !empty, first: pn0.first || (empty && pn0.ready), loading: pn0.loading, unavailable: pn0.unavailable, retry: pn0.retry };
const leads = may(who, 'leads') === 'do';
const tools = this.pgTools(who), tool = tools.some((t) => t[0] === st.pgTool) ? st.pgTool : 'cal';
const out = { pgAsOf: off, pgTabs: tools.map((t, i) => ({ id: 'pg-tab-' + t[0], label: t[1], icon: t[2], on: tool === t[0] ? 'true' : 'false', ti: tool === t[0] ? '0' : '-1', pick: () => { if (S().pgTool !== t[0]) this.pgGo(t[0]); },
key: (e) => { const n = tools.length, j = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key]; if (j === undefined) return; e.preventDefault(); this.pgGo(tools[j][0], true); } })),
pgTabId: 'pg-tab-' + tool, pgIsCal: tool === 'cal', pgIsNotes: tool === 'notes', pgIsTasks: tool === 'tasks', pgIsInbox: tool === 'inbox', pgIsStats: tool === 'stats',
pgMenuAnch: (() => { const a = st.shAnch || { left: 16, top: 120 }; let W = 1440; try { W = document.documentElement.clientWidth || window.innerWidth; } catch (e) {} return W <= 600 ? 'left:8px;right:8px;top:' + Math.round(a.top) + 'px' : 'left:' + Math.round(Math.max(8, Math.min(a.left, W - 328))) + 'px;top:' + Math.round(a.top) + 'px;max-width:320px'; })(),
pgXLink: st.shPop === 'PG-LINKJOB' ? 'true' : 'false', pgXMention: st.shPop === 'PG-MENTION' ? 'true' : 'false', pgXLists: st.shPop === 'PG-LISTS' ? 'true' : 'false',
pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgRetry: pn.retry, pgLeads: leads, pgOwner: owner, pgNotGc: !gc, pgOff: off };
const pw = (list) => { const p = panel(list) || { what: 'the list', first: '' }; return { first: p.first, loading: 'Loading ' + p.what + '…', un: p.what.replace(/^the /, '').replace(/^./, (c) => c.toUpperCase()) + ' cannot be shown right now. That is not the same as none.' }; };

// ---- Calendar
const evs = this.pgEvents(), wk = st.pgWk === 'next' ? 'next' : 'this', cv = st.pgCv === 'day' ? 'day' : 'week';
const dayIx = Number.isInteger(st.pgDay) ? st.pgDay : (wk === 'this' ? 6 : 1);
const DN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], HRS = ['Off', '8–5:30', '8–5:30', '8–5:30', '8–5:30', '8–5:30', '9–5'];
const chips = this.pgChips();
const mkEv = (e) => { const c = this.shStepColor(e.step), dash = e.state === 'Tentative' || e.state === 'Proposed' || e.state === 'Booking request';
return { time: e.at, title: e.title, parts: e.title.split(/(P-\d{4})/).filter(Boolean).map((t) => ({ t, c: /^P-\d{4}$/.test(t) ? 'pg-nb' : '' })), sub: e.note + (e.addr && e.note.indexOf(e.addr) < 0 ? ' · ' + e.addr : ''), c, state: e.state, cls: (dash ? ' is-dash' : '') + (e.off ? ' is-off' : '') + (e.overdue ? ' is-late' : '') + (e.past && !e.off ? ' is-past' : ''),
aria: e.title + ', ' + e.date + (e.atFull ? ', ' + e.atFull : '') + (e.end ? ' to ' + e.end : '') + ', ' + e.state, open: (x) => this.pgEvOpen(e, x) }; };
const cols = DN.map((n, d) => { const date = wk === 'this' ? WEEK[d].date : 'Nov ' + (15 + d), today = wk === 'this' && d === 6;
const items = evs.filter((e) => e.wk === wk && e.d === d).sort((a, b) => (!a.atFull) - (!b.atFull) || this.pgMin(a.atFull) - this.pgMin(b.atFull)).map(mkEv);
const ch = wk === 'next' ? chips.filter((c) => c.d === d).map((c) => ({ label: c.label, isClock: !!c.clock && !gc, isLink: !c.clock || gc ? !!c.href : false, isText: !!c.clock && gc, href: c.href || '', aria: c.label + ', ' + n + ' ' + date + ', all day', go: (x) => this.kitClockOpen(c.clock, x) })) : [];
return { w: n.slice(0, 3), n: date.split(' ')[1], hours: HRS[d], cls: today ? ' is-today' : '', items, none: !items.length && !ch.length, chips: ch, anyChip: ch.length > 0, label: n + ', ' + date + (today ? ', today' : ''),
on: d === dayIx ? 'true' : 'false', pick: () => { if (S().pgDay !== d) set({ pgDay: d }); } }; });
const nEv = evs.filter((e) => e.wk === wk).length;
Object.assign(out, { pgWkThis: wk === 'this' ? 'true' : 'false', pgWkNext: wk === 'next' ? 'true' : 'false', pgCvDay: cv === 'day' ? 'true' : 'false', pgCvWeek: cv === 'week' ? 'true' : 'false',
pgPickThis: () => { if (S().pgWk !== 'this') set({ pgWk: 'this', pgDay: 6 }); }, pgPickNext: () => { if (S().pgWk !== 'next') set({ pgWk: 'next', pgDay: 1 }); },
pgPickDay: () => { if (S().pgCv !== 'day') set({ pgCv: 'day' }); }, pgPickWeek: () => { if (S().pgCv !== 'week') set({ pgCv: 'week' }); },
pgCols: cv === 'day' ? [cols[dayIx]] : cols, pgDays: cols, pgIsDay: cv === 'day', pgWeekCls: cv === 'day' ? ' is-day' : '',
pgCalRange: cv === 'day' ? (wk === 'this' && dayIx === 6 ? 'Today, Saturday Nov 14' : DN[dayIx] + ', ' + (wk === 'this' ? WEEK[dayIx].date : 'Nov ' + (15 + dayIx))) : wk === 'this' ? 'Week of Nov 8 to 14' : 'Week of Nov 15 to 21',
pgCalCount: nEv + (nEv === 1 ? ' event' : ' events') + (wk === 'next' && chips.length ? ' · ' + chips.length + ' dates' : '') + ' · Times are Central',
pgCalFirst: pw('Calendar (Tools)'), pgNewAppt: (e) => this.pgApptOpen(e), pgCanAdd: this.pgApptOk() });
// Event popover (PG-EV)
const ev = evs.find((e) => e.id === st.pgEv) || null;
if (ev) {
const j = ev.job ? JOBS[ev.job] : null, isID = ev.kind === 'Install' || ev.kind === 'Delivery', future = !ev.past && !ev.off, mine = ev.job ? own(ev.job, who) : owner || sales;
const canVisit = leads && (owner || mine) || gc && !!ev.job && ev.kind === 'Closeout walk', today = ev.wk === 'this' && ev.d === 6;
const acts = { resched: future && !ev.todo && !ev.book && (isID ? owner || gc : ev.visit && canVisit), cancel: future && !ev.todo && !isID && ev.visit && canVisit,
arrived: today && future && ['First visit', 'Roof inspection', 'Closeout walk'].indexOf(ev.kind) >= 0 && canVisit && !(st.pgArrived || {})[ev.id] && !(st.shStory || {})['eventArrived.' + ev.id],
confirm: future && (ev.state === 'Proposed' ? canVisit : ev.state === 'Tentative' ? owner || gc : false),
record: !ev.off && (ev.past || today) && ['First visit', 'Roof inspection'].indexOf(ev.kind) >= 0 && canVisit && !!j && ['leads', 'inspection', 'quote', 'proposal'].indexOf(j.step) >= 0 };
// The typed cancel reason shows on the cancelled event (row C2).
const evG = (st.pgEvGone || {})[ev.id], evWhy = evG && evG !== 'Cancelled' ? evG : (st.shStory || {})['eventWhy.' + ev.id] || '';
const line = ev.kind + ' · ' + ev.date + (ev.atFull ? ', ' + ev.atFull : '') + (ev.end ? ' to ' + ev.end : '') + ' · ' + (ev.job || '1408 E Aspen Ridge Pl');
Object.assign(out, { pgE: { title: ev.title, when: ev.date + (ev.atFull ? ', ' + ev.atFull + (ev.end ? ' to ' + ev.end : '') + ' Central' : ''), who: ev.ppl, addr: ev.addr || (j && j.where ? j.where : 'No address on file'),
state: ev.state === 'Cancelled' ? 'Cancelled' + (evWhy ? ': ' + evWhy : '') : ev.state, stCls: 'pg-st' + (ev.off ? ' is-off' : ev.state === 'Confirmed' ? ' is-ok' : ev.state === 'To-do' ? '' : ' is-dash'), kind: ev.kind, hasJob: !!ev.job, job: ev.job ? ev.job + ' · ' + step(this.kitStepNow(ev.job)).name : '', jc: this.shStepColor(ev.step), href: ev.job ? this.shJobHref(ev.job) : '',
delivery: ev.delivery ? 'Delivery ' + ev.delivery : '', arrivedLine: (st.pgArrived || {})[ev.id] || (st.shStory || {})['eventArrived.' + ev.id] || '', noActs: !Object.keys(acts).some((k) => acts[k]), acts },
pgEResched: (e) => { if (isID) this.kitOpen('P-76', e, {}, { kitResch: { job: ev.job, what: ev.kind === 'Delivery' ? 'delivery' : 'install' } }); else this.kitOpen('P-20', e, {}, { kitAppt: { resched: true, kind: ev.kind, job: ev.job || '', who: ev.who || me.id, date: ev.date, start: ev.atFull, end: ev.end } }); },
pgECancel: (e) => this.kitReasonOpen({ title: 'Cancel ' + ev.title, label: 'Why it is cancelled', confirm: 'Cancel the event', hint: line + '. The time opens again; the entry stays, struck through.', offAct: 'Cancelling an event' }, e, (r, t) => {
const was = story()['eventState.' + ev.id], wasWhy = story()['eventWhy.' + ev.id]; story('eventState.' + ev.id, 'Cancelled'); story('eventWhy.' + ev.id, t || r || '');
set({ pgEvGone: Object.assign({}, S().pgEvGone, { [ev.id]: t || r || 'Cancelled' }), shStory: story() }); this.shToast('Cancelled: ' + ev.title, () => { story('eventState.' + ev.id, was || false); story('eventWhy.' + ev.id, wasWhy || false); const m = Object.assign({}, S().pgEvGone); delete m[ev.id]; set({ pgEvGone: m, shStory: story() }); }); }),
pgEArrived: () => { if (off) return; const t = ev.job === 'P-1045' ? STORY_TIMES['1045.arrived'] : 'Arrived ' + NOW.time; if (ev.job) story(ev.job.slice(2) + '.arrived', t); story('eventArrived.' + ev.id, t); set({ pgArrived: Object.assign({}, S().pgArrived, { [ev.id]: t }), shStory: story() }); this.shClose(true); this.shToast(t + ' · ' + ev.title, null, true); },
pgEConfirm: () => { if (off) return; story('eventState.' + ev.id, 'Confirmed'); set({ pgEvState: Object.assign({}, S().pgEvState, { [ev.id]: 'Confirmed' }), shStory: story() }); this.shClose(true); this.shToast('Confirmed: ' + ev.title, () => { story('eventState.' + ev.id, false); const m = Object.assign({}, S().pgEvState); delete m[ev.id]; set({ pgEvState: m, shStory: story() }); }); },
pgERecord: (e) => this.kitOpen('P-102', e, {}, { kitVisit: { job: ev.job, visit: line } }) });
} else out.pgE = { acts: {} };
// Event types, booking contact, availability, bookings
const TYPES = [['insp', 'Roof inspection', 45, 'Gabe, Eli', 'inspection', 'inspection'], ['est', 'Estimate review', 30, 'Gabe, Carson', 'estimate', 'quote'], ['walk', 'Closeout walk', 60, 'Jaran, Carson', 'closeout-walk', 'closeout']];
const bk = st.shBooking || '', bt = st.pgBkTab || 'up';
const BK = { up: [['Roof inspection · Mon Nov 16, 9:00 am', 'P-1044 · 1408 Willow Way · Eli · proposed', 'inspection'], ['Estimate review · Mon Nov 16, 3:30 pm', 'P-1041 · 4812 S Larkspur Ave · Gabe', 'quote']],
pend: bk ? [] : [['Roof inspection · Tue Nov 17, 4:00 pm', '1408 E Aspen Ridge Pl · matches no job · booked Fri 7:42 pm', 'inspection']],
past: [['First visit · Wed Nov 11, 2:00 pm', 'P-1044 · Eli', 'leads'], ['Estimate review · Tue Nov 10, 11:30 am', 'P-1039 · Gabe', 'quote'], ['Roof inspection · Tue Nov 10, 9:00 am', 'P-1043 · Eli', 'inspection']] };
if (bk === 'accepted') BK.up = BK.up.concat([['Roof inspection · Tue Nov 17, 4:00 pm', '1408 E Aspen Ridge Pl · accepted', 'inspection']]);
const bkMsg = { accepted: 'Accepted. On the calendar for Tue Nov 17, 4:00 pm.', declined: 'Declined. The time is open again.', resched: 'Marked to reschedule. Offer a new time when you reply.' }[bk] || '';
const bkUndo = () => set({ shBooking: '' });
Object.assign(out, { pgTypes: TYPES.map((t) => ({ name: t[1], meta: t[2] + ' min · ' + t[3] + ' · /' + t[4], c: this.shStepColor(t[5]), on: (st.pgTypeOff || {})[t[0]] ? 'false' : 'true', aria: t[1] + ' bookable',
toggle: () => { const was = !(S().pgTypeOff || {})[t[0]]; set({ pgTypeOff: Object.assign({}, S().pgTypeOff, { [t[0]]: was }) }); this.shToast(t[1] + (was ? ' is off the booking page' : ' is bookable again'), () => set({ pgTypeOff: Object.assign({}, S().pgTypeOff, { [t[0]]: !was }) })); } })),
pgLink: COMPANY.bookingContact, pgCopyLabel: st.pgCopied ? 'Copied' : 'Copy booking contact', pgCopyAria: st.pgCopied ? 'Copied the booking contact' : 'Copy booking contact',
pgCopy: () => { try { const w = navigator.clipboard && navigator.clipboard.writeText(COMPANY.bookingContact); if (w && w.catch) w.catch(() => {}); } catch (e) {} set({ pgCopied: true }); this.shToast('Copied the booking contact'); clearTimeout(this._pgCopyT); this._pgCopyT = setTimeout(() => set({ pgCopied: false }), 2000); },
pgHours: [['Monday to Friday', '8:00 am to 5:30 pm'], ['Saturday', '9:00 am to 5:00 pm'], ['Sunday', 'Off'], ['Booking notice', '12 hours'], ['Most per day', '4 inspections']].map((h) => ({ d: h[0], t: h[1] })),
pgBkTabs: [['up', 'Upcoming'], ['pend', 'Pending'], ['past', 'Past']].map((b) => ({ label: b[1] + (b[0] === 'pend' && !bk ? ' · 1' : ''), on: bt === b[0] ? 'true' : 'false', pick: () => { if (S().pgBkTab !== b[0]) set({ pgBkTab: b[0] }); } })),
pgBkList: BK[bt].map((b) => ({ t: b[0], s: b[1], c: this.shStepColor(b[2]) })), pgBkNone: !BK[bt].length, pgBkNoneText: bt === 'pend' ? 'No booking requests waiting.' : 'Nothing here.',
pgBkPend: bt === 'pend', pgBkOpen: bt === 'pend' && !bk && !gc, pgBkRo: bt === 'pend' && !bk && gc, pgBkDone: bt === 'pend' && !!bk, pgBkMsg: bkMsg, pgBkAcc: bk === 'accepted', pgBkFiled: (st.pgFiled || {}).booking || '', pgBkFileShow: bk === 'accepted' && !(st.pgFiled || {}).booking && leads,
pgBkAccept: () => { if (off) return; set({ shBooking: 'accepted' }); this.shToast('Booking accepted: Tue Nov 17, 4:00 pm', bkUndo); },
pgBkDecline: (e) => this.kitReasonOpen({ title: 'Decline the booking request', label: 'Reason for declining', confirm: 'Decline', hint: 'Roof inspection, Tue Nov 17, 4:00 pm, 1408 E Aspen Ridge Pl. The time opens again.', offAct: 'Declining a booking' }, e, () => { set({ shBooking: 'declined' }); this.shToast('Booking request declined', bkUndo); }),
pgBkResched: () => { if (off) return; set({ shBooking: 'resched' }); this.shToast('Marked to reschedule', bkUndo); },
pgBkFile: (e) => { this._pgFiling = 'booking'; this.kitOpen('P-15', e, {}, { kitLeadPrefill: { source: 'Booking', address: '1408 E Aspen Ridge Pl' } }); } });

// ---- Notes
const q = String(st.pgNoteQ || '').trim().toLowerCase(), notes = this.pgNoteList().map((n) => Object.assign({}, n, { title: (st.pgTitles || {})[n.id] !== undefined ? st.pgTitles[n.id] : n.title }));
const hit = (n) => !q || (n.title + ' ' + (n.text || '') + ' ' + (n.meta || '') + ' ' + String((this._pgBody || {})[n.id] || this.pgSeed(n.id)).replace(/<[^>]+>/g, ' ')).toLowerCase().indexOf(q) >= 0;
const sel = notes.find((n) => n.id === st.pgNote) || notes[0] || null;
const nb = (n) => { const p = PEOPLE[n.who] || me; return { title: n.title || 'Untitled note', meta: n.meta, init: p.init, avs: p.avatar, on: sel && n.id === sel.id ? 'true' : 'false', pick: () => { if (S().pgNote !== n.id) set({ pgNote: n.id, pgSaved: '', pgFmt: {} }); } }; };
const pinned = notes.filter((n) => n.pinned && hit(n)).map(nb), recent = notes.filter((n) => !n.pinned && hit(n)).map(nb);
const CK = [['c1', 'Tarp the beds and the AC unit', true], ['c2', 'Magnet sweep at noon and end of day', false], ['c3', 'Photo every slope before the first sheet', false], ['c4', 'Confirm the dumpster swap', true]];
const fmt = st.pgFmt || {}, F = (k, cmd) => () => this.pgEdit(() => document.execCommand(cmd, false, null));
Object.assign(out, { pgNotesFirst: pw('Notes (Tools)'), pgNoteQ: st.pgNoteQ || '', pgNoteSearch: (e) => set({ pgNoteQ: e.target.value }),
pgPinned: pinned, pgRecent: recent, pgAnyPinned: pinned.length > 0, pgNoHit: !!q && !pinned.length && !recent.length, pgNoHitText: 'No note matches “' + String(st.pgNoteQ || '').trim() + '”.',
pgHasNote: !!sel, pgNoteTitle: sel ? sel.title : '', pgNoteMeta: sel ? (sel.meta || '') + ' · shared with the team' : '', pgNoteIsInstall: !!sel && sel.id === 'install-day',
pgSavedShow: st.pgSaved === 'saved', pgSavedText: off ? PANEL_WORDS.offline : 'Saved', pgEditing: st.pgSaved === 'editing',
pgNoteTitleIn: (e) => { const id = (S().pgNote); set({ pgTitles: Object.assign({}, S().pgTitles, { [id]: e.target.value }) }); this.pgTyped(); },
pgNoteInput: () => this.pgTyped(),
pgNewNote: () => { const id = 'n' + Date.now(); set({ pgNotesNew: [{ id, title: '', meta: me.name + ' · just now', who: me.id }].concat(S().pgNotesNew || []), pgNote: id, pgNoteQ: '', pgSaved: '', pgFmt: {} });
this._pgBody = this._pgBody || {}; this._pgBody[id] = ''; setTimeout(() => { const t = this.shEl('pg-note-title'); if (t) t.focus(); }, 30); },
pgFmtKeep: (e) => { if (e && e.preventDefault) e.preventDefault(); },
pgFmtB: F('bold', 'bold'), pgFmtI: F('italic', 'italic'), pgFmtS: F('strike', 'strikeThrough'), pgFmtH: () => this.pgEdit(() => document.execCommand('formatBlock', false, (S().pgFmt || {}).h ? 'p' : 'h3')),
pgFmtBOn: fmt.bold ? 'true' : 'false', pgFmtIOn: fmt.italic ? 'true' : 'false', pgFmtSOn: fmt.strike ? 'true' : 'false', pgFmtHOn: fmt.h ? 'true' : 'false',
pgLinkOpen: (e) => this.shOpen('PG-LINKJOB', e.currentTarget), pgMentionOpen: (e) => this.shOpen('PG-MENTION', e.currentTarget),
pgLinkJobs: OPEN_JOBS.filter((id) => owner || own(id, who) || sales).map((id) => { const j = JOBS[id], s = step(j.step);
return { label: id + ' · ' + (j.addr || j.where), pick: () => { this.shClose(true); setTimeout(() => this.pgEdit(() => document.execCommand('insertHTML', false, '<span class="tl-jobchip" contenteditable="false" style="--c:' + s.color + '"><i></i>' + id + ' · ' + (j.addr || 'no address yet') + '</span>&nbsp;')), 40); } }; }),
pgPeople: ['carson', 'allen', 'gabe', 'eli', 'jaran'].filter((p) => !gone(p)).map((p) => ({ label: PEOPLE[p].name + ' · ' + PEOPLE[p].roleName, pick: () => { this.shClose(true); setTimeout(() => this.pgEdit(() => document.execCommand('insertHTML', false, '<span class="tl-mention" contenteditable="false">@' + PEOPLE[p].name.replace(/ D\.$/, '') + '</span>&nbsp;')), 40); } })),
pgChecks: CK.map((c) => { const on = (st.pgChecks || {})[c[0]] !== undefined ? st.pgChecks[c[0]] : c[2]; return { t: c[1], on: on ? 'true' : 'false', cls: on ? 'is-done' : '', toggle: () => set({ pgChecks: Object.assign({}, S().pgChecks, { [c[0]]: !on }) }) }; }) });

// ---- Tasks (shares the rail's task state: shTasks, shTaskDone, shTk, shTaskDraft)
const done = st.shTaskDone || {}, mine = st.shTk !== 'team', tv = st.pgTkView === 'board' ? 'board' : 'list';
const all = (st.shTasks || []).map((x) => ({ id: x.id, group: x.group || 'today', title: x.title, job: x.job, due: x.due || 'Today', who: x.who || me.id, added: true })).concat(TASKS);
const isDone = (x) => (done[x.id] !== undefined ? done[x.id] : x.group === 'done');
const fromNext = (x) => !!x.job && !!JOBS[x.job] && String(JOBS[x.job].next || '').toLowerCase().indexOf(x.title.toLowerCase().split(' ').slice(0, 3).join(' ')) === 0;
const mkT = (x) => { const j = x.job ? JOBS[x.job] : null, s = j ? step(j.step) : step(x.step || 'opportunity-leads'), p = PEOPLE[x.who] || me, nx = fromNext(x);
return { cbId: 'pg-tk-' + x.id, title: x.title, job: x.job ? x.job + ' · ' + s.name : '', hasJob: !!x.job, c: s ? s.color : '#8A97A6', due: x.due, who: p.name, init: p.init, avs: p.avatar, next: nx, done: isDone(x) ? 'true' : 'false', cls: isDone(x) ? ' is-done' : '', aria: (isDone(x) ? 'Done: ' : 'Mark done: ') + x.title,
toggle: (e) => { const was = isDone(x), b = e && e.currentTarget; set({ shTaskDone: Object.assign({}, S().shTaskDone, { [x.id]: !was }) });
if (!was && nx && leads && own(x.job, who)) { this._pgP26 = 'pg-tk-' + x.id; this.kitOpen('P-26', b, {}, { kitFor: x.job, kitP26: 'done' }); return; }
if (!was) this.shToast('Task done: ' + x.title, () => set({ shTaskDone: Object.assign({}, S().shTaskDone, { [x.id]: false }) })); } }; };
const vis = all.filter((x) => (!mine || x.who === me.id) && (!gc || x.who === me.id || (x.job && own(x.job, who))));
const G = [['overdue', 'Overdue', 'color:var(--alert-ink)'], ['today', 'Today', ''], ['later', 'Coming up', ''], ['done', 'Done', '']].map((g) => {
const its = vis.filter((x) => (g[0] === 'done' ? isDone(x) : !isDone(x) && x.group === g[0])).map(mkT);
return { name: g[1], style: g[2], any: its.length > 0, none: !its.length, n: its.length + (g[0] === 'done' ? ' done' : ' open'), items: its }; });
const draft = String(st.shTaskDraft || '');
const addTask = () => { if (this.shOffline()) return; const v = String(S().shTaskDraft || '').trim();
if (!v) { set({ pgTaskErr: 'Type a task first.' }); const i = this.shEl('pg-task-in'); if (i) i.focus(); return; }
const m = v.match(/#(P-\d{4})/), job = S().pgTaskJob || (m && JOBS[m[1]] ? m[1] : null), due = String(S().pgTaskDue || '').trim() || 'Today', id = 'a' + Date.now();
set({ shTasks: [{ id, title: v.replace(/\s*#P-\d{4}/, ''), job, who: me.id, due, group: /^today/i.test(due) ? 'today' : 'later' }].concat(S().shTasks || []), shTaskDraft: '', pgTaskJob: '', pgTaskDue: 'Today', pgTaskErr: '' });
this.shToast('Task added', () => set({ shTasks: (S().shTasks || []).filter((x) => x.id !== id) })); };
const QL = st.pgList === 'counsel' ? QUESTIONS.counsel : st.pgList === 'cpa' ? QUESTIONS.cpa : null;
Object.assign(out, { pgTasksFirst: pw('Tasks (Tools)'), pgTkMine: mine ? 'true' : 'false', pgTkTeam: mine ? 'false' : 'true', pgTkPickMine: () => { if (S().shTk === 'team') set({ shTk: 'mine' }); }, pgTkPickTeam: () => { if (S().shTk !== 'team') set({ shTk: 'team' }); },
pgTvList: tv === 'list' ? 'true' : 'false', pgTvBoard: tv === 'board' ? 'true' : 'false', pgTvIsList: tv === 'list', pgTvIsBoard: tv === 'board',
pgTvPickList: () => { if (S().pgTkView === 'board') set({ pgTkView: 'list' }); }, pgTvPickBoard: () => { if (S().pgTkView !== 'board') set({ pgTkView: 'board' }); },
pgTaskPh: 'Add a task… try “Call Pat tomorrow #P-1039”', pgTaskDraft: draft, pgTaskTyped: !!draft.trim(), pgTaskErr: st.pgTaskErr || '', pgTaskErrOn: st.pgTaskErr ? 'true' : 'false', pgTaskAddOff: off,
pgTaskInput: (e) => set({ shTaskDraft: e.target.value, pgTaskErr: '' }), pgTaskAdd: addTask, pgTaskKey: (e) => { if (e.key === 'Enter') { e.preventDefault(); addTask(); } },
pgTaskJob: st.pgTaskJob || '', pgTaskJobs: [{ v: '', label: 'No job' }].concat(OPEN_JOBS.filter((id) => owner || sales || own(id, who)).map((id) => ({ v: id, label: id + ' · ' + (JOBS[id].addr || JOBS[id].where) }))),
pgTaskJobPick: (e) => set({ pgTaskJob: e.target.value }), pgTaskDue: st.pgTaskDue === undefined ? 'Today' : st.pgTaskDue, pgTaskDueIn: (e) => set({ pgTaskDue: e.target.value }),
pgTaskGroups: G, pgTaskNone: !vis.length, pgIsList: !QL, pgIsQ: !!QL,
pgListsLabel: st.pgList === 'counsel' ? 'Counsel questions' : st.pgList === 'cpa' ? 'CPA questions' : 'Lists',
pgListsOpen: (e) => this.shOpen('PG-LISTS', e.currentTarget),
pgListItems: [['tasks', 'Tasks', ''], ['counsel', 'Counsel questions', QUESTIONS.counsel.length], ['cpa', 'CPA questions', QUESTIONS.cpa.length]].map((l) => ({ label: l[1], n: l[2] ? String(l[2]) : '', checked: (st.pgList || 'tasks') === l[0] ? 'true' : 'false', on: (st.pgList || 'tasks') === l[0],
pick: () => { this.shClose(); if ((S().pgList || 'tasks') !== l[0]) set({ pgList: l[0] }); } })),
pgQTitle: st.pgList === 'cpa' ? 'CPA questions' : 'Counsel questions', pgQSub: (QL || []).length + ' questions · the same list as Settings, Getting ready · Owner only',
pgQRows: (QL || []).map((r, i) => ({ n: String(i + 1), q: r[0], holds: 'Holds back: ' + r[1] })), pgQBack: () => { set({ pgList: 'tasks' }); setTimeout(() => { const b = this.shEl('pg-lists-b') || this.shEl('pg-task-in'); if (b) b.focus(); }, 30); }, pgQWho: st.pgList === 'cpa' ? 'the CPA' : 'counsel' });

// ---- Activity
const acts = this.pgActs(), af0 = st.pgActF || 'all';
const FL = (gc ? [['all', 'All'], ['cust', 'Customers'], ['team', 'Team'], ['ment', 'Mentions'], ['need', 'Needs attention']] : [['all', 'All'], ['cust', 'Customers'], ['team', 'Team'], ['ment', 'Mentions'], ['appr', 'Approvals'], ['paper', 'Paperwork']].concat(owner ? [['money', 'Money']] : []).concat([['need', 'Needs attention']]).concat(owner ? [['audit', 'Audit']] : []));
const af = FL.some((f) => f[0] === af0) ? af0 : 'all';
const AV = { CD: PEOPLE.carson.avatar, AL: PEOPLE.allen.avatar, GA: PEOPLE.gabe.avatar, EL: PEOPLE.eli.avatar, JA: PEOPLE.jaran.avatar, PL: 'background:#EAF5EE;color:#0B6B33', $: 'background:#E7F6EC;color:#0B6B33' };
const ad = st.shActDone || {}, list = acts.filter((a) => af === 'all' || a.kind === af);
const rows = list.map((a) => { const s = step(this.kitStepNow(a.job)) || step('leads');
return { ini: a.ini, icos: AV[a.ini], title: a.title, meta: a.when + ' · ' + a.job + ' · ' + s.name, sel: st.pgActSel === a.id ? 'true' : 'false', cls: ad[a.id] ? ' is-done' : '', aria: a.title + ', ' + a.when + (ad[a.id] ? ', done' : ''),
pick: () => { if (S().pgActSel !== a.id) set({ pgActSel: a.id }); } }; });
const A = acts.find((a) => a.id === st.pgActSel && (af === 'all' || a.kind === af)) || null, aRo = !!A && gc && A.kind === 'cust';
const needs = this.pgNeeds(), nres = st.pgNaRes || {}, ntry = st.pgNaTry || {}, nbusy = st.pgNaBusy || {};
const nRows = needs.map((n) => { const w = (st.pgNaWho || {})[n.id] || n.owner, r = nres[n.id];
return { what: n.what, job: n.job || '', hasJob: !!n.job, owner: 'Owner of this: ' + (PEOPLE[w] || me).name, step: n.step, href: n.href, tried: ntry[n.id] || '', resolved: !!r, open: !r, resLine: r ? 'Resolved by ' + r.by + ', ' + NOW.time + ': ' + r.text : '',
canAssign: owner && !r, canResolve: !r && (owner || w === me.id), retryLabel: nbusy[n.id] ? 'Retrying…' : 'Retry', retryOff: off || !!nbusy[n.id], offLine: off,
assignAria: 'Who owns: ' + n.what, whoOpts: ['carson', 'allen', 'gabe', 'eli', 'jaran'].filter((p) => !gone(p) || p === w).map((p) => ({ v: p, label: PEOPLE[p].name + (gone(p) ? ' · access ended' : ''), sel: p === w })), whoV: w,
assign: (e) => { const v = e.target.value, prev = (S().pgNaWho || {})[n.id]; set({ pgNaWho: Object.assign({}, S().pgNaWho, { [n.id]: v }) }); this.shToast(PEOPLE[v].name + ' owns this now', () => set({ pgNaWho: Object.assign({}, S().pgNaWho, { [n.id]: prev }) })); },
retry: () => { if (this.shOffline() || (S().pgNaBusy || {})[n.id]) return; set({ pgNaBusy: Object.assign({}, S().pgNaBusy, { [n.id]: true }) });
setTimeout(() => set({ pgNaBusy: Object.assign({}, S().pgNaBusy, { [n.id]: false }), pgNaTry: Object.assign({}, S().pgNaTry, { [n.id]: 'Tried again at ' + NOW.time + '. ' + n.still }) }), 700); },
resolve: (e) => this.kitReasonOpen({ title: 'Mark resolved', label: 'What fixed it', confirm: 'Mark resolved', hint: n.what + '. The row stays in Activity, marked resolved.', offAct: 'Marking it resolved' }, e, (rs, t) => {
set({ pgNaRes: Object.assign({}, S().pgNaRes, { [n.id]: { by: me.name, text: t || rs } }) }); this.shToast('Marked resolved', () => { const m = Object.assign({}, S().pgNaRes); delete m[n.id]; set({ pgNaRes: m }); }); }) }; });
const aud = this.pgAudit();
Object.assign(out, { pgActFirst: af === 'need' ? Object.assign(pw('Activity (Tools)'), { first: 'Nothing needs attention.' }) : pw('Activity (Tools)'), pgActFilters: FL.map((f) => ({ label: f[1] + (f[0] === 'need' && !pn.first && needs.filter((n) => !nres[n.id]).length ? ' · ' + needs.filter((n) => !nres[n.id]).length : ''), on: af === f[0] ? 'true' : 'false', pick: () => { if ((S().pgActF || 'all') !== f[0]) set({ pgActF: f[0], pgActSel: '' }); } })),
pgActFeed: af !== 'need' && af !== 'audit', pgActNeed: af === 'need', pgActAudit: af === 'audit' && owner, pgActRows: rows, pgActNone: !rows.length,
pgNeedRows: nRows, pgNeedNone: !nRows.length, pgAuditRows: aud, pgAuditNote: 'Every create, change, role change and export. Role changes: none recorded. Nothing here can be edited.',
pgAd: !!A, pgAdNone: !A && af !== 'need' && af !== 'audit' });
if (A) { const s = step(this.kitStepNow(A.job)) || step('leads'), canReply = (A.reply === true) || (A.reply === 'P-30' && owner && this.shHas('P-30')), sent = !!(st.shActSent || {})[A.id], dr = (st.shActDraft || {})[A.id] || '';
const send = () => { if (this.shOffline() || !String(((S().shActDraft || {})[A.id]) || '').trim()) return; set({ shActSent: Object.assign({}, S().shActSent, { [A.id]: true }), shActDone: Object.assign({}, S().shActDone, { [A.id]: true }) }); this.shToast('Reply sent to ' + A.who); };
Object.assign(out, { pgA: { title: A.title, when: A.when, who: A.who, ini: A.ini, icos: AV[A.ini], job: A.job + ' · ' + s.name, c: s.color, text: A.text, href: aRo ? this.shJobHref(A.job) : A.href, done: !!ad[A.id], notDone: !ad[A.id] && !aRo,
inline: canReply && A.reply === true && !sent, p30: canReply && A.reply === 'P-30', sent, draft: dr, noSend: off || !dr.trim(), approve: !!A.approve, clock: !!A.clock && !gc, replyAria: 'Reply to ' + A.who },
pgAMark: () => { set({ shActDone: Object.assign({}, S().shActDone, { [A.id]: true }) }); this.shToast('Marked done: ' + A.title, () => set({ shActDone: Object.assign({}, S().shActDone, { [A.id]: false }) })); },
pgAInput: (e) => set({ shActDraft: Object.assign({}, S().shActDraft, { [A.id]: e.target.value }) }), pgASend: send, pgAKey: (e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } },
pgAP30: (e) => this.shOpen('P-30', e.currentTarget), pgAApprove: (e) => this.kitOpen('P-84', e, {}, { kitAppr: { job: 'P-1036', v: 3, kind: 'co' } }), pgAClock: (e) => this.kitClockOpen(A.clock, e) }); }
else out.pgA = {};

// ---- Website (6.4a figures kept; the revenue line follows 0.4)
const site = WEBSITE[st.shSite || 0], rg = st.pgRange || '7d', k = site.vis / 38, f = (n) => Math.max(1, Math.round(n * k)), filed = story0.leadFiled || '';
const K7 = [['Visitors', f(412), '+9%'], ['Visits', f(468), '+7%'], ['Views', f(1293), '+11%'], ['Bounce rate', '43%', '−2 pts', true], ['Visit duration', '1m 46s', '+12s']];
const KT = [['Visitors', site.vis, site.dv], ['Views', site.views, site.dvi], ['Bounce rate', site.bounce, site.db, true], ['Visit duration', site.dur, site.dd]];
const kp = rg === 'today' ? KT : rg === '7d' ? K7 : K7.map((x) => [x[0], 'unknown', '']);
const VIEWS = [164, 190, 151, 176, 233, 258, 121], VIS = [52, 61, 48, 57, 74, 82, 38], vmax = Math.max.apply(null, VIEWS), sp = site.spark, smax = Math.max.apply(null, sp) || 1;
const meter = (arr) => arr.map((p) => ({ path: p[0], n: f(p[1]), w: Math.round(p[1] / arr[0][1] * 100) + '%' }));
const revOn = !!(st.shRev || {})[R] && may(who, 'amounts') !== 'none';
const REQ = [{ id: 'r1', site: 0, when: 'Today 9:15 am', today: true, where: 'East side, area only', asked: '“Hail last night. Can someone look at the roof?”', wait: 'Waiting 57 min', late: true, form: 'Quote form' },
{ id: 'r3', site: 1, when: 'Fri Nov 13, 6:20 pm', where: 'East side, area only', asked: 'Storm-repair form, after the Nov 13 hail', wait: 'After hours: the clock started Sat 9:00 am', replied: 'Replied in 14 min · Eli, 9:14 am', form: 'Storm-repair form' },
{ id: 'r4', site: 1, when: 'Fri Nov 13, 8:05 pm', where: 'Brandon, area only', asked: 'Storm-repair form, after the Nov 13 hail', wait: 'After hours: the clock started Sat 9:00 am', replied: 'Replied in 22 min · Eli, 9:22 am', form: 'Storm-repair form' }];
const reqs = REQ.filter((r) => rg !== 'today' || r.today).map((r) => { const pid = (r.id === 'r1' ? filed : '') || (st.pgFiled || {})[r.id] || '', handled = !!(st.pgReqDone || {})[r.id];
return { when: r.when, site: WEBSITE[r.site].name + ' · ' + r.form, where: r.where, asked: r.asked, wait: r.replied || (r.late && (pid || handled) ? r.wait.replace(/^Waiting/, 'Waited') : r.wait), late: !!r.late && !pid && !handled, waitCls: r.late && !pid && !handled ? 'pg-wait is-late' : 'pg-wait',
state: pid ? 'Filed as ' + pid : handled ? 'Handled' : r.replied ? 'Replied, not filed' : 'Not filed', stCls: pid || handled ? 'pg-st is-ok' : 'pg-st is-dash', canFile: !pid && !handled && leads, canReply: !handled && !r.replied && leads, canHandle: !pid && leads, handleLabel: handled ? 'Undo handled' : 'Mark handled',
file: (e) => { this._pgFiling = r.id; this.kitOpen('P-15', e, {}, { kitLeadPrefill: { source: 'Website form', area: r.where.replace(/, area only$/, '') + (r.where.indexOf('Brandon') === 0 ? '' : ', Sioux Falls') } }); },
reply: (e) => this.kitOpen('MSG', e, {}, { kitMsgFor: { job: null, cust: 'web-' + r.id, to: { name: 'The ' + r.where.replace(/, area only$/, '').toLowerCase() + ' requester', consent: { call: 'unknown', text: 'unknown', email: 'yes' } }, text: 'Hi, this is ' + (me.role === 'owner' ? 'Carson' : me.name) + ' with ' + COMPANY.name + '. Thanks for writing about the hail. We can look at the roof. What address and time work for you?' } }),
handle: () => { const was = !!(S().pgReqDone || {})[r.id]; set({ pgReqDone: Object.assign({}, S().pgReqDone, { [r.id]: !was }) }); if (!was) this.shToast('Marked handled: ' + r.when, () => set({ pgReqDone: Object.assign({}, S().pgReqDone, { [r.id]: false }) })); } }; });
Object.assign(out, { pgSiteName: site.name, pgSiteLive: site.live, pgSiteNext: () => set({ shSite: (S().shSite || 0) ? 0 : 1 }),
pgRanges: [['today', 'Today'], ['7d', '7 days'], ['30d', '30 days']].map((r) => ({ label: r[1], on: rg === r[0] ? 'true' : 'false', pick: () => { if ((S().pgRange || '7d') !== r[0]) set({ pgRange: r[0] }); } })),
pgKpis: kp.map((x) => ({ label: x[0], v: x[1], d: x[2] ? x[2] + (rg === 'today' ? ' vs last Saturday' : ' vs the week before') : '30-day figures are not on file', dcls: !x[2] ? '' : (x[3] ? x[2][0] === '−' : x[2][0] === '+') ? 'rt-up' : 'rt-dn' })),
pgChartWeek: rg === '7d', pgChartToday: rg === 'today', pgChart30: rg === '30d',
pgBars: VIS.map((v, i) => ({ v: f(VIEWS[i]), d: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Today'][i], hv: Math.round(VIEWS[i] / vmax * 100) + '%', hu: Math.round(v / vmax * 100) + '%' })),
pgHourBars: sp.map((v) => ({ h: Math.round(Math.max(v, 0.15) / smax * 100) + '%', v: String(v) })),
pgChartAria: rg === 'today' ? 'Views per hour today on ' + site.name + ', ' + site.views + ' so far' : 'Views and visitors per day this week on ' + site.name,
pgReqShow: !filed && !(st.pgFiled || {}).r1 && !(st.pgReqDone || {}).r1 && !(st.shSite || 0) && leads, pgReqFile: (e) => { this._pgFiling = null; this.kitOpen('P-15', e, {}, { kitLeadPrefill: { source: 'Website form', area: 'East side, Sioux Falls' } }); }, pgReqFiled: filed ? 'Filed as ' + filed + ' in Leads' : '',
pgFunnel: [['Landed on the site', 412], ['Opened the quote form', 46], ['Submitted it', 3]].map((x, i, a) => ({ t: x[0], n: f(x[1]), pct: i ? Math.round(x[1] / a[i - 1][1] * 1000) / 10 + '%' : '', w: Math.max(2, Math.round(x[1] / a[0][1] * 100)) + '%' })),
pgRevShow: owner || revOn, pgRevOn: revOn, pgRevOff: owner && !revOn, pgRevPill: revOn ? 'Show revenue totals on' : 'Owner only', pgRevLineOn: MONEY.website.on, pgRevLineOff: MONEY.website.off, pgSiteOn: !pn.first,
pgPages: meter([['/', 168], ['/hail-damage', 94], ['/get-a-quote', 61], ['/reviews', 44], ['/financing', 27]]), pgRefs: meter([['Web search', 251], ['Direct', 91], ['Social media', 45], ['Neighborhood forum', 25]]),
pgDevices: [['Phone', 64], ['Desktop', 31], ['Tablet', 5]].map((d) => ({ path: d[0], n: d[1], w: d[1] + '%' })), pgLocs: meter([['Sioux Falls, SD', 248], ['Brandon, SD', 61], ['Harrisburg, SD', 39], ['Tea, SD', 22], ['Sioux City, IA', 14]]),
pgGoals: [['Quote form submitted', 3, '0.7%'], ['Booking page opened', 9, '2.2%'], ['Phone number tapped', 5, '1.2%']].map((g) => ({ t: g[0], n: g[1], c: g[2] + ' of visitors' })),
pgReqs: reqs, pgReqNone: !reqs.length, pgReqFirst: pw('Inquiries (Tools)') });
return out;
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
