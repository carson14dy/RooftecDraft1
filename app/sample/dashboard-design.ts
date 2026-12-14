// The sample build's Dashboard board (Artboard-brj7) (logic move, 2026-12-14). The design's own logic for the pinned Artboard-brj7.dc.html, relocated here from
// app/ui/legacy/Artboard-brj7.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  storeGet, storeSet, story, LEADS, BUILDINGS, role, person, may,
  PEOPLE, COUNTS, GROUPS, step, MESSAGES, QUICK_UNKNOWN, gone, own,
  JOBS, WEEK, moneyNow, usd, contractNow, COMING, STEPS, OPEN_JOBS,
  MONEY, panel, PANEL_WORDS, NOW,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Artboard-brj7.dc.html', title: 'Rooftec dashboard', nav: 'dashboard', frame: null, tab: null, defaultJob: null, area: 'dashboard' };
// PAGE end

export function sampleDashboard(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's name is the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Dashboard (B01a): the pipeline strip, the schedule from WEEK, productivity, projects, the Opportunity leads map (K17) and the Team Hub card.
// Filing the website request (P-15) writes leadFiled; every count on this page reads it from the story store.
// B01b: Waiting on you / Sent for approval, Paperwork dates, the revenue line under the viewer's role switch, the four role views,
// panelState on the Schedule and Projects lists, and the startFresh tweak (clears rooftec.story.v1).
pageState() { return { pgDay: 6, pgView: storeGet('rooftec.dash.view') === 'week' ? 'week' : 'day', pgDone: {}, pgSort: 0, pgSortMsg: '', pgHide: {}, pgMatch: '', pgBookLead: '', pgMatchQ: '', pgMatchPick: '', pgPin: null, pgOpp: null }; }
pgMount() { this.pgFresh(); this.pgScroll(); }
pgUpdate(p, pp) { const s = this.state || {}; if ((this.props || {}).startFresh && !(pp || {}).startFresh) this.pgFresh(); if (s.pgDay !== p.pgDay || s.pgView !== p.pgView) this.pgScroll(); if (p.shPop === 'P-15' && s.shPop !== 'P-15') this._pgFromBooking = false;
// Quick settings opened from the hint: turning the Owner's totals on removes the hint, so focus goes to the revenue line.
if (p.shPop === 'P-08' && !s.shPop) setTimeout(() => { const a = document.activeElement; if (a && a !== document.body) return; const el = this.shEl('pg-rev-paid') || this.shEl('pg-rev-set') || this.shEl('prod-h'); if (el) el.focus(); }, 0);
// A popup that completed a to-do row removed its button: focus the row's link (Week) or the row itself (Day).
if (p.shPop && !s.shPop && this._pgFocus) { const aid = this._pgFocus; this._pgFocus = '';
setTimeout(() => { const a = document.activeElement; if (a && a !== document.body) return; const el = this.shEl('ag-' + aid) || this.shEl(aid); if (el) el.focus(); }, 0); } }
// startFresh tweak: every artboard reads the story store, so clearing it starts the whole walk again from the registry.
pgFresh() { if (!(this.props || {}).startFresh) return; storeSet('rooftec.story.v1', null); this.setState({ shStory: story(), pgDone: {}, pgGone: {}, pgMatch: '', pgBookLead: '' }); }
pgReset() { this.setState({ pgDay: 6 }); try { window.scrollTo(0, 0); } catch (e) {} const h = this.shEl('pg-h1'); if (h) h.focus(); }
// Day view shows the picked day from its first hour; Week view scrolls the list to the picked day.
pgScroll() {
const run = (n) => { const st = this.state || {}, box = this.shEl('sv-wk'), sec = this.shEl('sv-day-' + st.pgDay);
if (!box || !sec) { if (n < 20) setTimeout(() => run(n + 1), 40); return; }
box.scrollTop = st.pgView === 'week' ? sec.offsetTop : 0;
// After a Week or day press on a phone, where the list grows instead of scrolling, bring the day into view on the page.
const press = this._pgPress; this._pgPress = false;
if (press && st.pgView === 'week' && box.scrollHeight <= box.clientHeight + 1) { let r = false; try { r = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {} try { sec.scrollIntoView({ block: 'start', behavior: r ? 'auto' : 'smooth' }); } catch (e) {} } };
setTimeout(() => run(0), 0);
}
// Filed leads in this walk (lead.<P> facts that are not callbacks) and the website request (leadFiled).
pgFiled() {
const f = (this.state || {}).shStory || story(), list = Object.keys(f).filter((k) => /^lead\.P-\d+$/.test(k) && f[k] && !f[k].callbackOf).map((k) => ({ id: k.slice(5), rec: f[k] }));
const web = f.leadFiled && f['lead.' + f.leadFiled] ? f.leadFiled : '';
return { list, web, webRec: web ? f['lead.' + web] : null };
}
pgLeadFiled(id) { this._pgFocus = this._pgRow || ''; if (this._pgFromBooking) { this._pgFromBooking = false; this.setState({ pgBookLead: id }); } }
pgMapPin(id, e) { this.shOpen('PG-PIN', e && e.currentTarget, { pgPin: id }); }
pgMapCfg() {
const st = this.state || {}, h = st.pgHide || {}, fl = this.pgFiled(), booked = !!(st.pgMatch || st.pgBookLead), marks = [];
const opp = (n, e) => this.shOpen('PG-OPP', e && e.currentTarget, { pgOpp: n });
LEADS.filter((l) => !l.building && l.pos).forEach((l) => {
const web = l.source === 'Website form', kind = web ? 'web' : 'book';
if (h[kind] || (l.n === 1 && fl.web) || (l.n === 2 && booked)) return;
marks.push({ x: l.pos[0], y: l.pos[1], cls: 'pg-mk-' + kind, popup: 'dialog', label: 'Opportunity lead, ' + l.short + ', ' + l.where + ', not filed', go: (e) => opp(l.n, e) }); });
if (!h.opp) BUILDINGS.forEach((b) => { const d = this.kitDoorOf(b.id), s = d && d.status ? d.status : b.status; if (s !== 'Interested') return;
marks.push({ x: b.x, y: b.y, cls: 'pg-mk-opp', popup: 'dialog', label: 'Opportunity lead, canvass door, building near ' + b.street + ' and ' + b.cross + '. Open the building', go: (e) => this.kitBldOpen(b.id, e, true) }); });
if (fl.web && !h.leads) { const p = LEADS[0].pos; marks.push({ x: p[0], y: p[1], t: fl.web.slice(2), cls: 'pg-mk-pin', popup: 'dialog', label: fl.web + ', Leads, east side, area only, filed today', go: (e) => this.shOpen('PG-PIN', e && e.currentTarget, { pgPin: fl.web }) }); }
return { title: '', card: false, pins: h.leads ? [] : ['P-1045', 'P-1046'], leads: false, buildings: false, index: false, hail: !h.hail, office: !h.office, source: '', marks, tools: [] };
}
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, R = role(who), owner = R === 'owner', gc = R === 'gc', off = this.shOffline();
const me = person(who), SF = st.shStory || story(), canLead = may(who, 'leads') === 'do', pn = this.shPanel(), reportsOn = may(who, 'reports') !== 'none';
const fl = this.pgFiled(), F = fl.web ? 1 : 0, nFiled = fl.list.length, booked = st.pgMatch || st.pgBookLead || '';
const name = (id) => (PEOPLE[id] || {}).name || id;
// ---- Pipeline strip: jobs in each step now (6.4) and how many entered each step in the chosen period (kept from this file).
const PER = this.shPeriodList(), pIdx = Math.max(0, PER.findIndex((x) => x[0] === st.shPeriod)), perWords = ['this month', 'last month', 'in the past 3 months', 'in the past 6 months', 'in the past year', 'in the past 5 years'][pIdx];
const UP = { 'opportunity-leads': [14, 31, 78, 171, 298, 1240], leads: [COUNTS.leadsFiledThisMonth, 13, 33, 74, 127, 534], inspection: [4, 9, 24, 55, 96, 402], quote: [3, 7, 18, 41, 71, 297], proposal: [2, 6, 15, 36, 64, 270], agreement: [1, 4, 10, 24, 43, 181],
materials: [1, 4, 10, 23, 42, 178], install: [1, 4, 9, 23, 41, 176], closeout: [1, 3, 9, 22, 40, 173], paid: [2, 3, 9, 21, 39, 170], 'follow-up': [2, 5, 14, 33, 61, 262], 'lost-dead': [2, 6, 15, 36, 66, 281] };
const interested = BUILDINGS.filter((b) => { const d = this.kitDoorOf(b.id); return (d && d.status ? d.status : b.status) === 'Interested'; }).length;
const oppN = LEADS.filter((l) => !l.building).length - F - (booked ? 1 : 0) + interested, leadsN = COUNTS.steps.leads + nFiled;
const nowOf = (s) => (s === 'opportunity-leads' ? oppN : s === 'leads' ? leadsN : COUNTS.steps[s]);
const short = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace('.0', '') + 'k' : String(n)), andList = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const pgTops = GROUPS.map((g) => {
const kids = g.steps.map((s) => ({ name: step(s).name, now: nowOf(s), up: UP[s][pIdx] })), multi = kids.length > 1, now = kids.reduce((a, k) => a + k.now, 0);
// The Leads group counts every lead that arrived this month (COUNTS: 7 filed + 12 not filed yet), so filing one moves one from not filed to filed and leaves the total.
const lead = g.id === 'leads' && pIdx === 0, upN = lead ? COUNTS.leadsEnteredThisMonth : kids.reduce((a, k) => a + k.up, 0);
const strip = g.strip ? g.strip.split(' · ') : null;
const upSr = upN.toLocaleString('en-US') + (multi ? ' stage entries ' : ' entered ') + perWords + (lead ? ' (' + (COUNTS.leadsFiledThisMonth + nFiled) + ' filed, ' + (upN - COUNTS.leadsFiledThisMonth - nFiled) + ' not filed yet)' : '');
const what = strip ? g.strip : andList(kids.map((k) => k.name)) + ': ' + now + (now === 1 ? ' job' : ' jobs') + ' now' + (multi ? ' (' + kids.map((k) => k.name + ' ' + k.now).join(', ') + ')' : '');
return { slug: g.id, sym: g.badge === 'leads' ? 'opportunity-leads' : g.badge, now, up: short(upN), upStyle: upN >= 1000 ? 'font-size:12px;letter-spacing:-.04em;gap:1px' : '', cls: g.exit ? 'sv-p5x' : '',
kids: strip ? [{ name: g.name, showN: false }, { name: strip[1], showN: false }] : kids.map((k) => ({ name: k.name, now: k.now, showN: multi })),
aria: what + '. ' + upSr + '. Open in the Pipeline tab', tip: lead ? 'Entered this month: ' + upN + ' (' + (COUNTS.leadsFiledThisMonth + nFiled) + ' filed, ' + (upN - COUNTS.leadsFiledThisMonth - nFiled) + ' not filed yet)' : 'Entered ' + perWords + ': ' + kids.map((k) => k.name + ' ' + k.up.toLocaleString('en-US')).join(' · ') }; });
// ---- Schedule: WEEK (6.7), plus the to-do rows this file carries for today that WEEK does not list.
const NOWH = 10.2, TODAY = 6, HOUR = 80, PAD = 10;
const hr = (s) => { const m = /^(\d+):(\d+)/.exec(s || ''); if (!m) return null; let h = +m[1]; if (h < 7) h += 12; return h + (+m[2]) / 60; };
const ap = (h) => (h < 12 ? ' am' : ' pm'), tm = (h) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); return ((hh + 11) % 12 + 1) + (mm ? ':' + (mm < 10 ? '0' : '') + mm : ''); };
const clock = (h) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); return ((hh + 11) % 12 + 1) + ':' + (mm < 10 ? '0' : '') + mm; };
const range = (a, b) => (ap(a) === ap(b) ? tm(a) + '–' + tm(b) + ap(b) : tm(a) + ap(a) + ' – ' + tm(b) + ap(b));
const FILE = { leads: 'Project-Lead', inspection: 'Project-Lead', quote: 'Survey2-Quote', proposal: 'Survey2-Quote', agreement: 'Project-Agreement', materials: 'Project-Materials', install: 'Project-Production', closeout: 'Project-Closeout' };
const KIND = { 'First visit': 'Project-Lead', 'Roof inspection': 'Project-Measure', 'Estimate review': 'Survey2-Quote', 'Quote call': 'Survey2-Quote', 'Closeout walk': 'Project-Closeout', Install: 'Project-Production', Delivery: 'Project-Materials' };
const linkOf = (it) => (it.kind === 'Canvass' ? 'Canvass.dc.html' : !it.job ? 'Tools.dc.html#tool-cal' : (KIND[it.kind] || FILE[it.step] || 'Survey2-Project') + '.dc.html#job=' + it.job);
const sentOf = { 'P-1041': !!SF['draftSent.morgan-tate'], 'P-1039': !!(SF['1039.replySent'] || SF['draftSent.pat-lindgren']) };
const GATE = { sent: 'Completes when the reply is sent. It cannot be ticked off by hand.', filed: 'Completes when the request is filed as a lead.', matched: 'Completes when the booking is matched to a job or filed as a lead.', measured: 'Completes when the garage measurement is saved.', set: 'Completes when the settings are set.' };
// row: the to-do whose button opened the popup; focus goes back to that row once the popup completes it.
const openLead = (e, row) => { this._pgRow = row || ''; this.kitOpen('P-15', e, {}, { kitLeadPrefill: { source: 'Website form', area: 'East side, Sioux Falls' } }); };
const openMatch = (e, row) => { this._pgRow = row || ''; this.shOpen('PG-MATCH', e && e.currentTarget, { pgMatchQ: '', pgMatchPick: '' }); };
const since = (MESSAGES.customers.find((m) => m.job === 'P-1041') || {}).at, wait = LEADS[0].wait;
// What each of today's to-dos opens, by its time in WEEK.
const TODO = { '7:00': { aid: 'td-draft', gate: 'sent', act: 'Review draft', href: 'TeamHub-Customers.dc.html#customer=morgan-tate', sub: 'The price question', chip: since ? 'Overdue since ' + since : '' },
'9:15': { aid: 'td-request', gate: 'filed', act: 'File as a lead', onAct: (e) => openLead(e, 'td-request'), sub: 'Not filed as a lead yet', chip: wait.charAt(0).toUpperCase() + wait.slice(1) },
'10:30': { gate: 'sent', act: 'Review draft', href: 'Survey2-Project.dc.html#job=P-1039&s=wait' }, '2:00': { act: 'Open lead', href: 'Project-Lead.dc.html#job=P-1044' } };
const setN = QUICK_UNKNOWN.reduce((a, g) => a + g[1].length, 0);
const EXTRA = [{ at: '12:00', job: 'P-1032', title: 'P-1032 pick the final photos for the closeout packet', note: 'Before the 3:00 pm closeout walk', step: 'closeout', todo: true },
{ at: '1:15', title: 'Booking request, Tue 4:00 pm', note: 'No job at this address yet.', step: 'opportunity-leads', todo: true, o: { aid: 'td-booking', gate: 'matched', act: 'Match to a job', onAct: (e) => openMatch(e, 'td-booking'), stage: 'Opportunity Leads, no job yet' } },
{ at: '4:00', job: 'P-1036', title: 'P-1036 confirm Wednesday’s delivery with the supplier', note: 'Before the 4:30 pm delivery check', step: 'install', todo: true },
{ at: '5:15', end: '6:15', job: 'P-1041', title: 'P-1041 measure the garage for proposal v2', note: 'Garage not measured.', step: 'proposal', todo: true, o: { gate: 'measured', act: 'Open proposal', href: 'Survey2-Quote.dc.html#job=P-1041', blk: true } },
{ at: '6:15', end: '7:30', title: 'Set the ' + setN + ' settings held at unknown', note: QUICK_UNKNOWN.map((g) => g[0] + ' ' + g[1].length).join(' · ') + '.', step: null, todo: true,
o: { aid: 'td-settings', gate: 'set', act: 'Open settings', href: 'Settings.dc.html#rates', stage: 'Settings, no stage', sub2: 'Carson sets ' + (setN - 1) + '. Counsel sets Mail grace.' } }];
const done = st.pgDone || {}, gone = st.pgGone || {}, T = this._pgOutT || (this._pgOutT = {});
// A to-do is ticked by the Owner, or by Sales and the Project manager on an own job; the General contractor reads this schedule.
const canTick = (it) => owner || (!gc && (it.job ? own(it.job, who) : it.who === me.id));
// A ticked row strikes, slides out (pg-out, 200 ms after a 360 ms pause; none under reduced motion) and leaves the list at 560 ms.
const toggle = (aid, title, dn) => { clearTimeout(T[aid]);
const set = (v, g, then) => this.setState({ pgDone: Object.assign({}, S().pgDone, { [aid]: v }), pgGone: Object.assign({}, S().pgGone, { [aid]: g }) }, then);
set(!dn, dn ? false : 'out'); if (!dn) T[aid] = setTimeout(() => set(true, true), 560);
this.shToast((dn ? 'Reopened: ' : 'Done: ') + title, () => { clearTimeout(T[aid]); set(dn, false, () => setTimeout(() => { const c = this.shEl('cb-' + aid); if (c) c.focus(); }, 0)); }); };
const dayGrid = (start, end) => { const y = (h) => Math.round((h - start) * HOUR) + PAD, hours = [];
for (let h = start; h <= end; h++) hours.push({ top: y(h) + 'px', half: (HOUR / 2) + 'px', hb: h < end ? '1px solid #E3E8EE' : '0', t: tm(h) + ap(h) });
return { y, hours, calH: (y(end) + PAD) + 'px' }; };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], view = st.pgView === 'week', SEL = Number.isInteger(st.pgDay) ? st.pgDay : TODAY;
const mk = (it, i, j, G) => {
const today = i === TODAY, past = i < TODAY, a = hr(it.at), b = it.end ? hr(it.end) : a + (it.todo ? 0.5 : 1), o = Object.assign({}, today ? TODO[it.at] || {} : {}, it.o || {});
if (!owner && o.gate === 'sent') o.act = '', o.href = '', o.sub2 = (o.sub || it.note ? '· ' : '') + 'Waiting on Carson.';
if (!canLead && o.onAct) o.act = '', o.onAct = null;
const sym = 'rts-' + (it.step || 'none'), stg = o.stage || (it.step ? step(it.step).name : 'Team'), href = o.href || linkOf(it), aid = o.aid || 'd' + i + '-' + j;
const id = it.job && it.title.indexOf(it.job + ' ') === 0 ? it.job : '', t = id ? it.title.slice(id.length + 1) : it.title;
const base = { a, aid, sym, stage: stg, when: clock(a) + ap(a), title: it.title, sub: o.sub || it.note || '', href, isItem: true, agLink: true, top: (G.y(a) + 1) + 'px', h: (G.y(b) - G.y(a) - 2) + 'px' };
if (!it.todo) return Object.assign(base, { isEv: true, t: it.title, span: range(a, b) });
const gate = o.gate || '', gdone = gate === 'filed' ? !!fl.web : gate === 'matched' ? !!booked : gate === 'sent' ? !!sentOf[it.job] : gate === 'measured' ? this.kitBl41().open.indexOf('Detached garage') < 0 : false;
const dn = gate ? gdone : aid in done ? !!done[aid] : past;
const r = Object.assign(base, { isTd: true, id, t, sub2: o.sub2 || '', blk: !!o.blk && !dn, tick: !gate && canTick(it), gateOpen: !!gate && !dn, gateDone: !!gate && dn, gateTip: GATE[gate] || '', doneTip: '',
act: o.act || '', isBtn: !!(o.act && o.onAct) && !dn, isLink: !!(o.act && !o.onAct) && !dn, onAct: o.onAct || null, busy: off && !!o.onAct, done: dn, ov: !dn && today && a < NOWH,
lines: Math.max(2, Math.floor((G.y(b) - G.y(a) - 4) / 18)), mark: a % 1 ? { top: (G.y(a) - 6) + 'px', t: clock(a) } : null, cbLabel: (dn ? 'Done: ' : 'Mark done: ') + it.title, toggle: () => toggle(aid, it.title, dn), ovText: o.chip || 'Overdue' });
if (o.onAct) r.agLink = !r.isBtn;
if (gate === 'measured' && dn) { r.doneTip = r.sub = (((SF['1041.leftOff'] || {})[2] || {})['Detached garage'] ? 'Garage left off v2' : 'Garage measured'); }
if (gate === 'sent' && dn) { r.doneTip = 'Reply sent'; r.sub = 'Reply sent'; r.sub2 = ''; }
if (gate === 'filed' && dn) { r.doneTip = 'Filed as a lead'; r.sub = 'Filed as a lead: ' + fl.web + ' · ' + name((fl.webRec || {}).accountable || 'eli'); r.href = 'Project-Lead.dc.html#job=' + fl.web; }
if (gate === 'matched' && dn) { r.doneTip = st.pgBookLead ? 'Filed as a lead' : 'Matched to a job'; r.sub = (st.pgBookLead ? 'Filed as a lead: ' : 'Matched to ') + booked; r.href = (st.pgBookLead ? 'Project-Lead' : FILE[(JOBS[booked] || {}).step] || 'Survey2-Project') + '.dc.html#job=' + booked; }
// A row on its way out takes no press; Undo in the toast brings it back.
r.leaving = gone[aid] === 'out';
r.cls = (dn ? 'sv-td-done' : r.ov ? 'sv-td-ov' : '') + (gone[aid] === 'out' ? ' pg-out' : ''); r.agCls = dn ? ' sv-agd' : '';
r.full = (id ? id + ' ' : '') + t + (r.ov ? '. ' + r.ovText : '') + (r.sub ? '. ' + r.sub : '') + (r.sub2 ? ' ' + r.sub2 : '');
return r; };
const vis = (it) => (it.o && it.o.aid === 'td-settings' ? owner : owner || gc || !it.job || own(it.job, who) || it.who === me.id);
const days = WEEK.map((d, i) => {
const today = i === TODAY, raw = (today ? d.items.concat(EXTRA).sort((x, y) => hr(x.at) - hr(y.at)) : d.items).filter(vis);
const starts = raw.map((x) => hr(x.at)), G = today ? dayGrid(10, 20) : dayGrid(8, 18);
const all = raw.map((it, j) => mk(it, i, j, G)).filter((x) => gone[x.aid] !== true), overdue = today ? all.filter((x) => x.isTd && x.a < NOWH) : [], items = today ? all.filter((x) => !(x.isTd && x.a < NOWH)) : all;
if (today) items.unshift({ isNow: true, a: NOWH });
const agenda = today ? all.slice() : all; if (today) agenda.splice(all.filter((x) => x.a < NOWH).length, 0, { isNow: true });
const n = all.length;
return { idx: i, sid: 'sv-day-' + i, head: d.day + ', ' + d.date, today, banner: today, overdue, hasOverdue: !view && overdue.length > 0, items, agenda, starts,
selCls: i === SEL ? ' is-sel' : '', marks: items.filter((x) => x.isTd && x.mark).map((x) => x.mark), count: n ? n + (n === 1 ? ' item' : ' items') : '', empty: !n,
showGrid: !view && n > 0, weekView: view && n > 0, hours: G.hours, calH: G.calH, nowTop: today ? G.y(NOWH) + 'px' : '0px', nowLine: today ? (G.y(NOWH) - 1) + 'px' : '0px', all };
});
const ovList = days[TODAY].overdue.filter((x) => x.ov), ovN = ovList.length;
const pgOvGo = () => { const first = ovList[0]; if (!first) return; this.setState({ pgDay: TODAY });
setTimeout(() => { const el = this.shEl((S().pgView === 'week' ? 'ag-' : 'act-') + first.aid) || this.shEl('cb-' + first.aid) || this.shEl(first.aid); if (el) { try { el.scrollIntoView({ block: 'nearest' }); } catch (x) {} el.focus(); } }, 80); };
const setView = (v) => { storeSet('rooftec.dash.view', v); this.setState({ pgView: v }); };
const BOARDS = { closing: [[['leads', 'Leads'], ['proposal', 'Prop.'], ['agreement', 'Agr.']], [2, 1, 0], 'Gabe, Eli and Carson this month, ranked by agreements, then proposals, then leads', Object.keys(COUNTS.board.closing).map((id) => [name(id), '', COUNTS.board.closing[id]])],
canvassing: [[['leads', 'Leads'], ['inspection', 'Insp.'], ['quote', 'Quote']], [0, 1, 2], 'Gabe, Eli and Carson this month, ranked by leads, then inspections, then quotes', [['Gabe', '', [3, 2, 1]], ['Eli', '', [3, 1, 1]], [OWNER, '', [0, 0, 0]]]],
crews: [[['materials', 'Mat.'], ['install', 'Install'], ['closeout', 'Closeout']], [2, 1, 0], 'General contractor this month, ranked by closeouts, then installs, then material orders. A job counts for whoever is assigned to it', [['Jaran', 'General contractor', [1, 1, 2]]]],
collecting: [[['closeout', 'Closeout'], ['paid', 'Paid', 'Payments taken, counted per job'], ['follow-up', 'Follow Up']], [1, 2, 0], 'Owner and Sales this month, ranked by payments taken, then follow-up calls, then closeouts. Counts of jobs, never dollars', [[OWNER, '', [2, 4, 0]], ['Gabe', '', [0, 0, 6]], ['Eli', '', [0, 0, 5]]]] };
// ---- Productivity (6.4a): counts only. "Leads filed" counts leads given a P-number.
// Sales read their own count beside each team figure (DATA COUNTS.productivitySales, in the order of the rows). A lead filed in this walk
// counts for its accountable person.
const mineOf = (p, i) => { const m = (COUNTS.productivitySales || {})[me.id]; if (R !== 'sales' || !m) return null;
return m[i] + (p[0] === 'Leads filed' ? fl.list.filter((x) => (x.rec || {}).accountable === me.id).length : 0); };
const PACE = 14 / 30, STAT = { 'Leads filed': 'leads', Inspections: 'leads', 'Proposals sent': 'bids', 'Agreements signed': 'agreement', Installs: 'install', 'Follow-up calls': 'closeout' };
const pgStats = COUNTS.productivity.map((p, i) => { const mine = mineOf(p, i), nov = (p[0] === 'Leads filed' ? COUNTS.leadsFiledThisMonth + nFiled : p[1]), oct = p[2], pct = Math.round(nov / oct * 100), behind = nov / oct < PACE, togo = Math.max(0, oct - nov);
const tip = behind ? togo + ' more by Nov 30 to match October' : 'On pace to match October', sr = nov + ' done, ' + oct + ' in October, ' + pct + ' percent of October, ' + (behind ? 'behind pace' : 'on pace');
return { name: p[0], big: String(nov), cmp: '/ ' + oct, note: behind ? togo + ' to match' : 'On pace', w: Math.min(100, pct) + '%', gap: Math.max(0, PACE * 100 - pct).toFixed(1) + '%', behind, tip, sr,
go: 'Pipeline.dc.html#stage-' + STAT[p[0]], hasMine: mine !== null, mine: String(mine), aria: p[0] + ': ' + sr + (mine !== null ? '. Yours: ' + mine : '') + '. ' + tip + '. Open in the Pipeline tab' }; });
const behindN = pgStats.filter((x) => x.behind).length;
// ---- Projects: the six last worked. Money by role (0.1 rule 3): the Owner sees the job's balance; Sales see the contract or estimate
// and the balance word on an own job, and on another job only who is accountable; the General contractor sees no amount.
const nm41 = (s) => (s === 'Detached garage' ? 'Garage' : s) + ' not measured';
const PJ = [['P-1001', 'Today', 'Survey2-Project.dc.html#job=P-1001', '', 'Next: ' + String(this.kitFrNext('P-1001').next || 'not set').toLowerCase(), ''],
['P-1039', 'Today', 'Survey2-Project.dc.html#job=P-1039', 'Materials held: unknown · Mail grace · CLK-6 · counsel', '', 'one-story house, attached two-car garage on the east side, both roof sections measured'],
['P-1041', 'Fri', 'Survey2-Quote.dc.html#job=P-1041', ((b) => (b.approved || (b.garage && b.addOn) ? '' : b.addOn ? b.open.map(nm41).join(' · ') : 'unknown · Pitch add-on · PRC-3 · Carson'))(this.kitBl41()), '', 'two-story house with a long front roof slope' + (this.kitBl41().open.indexOf('Detached garage') < 0 ? '' : '; the detached garage is a dashed outline because it is a draft, not measured')],
['P-1045', 'Today', 'Project-Lead.dc.html#job=P-1045', '', 'Next: ' + String(this.kitFrNext('P-1045').next || 'not set').toLowerCase(), ''],
['P-1043', 'Fri', 'Survey2-Quote.dc.html#job=P-1043', '', 'Next: ' + String(this.kitFrNext('P-1043').next || 'not set').toLowerCase(), ''],
['P-1036', 'Thu', 'Project-Production.dc.html#job=P-1036', 'Dumpster spot not set, needed by Wed Nov 18', '', 'long one-story ranch, one ridge, garage door at the east end'],
['P-1032', 'Wed', 'Project-Closeout.dc.html#job=P-1032', '', 'Due at sign-off', 'two-story house with a hip roof and a one-story garage wing on the west side']];
const owed = (id) => (moneyNow(id) || {}).outstanding;
// The contract in force (contractNow: applied change orders added); P-1041 v2 prints its approved price once stored (D112.1).
// Any approved version (1041.approved { v, price }) prints its own number; before that the line follows kitBl41, never a stale figure.
const ap41 = SF['1041.approved'] && typeof SF['1041.approved'] === 'object' ? SF['1041.approved'] : null, ap41p = ap41 && typeof ap41.price === 'number' ? ap41.price : null, b41m = this.kitBl41();
const est41 = ap41 ? 'Quote v' + (ap41.v || 2) + ' ' + usd(ap41p, true) + ', approved' : b41m.garage && b41m.addOn ? 'Quote v2 waits for approval' : b41m.garage || b41m.addOn ? 'Quote v2 unknown' : null;
const moneyOf = (j) => { const o = owed(j.id), cN = contractNow(j.id), apl = cN.cos.filter((c) => c.state === 'applied'), hasC = cN.amount !== null || apl.length > 0, cn = cN.amount, est = j.id === 'P-1041' && est41 ? est41 : j.knownSoFar ? usd(j.knownSoFar, true) + ' known so far, not a price' : 'No quote yet';
if (gc) return step(j.step).name;
if (owner) return o ? usd(o, true) + ' outstanding' : hasC ? usd(cn, true) + ' contract' : est;
if (!own(j, who)) return step(j.step).name + ' · accountable: ' + name(j.accountable);
return hasC ? usd(cn, true) + ' contract · ' + (o == null ? 'Unknown' : o ? 'Outstanding' : 'Paid') : est; };
const dueKey = (id) => { const t = days[TODAY].all.find((x) => x.a > NOWH && (x.id === id || (x.title || '').indexOf(id) >= 0)); if (t) return t.a; const c = COMING.findIndex((x) => x.job === id); return 100 + (c < 0 ? 50 : c); };
const SORTS = [['Last worked', (x, y) => x.i - y.i], ['Next action due', (x, y) => dueKey(x.id) - dueKey(y.id)], ['Stage', (x, y) => STEPS.findIndex((s) => s.id === x.sid) - STEPS.findIndex((s) => s.id === y.sid)]];
const so = SORTS[(st.pgSort || 0) % 3];
const punchOpen = (JOBS['P-1032'].punch || []).filter((x) => x.state === 'open').length;
const GCB = { 'P-1036': 'Readiness: ' + JOBS['P-1036'].readiness, 'P-1032': 'Closeout: ' + punchOpen + (punchOpen === 1 ? ' punch item open' : ' punch items open') };
const pgProjects = PJ.filter((p) => own(p[0], who)).slice(0, 6).map((p, i) => { const j = JOBS[p[0]], m = moneyOf(j), addr = j.addr || '', cust = j.ownBuilding ? j.customer || '' : '';
if (gc) p = [p[0], p[1], p[2], GCB[p[0]] || p[3], '', p[5]];
return { i, id: p[0], cust, addr, noAddr: !addr, when: p[1], go: p[2], blk: p[3], next: p[4], sid: j.step, stage: step(j.step).name, money: m, model: !!p[5], noModel: !p[5], mid: p[0].slice(2), alt: p[5] ? '3D model of ' + addr + ': ' + p[5] : '',
aria: p[0] + (cust ? ', ' + cust : '') + (addr ? ', ' + addr : ', no address yet') + ', ' + step(j.step).name + '. ' + [m, p[3] ? 'Blocker: ' + p[3] : '', p[4]].filter(Boolean).join('. ') + '. Last worked ' + p[1] + '.' }; }).sort(so[1]);
// ---- Map legend: each kind shows or hides on the map.
const h = st.pgHide || {}, hide = (k) => () => this.setState({ pgHide: Object.assign({}, S().pgHide, { [k]: !(S().pgHide || {})[k] }) });
const LEG = [['office', 'Office', 'pg-sw-office'], ['leads', 'Leads', 'pg-sw-leads'], ['opp', 'Opportunity', 'pg-sw-opp'], ['hail', 'Storm day Nov 13', 'pg-sw-hail'], ['ref', 'Referral or call', 'pg-sw-ref'], ['web', 'Website', 'pg-sw-web'], ['book', 'Booking', 'pg-sw-book']];
const refN = LEADS.filter((l) => l.source === 'Referral' && !l.pos).length;
const TIPS = { office: 'the office', leads: 'the jobs in Leads', opp: 'canvass doors marked Interested', hail: 'the Nov 13 hail path', ref: 'referral calls', web: 'website requests', book: 'booking requests' };
// ---- Popovers and the Match booking dialog.
const pinId = st.pgPin, pj = pinId ? (JOBS[pinId] || null) : null;
const pgPin = !pinId ? { id: '', stage: '', addr: '', dist: '', href: 'Project-Lead.dc.html' } : pj ? { id: pinId, stage: step(pj.step).name, addr: pj.addr || 'No address yet', dist: ((/(\d+ miles? [a-z]+)/.exec(pj.where || '') || [])[1] || '') + ' of the office', href: 'Project-Lead.dc.html#job=' + pinId }
: { id: pinId, stage: 'Leads', addr: 'East side, area only. No address yet.', dist: 'Filed today from the website request', href: 'Project-Lead.dc.html#job=' + pinId };
const L = LEADS.find((x) => x.n === st.pgOpp) || LEADS[0], web1 = L.n === 1;
const pgOpp = { title: L.short, text: web1 ? 'Area only, no address yet.' : L.where.charAt(0).toUpperCase() + L.where.slice(1) + '. Received ' + L.received + '.', wait: web1 ? 'Waiting 57 min' : L.wait.charAt(0).toUpperCase() + L.wait.slice(1),
waitCls: web1 ? 'kit-p pg-late' : 'kit-p kit-muted', canFile: web1 && !fl.web && canLead, canMatch: L.n === 2 && !booked && canLead };
const q = String(st.pgMatchQ || '').trim().toLowerCase();
const rows = OPEN_JOBS.map((id) => JOBS[id]).filter((j) => !q || [j.id, j.addr || '', j.where || '', j.customer].join(' ').toLowerCase().indexOf(q) >= 0)
.map((j) => ({ id: j.id, line: (j.addr || 'no address yet') + ' · ' + (j.customer || 'customer not entered') + ' · ' + step(j.step).name, on: st.pgMatchPick === j.id ? 'true' : 'false', pick: () => this.setState({ pgMatchPick: j.id }) }));
const pick = st.pgMatchPick || '';
// ---- Team Hub card: where each person is, the leaderboard (P-22, counts only) and unread chats.
const BL = this.shBoardList().map((b) => b[0]), BD = BOARDS[BL.indexOf(st.shBoard) >= 0 ? st.shBoard : BL[0]], main = BD[1][0];
const brd = BD[3].map((r) => [r[0], r[1], r[2].slice()]);
if (BD === BOARDS.closing || BD === BOARDS.canvassing) fl.list.forEach((x) => { const r = brd.find((b) => b[0] === name((x.rec || {}).accountable)); if (r) r[2][0] += 1; });
const W = (n) => (n ? 'font-weight:600' : 'font-weight:400;color:#4B5968');
const pgBoardRows = brd.sort((x, y) => { for (const i of BD[1]) if (y[2][i] !== x[2][i]) return y[2][i] - x[2][i]; return 0; })
.map((r, i) => ({ rank: r[2].some((n) => n > 0) ? i + 1 : '–', whoStyle: r[2].some((n) => n > 0) ? '' : 'font-weight:400;color:#4B5968', who: r[0], tag: r[1], hasTag: !!r[1], cells: r[2].map((n, c) => ({ n, style: c === main ? W(n) : 'font-weight:400' + (n ? '' : ';color:#4B5968') })) }));
const CREW = [['carson', 'CD', 'Checked in', 'office', 'since 7:40', 'background:#1E3A5F'], ['allen', 'AL', 'Not checked in', 'no check-in recorded today', '', 'border:1.5px dashed #5C6673'], ['gabe', 'GA', 'On the road', 'to P-1045', 'since 10:05', 'border:3px solid #15803D'],
['eli', 'EL', 'On site', 'east side canvass', 'since 9:15', 'background:#15803D'], ['jaran', 'JA', 'Off today', 'back Mon 7:00 am', '', 'border:1.5px dashed #5C6673']];
const CHATS = [['eli', '9:58 am', 'East side: two more doors want a look after the hail.', 3], ['jaran', 'Fri 4:52 pm', 'Trailer loaded. Need the dumpster spot.', 1], ['gabe', 'Fri', 'Kestrel Ct agreement is signed.', 2]];
// ---- Waiting on you (Owner; the Project manager: quote versions only) or Sent for approval (Sales, the General contractor).
const CO = JOBS['P-1036'].changeOrder, Q = JOBS['P-1041'], q1 = Q.versions[0], q2 = Q.versions[1], hm = (t) => String(t || '').replace(/^(\w{3}) \w{3} \d+, /, '$1 ');
const coApp = SF['1036.changeOrderApproved'], coRet = SF['1036.v3.returned'], qSub = SF['1041.submitted'], qApp = SF['1041.quoteApproved'] || (SF['1041.approved'] && 'Approved'), qRet = SF['1041.v2.returned'];
const appr = (v) => (typeof v === 'string' && /^Approved/.test(v) ? v : 'Approved'), subAt = typeof qSub === 'string' ? qSub.replace(/^Sent to Carson /, '') : '';
const prepBy = name(Q.soldBy), qHref = 'Survey2-Quote.dc.html#job=P-1041&s=versions', coHref = 'Project-Production.dc.html#job=P-1036&s=changes';
const row = (r) => Object.assign({ amount: '', what: '', status: '', ov: '', who: '' }, r, { aria: [r.kind, r.job, r.amount, r.what, r.status, r.ov, r.who].filter(Boolean).join(', ') + '. ' + r.go });
const grp = (head, rows, emptyText) => ({ head: head + ' · ' + rows.length, rows, empty: !rows.length, emptyText });
// Change-order change and state come from contractNow (DATA), printed in Production's words; approved keeps its stamp, returned its reason.
const cnCo = contractNow('P-1036').cos, coReg = CO ? cnCo[0] : null, coSt = CO ? cnCo.slice(1) : cnCo, waitS = (x) => x === 'sent' || x === 'pricing';
const COW = { draft: 'Draft', sent: 'Sent for approval', pricing: 'Sent for pricing and approval', approved: 'Approved', signed: 'Signed form on file', applied: 'Applied', returned: 'Returned', superseded: 'Superseded' };
const coWord = (c, ap, ret) => (c.state === 'approved' ? appr(ap) : c.state === 'returned' && ret ? 'Returned: ' + ret : c.state === 'sent' && ap === undefined ? 'Waiting on Carson' : COW[c.state] || 'Waiting on Carson');
const coWait = coReg ? waitS(coReg.state) : false, qWait = !!qSub && !qApp;
// Change orders after v3 live in Production's story keys 1036.changeOrders and 1036.coFacts (B14b); a General contractor's arrive without a price.
const coX = (Array.isArray(SF['1036.changeOrders']) ? SF['1036.changeOrders'] : []).filter((c) => c && typeof c === 'object').map((c, i) => { const x = (SF['1036.coFacts'] || {})[c.v] || {}, k = coSt[i] || { change: null, state: 'sent' };
return { c, ch: k.change, wait: waitS(k.state), status: coWord(k, x.approved || null, SF['1036.v' + c.v + '.returned']) }; });
// D63, D112.3: a Sales or Project manager change to a shared customer rate waits in the story as proposed.<ID>: { value, who, when } (who = first name), or a plain string.
const rateHref = 'Pricebook.dc.html#tab=rates', props = Object.keys(SF).filter((k) => /^proposed\./.test(k) && SF[k]).map((k) => { const v = SF[k], w = typeof v === 'object' ? v.who : (PEOPLE[String(v).toLowerCase()] || {}).name;
return { id: k.slice(9), by: (PEOPLE[String(w || '').toLowerCase()] || {}).name || w || '', when: typeof v === 'object' ? v.when || '' : '' }; });
const rateRow = (x, mine) => row({ kind: 'Rate change', job: x.id, what: 'Rate change proposed' + (x.by ? ' by ' + x.by : ''), status: mine ? 'Waiting on Carson' : '', who: x.when, go: mine ? 'Open' : 'Review', href: rateHref, by: x.by });
const qRow = row({ kind: 'Quote v2', job: 'P-1041', what: ap41p !== null ? 'Total: ' + usd(ap41p) : b41m.garage && b41m.addOn ? 'Ready to approve' : 'Total: unknown', who: 'from ' + prepBy + (subAt ? ', ' + subAt : ''), go: 'Review', href: qHref });
let pgAp;
if (owner) {
const A = [], D = [];
if (coWait) A.push(row({ kind: 'Change order v' + CO.v, job: 'P-1036', amount: (CO.change < 0 ? '' : '+') + usd(CO.change), who: 'from ' + CO.by + ', ' + hm(CO.prepared), go: 'Review', href: coHref }));
if (qWait) A.push(qRow);
coX.filter((x) => x.wait).forEach((x) => A.push(row({ kind: 'Change order v' + x.c.v, job: 'P-1036', amount: x.ch === null ? '' : (x.ch < 0 ? '' : '+') + usd(x.ch), what: x.ch === null ? 'Price not set' : '', who: 'from ' + x.c.by + ', ' + hm(x.c.at), go: 'Review', href: coHref })));
props.forEach((x) => A.push(rateRow(x)));
const b41 = this.kitBl41(), r41 = b41.open.map(nm41).concat(b41.addOn ? [] : [q2.blocked[1]]);
if (!qSub && !qApp) D.push(row({ kind: 'Quote v2', job: 'P-1041', status: qRet ? 'Returned: ' + qRet : r41.length ? 'Draft, blocked: ' + r41.length + (r41.length === 1 ? ' reason' : ' reasons') : 'Draft, ready to approve', who: r41.join(' · '), go: 'Open', href: 'Survey2-Quote.dc.html#job=P-1041' }));
if (!sentOf['P-1041']) D.push(row({ kind: 'Reply draft', job: 'P-1041', ov: 'Overdue', who: Q.email.from + ' asked ' + hm(Q.email.at), go: 'Open', href: 'TeamHub-Customers.dc.html#customer=morgan-tate' }));
if (!sentOf['P-1039']) { const m = JOBS['P-1039'].messages[0]; D.push(row({ kind: 'Reply draft', job: 'P-1039', who: m.from + ' asked ' + m.at, go: 'Open', href: 'Survey2-Project.dc.html#job=P-1039&s=wait' })); }
pgAp = { title: 'Waiting on you', sub: 'Approvals and your own drafts', groups: [grp('Approvals', A, 'Nothing waits on your approval.'), grp('Drafts', D, 'No draft waits on you.')] };
} else if (R === 'pm') {
// His own rate change waits on Carson (D112.3): listed under Sent for approval, as Sales see theirs; no group when he has none.
const pmR = props.filter((x) => x.by === me.name).map((x) => rateRow(x, true));
pgAp = { title: 'Waiting on you', sub: 'Quote versions to approve or return', groups: [grp('Quote versions', qWait ? [qRow] : [], 'No quote version waits on your approval.')].concat(pmR.length ? [grp('Sent for approval', pmR, '')] : []) };
} else {
const mine = [];
if (qSub || qApp || qRet) mine.push(row({ kind: 'Quote v2', job: 'P-1041', status: qApp ? appr(qApp) : qSub ? 'Waiting on Carson' : 'Returned: ' + qRet, who: qSub ? 'Sent ' + subAt : '', go: 'Open', href: qHref, by: prepBy }));
mine.push(row({ kind: 'Change order v' + CO.v, job: 'P-1036', status: coReg ? coWord(coReg, coApp || undefined, coRet) : 'Waiting on Carson', who: 'Sent ' + hm(CO.prepared), go: 'Open', href: coHref, by: CO.by }));
mine.push(row({ kind: 'Quote v' + q1.v, job: 'P-1041', status: 'Approved ' + hm(q1.approved), go: 'Open', href: qHref, by: prepBy }));
coX.forEach((x) => mine.push(row({ kind: 'Change order v' + x.c.v, job: 'P-1036', status: x.status, who: 'Sent ' + hm(x.c.at), go: 'Open', href: coHref, by: x.c.by })));
props.forEach((x) => mine.push(rateRow(x, true)));
const rows = mine.filter((r) => r.by === me.name && (!gc || /^Change order/.test(r.kind)));
pgAp = { title: 'Sent for approval · ' + rows.length, sub: gc ? 'Change orders you sent for pricing and approval' : 'What you sent to Carson', groups: [{ head: '', rows, empty: !rows.length, emptyText: gc ? 'No change order sent for pricing and approval.' : 'Nothing sent for approval.' }] };
}
pgAp.groups.forEach((g) => { g.hasHead = !!g.head; });
// ---- Paperwork dates (6.3), soonest first. Sales read their own jobs; dates only, no dollar figure.
const CK = JOBS['P-1039'].clocks, agr = 'Project-Agreement.dc.html#job=P-1039&s=';
const lien = (id, href) => { const L = this.kitLien(id); return L.unknown ? { key: 7, job: id, what: 'Lien: unknown', when: '', note: 'No work day and no material delivery is recorded yet.', href }
: { key: 6, job: id, what: 'Lien: file before ' + L.date + ' · provisional', when: '', note: 'Counted from ' + L.used, chip: this.kitChip('CLK-9', 'The lien date stays provisional until counsel confirms the 120 days.'), href }; };
const vu = qApp && SF['1041.validUntil'];
const dRows = [{ key: 1, job: 'P-1039', what: 'SD right to cancel ends', when: CK.sd, href: agr + 'clocks' },
{ key: 2, job: 'P-1039', what: 'FTC cooling-off ends', when: CK.ftc, note: 'Sunday not counted', href: agr + 'clocks' },
{ key: 3, job: 'P-1039', what: 'Order hold: release', when: 'unknown', note: 'Held at least to Tue 11:59 pm', chip: this.kitChip('CLK-6', 'The order hold on P-1039 has no release date until Mail grace is set.'), href: agr + 'hold' },
{ key: 4, job: 'P-1039', what: 'Owner override opens', when: CK.override, href: agr + 'clocks' },
lien('P-1032', 'Project-Closeout.dc.html#job=P-1032&s=lien'), lien('P-1036', 'Survey2-Project.dc.html#job=P-1036&s=lien'),
{ key: vu ? 4.5 : 8, job: 'P-1041', what: 'Quote v' + ((ap41 || {}).v || 2) + ' valid until', when: vu || 'not approved yet', href: qHref }]
.filter((r) => owner || gc || own(r.job, who)).sort((a, b) => a.key - b.key)
.map((r) => Object.assign({ note: '', chip: null }, r, { aria: [r.job, r.what, r.when, r.note].filter(Boolean).join(', ') + '. Open the source card' }));
// ---- Company totals: only for a role whose Show revenue totals switch is on; the Owner with his off reads a quiet hint.
const revOn = !!(st.shRev || {})[R], paidT = usd(MONEY.paid.total) + ' paid · ' + MONEY.paid.count + ' payments', owedT = usd(MONEY.outstanding.total) + ' outstanding · ' + MONEY.outstanding.count + ' jobs';
// ---- Panel states (K2) for the Schedule and Projects lists.
const pnOf = (list, act) => { const P0 = panel(list) || {}, w = P0.what || '';
// Without the action, the first-use line keeps only its first sentence (the second names the action).
return Object.assign({}, pn, { firstText: act ? P0.first || '' : String(P0.first || '').split('. ')[0].replace(/\.?$/, '.'), actText: P0.action || '', canAct: !!act && !!P0.action, act, loadText: PANEL_WORDS.loading.replace('<what>', w), unText: PANEL_WORDS.unavailable.replace('<What>', w.charAt(0).toUpperCase() + w.slice(1)) }); };
return {
pgAp, pgDates: { rows: dRows, empty: !dRows.length }, pgReportsOn: reportsOn,
pgRevOn: revOn, pgRevHint: owner && !revOn, pgRevPlain: revOn && !reportsOn, pgRevPaid: paidT, pgRevOwed: owedT,
pgRevPaidAria: paidT + '. Open receivables in Reports', pgRevOwedAria: owedT + '. Open receivables in Reports',
pgSchedPn: pnOf('Schedule (Dashboard)', canLead ? (e) => this.kitOpen('P-20', e) : null), pgProjPn: pnOf('Projects (Dashboard)', canLead ? (e) => this.kitOpen('P-15', e) : null),
pgProjSub: pn.ready ? 'Your last ' + pgProjects.length : 'Your projects',
pgTops, pgOvOpen: ovN > 0 && pn.ready, pgOvText: ovN + ' overdue', pgOvAria: ovN + ' overdue. Go to the first overdue to-do', pgOvGo,
pgDayPressed: view ? 'false' : 'true', pgWeekPressed: view ? 'true' : 'false', pgShowDay: () => { if (S().pgView !== 'day') setView('day'); }, pgShowWeek: () => { if (S().pgView !== 'week') { this._pgPress = true; setView('week'); } },
pgStrip: WEEK.map((d, i) => ({ w: WD[i], n: d.date.slice(4), on: i === SEL ? 'true' : 'false', cls: i === TODAY ? ' is-today' : '', label: d.day + ', ' + d.date + (i === TODAY ? ', today' : '') + '. Show this day', pick: () => { this._pgPress = true; if (S().pgDay !== i) this.setState({ pgDay: i }); else this.pgScroll(); } })),
pgCalCls: view ? ' is-week' : '', pgDays: view ? days : [days[SEL]],
pgCalAria: view ? 'This week, Sunday Nov 8 to Saturday Nov 14, as a list, one day after another.' : days[SEL].head + (SEL === TODAY ? ', today' : '') + ', by the hour.',
pgDateLine: NOW.line, pgProdPeriod: NOW.short.slice(4).replace(/ (\d+)$/, ' 1–$1') + ' vs all of October',
pgWeekAria: 'Week of Nov 8 to Nov 14. The bold date is the day shown.', pgNowLabel: 'Now ' + NOW.time.replace(/ [ap]m$/, ''), pgNowMark: 'Now ' + NOW.time.replace(/ [ap]m$/, ''), pgNowTime: NOW.time.replace(/ [ap]m$/, ''),
pgStatsAria: 'Work done, November 1 to 14, against all of October', pgRevHead: 'Company totals, November: ', pgBoardHead: 'Leaderboard, November',
pgMatchWhat: 'Roof inspection, Tue Nov 17, 4:00 pm', pgMatchBooking: ' · 1408 E Aspen Ridge Pl · booked online Fri Nov 13, 7:42 pm',
pgClockBanner: { job: 'P-1039', href: 'Project-Agreement.dc.html#job=P-1039&s=clocks' }, pgBannerSd: ' Mon 2:10 pm · ', pgBannerFtc: ' Tue 11:59 pm', pgDatesSub: 'Soonest first · times are Central',
pgProdLine: behindN ? behindN + ' of ' + pgStats.length + ' behind October’s pace' : 'All ' + pgStats.length + ' on October’s pace', pgStats,
pgProjects, pgSortLabel: so[0], pgSortMsg: st.pgSortMsg || '',
pgSortGo: () => { const n = ((S().pgSort || 0) + 1) % 3; this.setState({ pgSort: n, pgSortMsg: 'Projects sorted by ' + SORTS[n][0].toLowerCase() + '.' }); },
pgMapOn: may(who, 'maps') !== 'none', kitMapShow: may(who, 'maps') !== 'none', pgOppOpen: oppN, pgLeadsNow: leadsN,
pgLegend: LEG.map((g) => ({ label: g[1], sw: g[2], on: h[g[0]] ? 'false' : 'true', tip: (h[g[0]] ? 'Show ' : 'Hide ') + TIPS[g[0]], go: hide(g[0]) })),
pgRefOn: !h.ref, pgRefNote: refN + ' referral calls: no address yet, not on the map.',
pgPin, pgOpp, pgFileWeb: openLead, pgMatchOpen: openMatch,
pgMatchQ: st.pgMatchQ || '', pgMatchIn: (e) => this.setState({ pgMatchQ: e.target.value }), pgMatchRows: rows, pgMatchNone: rows.length === 0,
pgMatchOff: !pick || off || !!st.kitBusy, pgMatchLabel: st.kitBusy ? 'Matching…' : pick ? 'Match to ' + pick : 'Match',
pgMatchWhy: off ? 'Matching needs a connection. Nothing was saved.' : pick ? '' : 'Choose a job first.',
pgMatchGo: () => { const id = S().pgMatchPick; if (!id || this.shOffline()) return; this.kitRun(() => { this._pgFocus = this._pgRow || ''; this.setState({ pgMatch: id, shDirty: false }, () => this.shClose(true));
this.shToast('Booking matched to ' + id, () => this.setState({ pgMatch: '' })); }, 450); },
pgMatchLead: (e) => { this._pgFromBooking = true; this.setState({ shDirty: false }); this.kitOpen('P-15', e, {}, { kitLeadPrefill: { source: 'Booking', address: '1408 E Aspen Ridge Pl' } }); },
pgCrew: CREW.map((c) => { const p = PEOPLE[c[0]]; return { init: c[1], who: p.name, role: p.roleName, word: c[2], detail: c[3], since: c[4], dot: c[5], avs: p.avatar, href: 'TeamHub.dc.html#chat=' + c[0],
aria: 'Open chat with ' + p.name + ', ' + p.roleName + '. ' + c[2] + ', ' + c[3] + (c[4] ? ', ' + c[4] : '') }; }),
pgBoardCols: BD[0].map((c) => ({ id: c[0], label: c[1], tip: c[2] || '' })), pgBoardRows, pgBoardCaption: BD[2],
pgChats: CHATS.map((c) => ({ who: name(c[0]), when: c[1], msg: c[2], n: c[3], href: 'TeamHub.dc.html#chat=' + c[0], aria: name(c[0]) + ', ' + c[3] + ' unread, ' + c[1] + ': ' + c[2] })),
pgUnread: CHATS.reduce((a, c) => a + c[3], 0)
};
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
