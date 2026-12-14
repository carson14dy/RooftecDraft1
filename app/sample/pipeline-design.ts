// The sample build's Pipeline board (logic move, 2026-12-14). The design's own logic for the pinned Pipeline.dc.html, relocated here from
// app/ui/legacy/Pipeline.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  GROUPS, step, gone, LEADS, building, BUILDINGS, role, story,
  person, may, PEOPLE, JOBS, STEPS, COUNTS, moneyNow, own,
  contractNow, usd, FILED_LEADS, COMPANY, NOW,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Pipeline.dc.html', title: 'Pipeline', nav: 'pipeline', frame: null, tab: null, defaultJob: null, area: 'pipeline' };
// PAGE end

export function samplePipeline(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Pipeline (B02): the stages strip, the 12-step tree and the Jobs card (list, lead work list, Lost & Dead, board).
// Every count reads the registry plus the story store (filed leads, moves, retires), so a fact recorded elsewhere shows here.
pageState() { return { pgStep: '', pgHl: '', pgView: 'list', pgChip: '', pgSort: 'last', pgRow: '', pgOppFiled: {}, pgRetBy: {}, pgOver: '', pgMsg: '', pgSmall: this.pgMq().matches }; }
pgMq() { try { return window.matchMedia('(max-width: 820px)'); } catch (e) { return { matches: false }; } }
pgMount() { this.pgHash(); const m = this.pgMq(), f = () => this.setState({ pgSmall: m.matches }); if (m.addEventListener) { m.addEventListener('change', f); this._pgMqOff = () => m.removeEventListener('change', f); } f(); }
pgUnmount() { if (this._pgMqOff) this._pgMqOff(); }
pgUpdate(p) {
const s = this.state || {};
if ((s.kitHash || {}).raw !== (p.kitHash || {}).raw) this.pgHash();
if (s.shWho !== p.shWho) this.setState({ pgChip: '' });
}
pgReset() { this.setState({ pgStep: '', pgHl: '', pgView: 'list', pgChip: '', pgMsg: '' }); try { window.scrollTo(0, 0); } catch (e) {} const h = this.shEl('pg-h1'); if (h) h.focus(); }
// Hashes: #stage-<group>, #step=<step>, #view=board, #archive (the Lost & Dead step).
pgHash() {
let raw = ''; try { raw = String(window.location.hash || '').replace(/^#/, ''); } catch (e) {}
const o = {}; raw.split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) o[kv.slice(0, i)] = kv.slice(i + 1); else if (kv) o[kv] = true; });
const g = Object.keys(o).find((k) => /^stage-/.test(k)), gid = g ? g.slice(6) : '';
if (gid && GROUPS.some((x) => x.id === gid)) this.setState({ pgHl: gid, pgStep: '' });
const sid = o.archive ? 'lost-dead' : o.step;
if (sid && step(sid)) this.setState({ pgStep: sid, pgHl: step(sid).group, pgView: 'list' });
if (o.view === 'board' || o.view === 'list') this.setState({ pgView: o.view });
}
pgLeadFiled(id) { const k = this._pgFiling; this._pgFiling = ''; if (k) this.setState({ pgOppFiled: Object.assign({}, (this.state || {}).pgOppFiled, { [k]: id }) }); }
// The Opportunity Leads still open: the non-door rows of 6.4a, then every building whose door result is Interested.
pgOpp(f) {
const st = this.state || {}, done = st.pgOppFiled || {}, gone = (k) => done[k] && f['lead.' + done[k]];
const web1 = f.leadFiled && f['lead.' + f.leadFiled];
const rows = [];
const area = (l) => (/brandon/i.test(l.where) ? 'Brandon' : 'East side, Sioux Falls');
const pre = { 'Website form': (l) => (l.n === 1 ? { source: 'Website form', area: area(l) } : { area: area(l) }), Booking: () => ({ source: 'Booking', address: '1408 E Aspen Ridge Pl' }), Referral: () => ({ source: 'Referral' }) };
LEADS.forEach((l) => {
if (l.building) { const b = building(l.building), d = this.kitDoorOf(l.building, f), s = d && d.status ? d.status : b && b.status; if (s !== 'Interested' || gone(l.building)) return;
rows.push({ key: l.building, lead: 'Canvass door, ' + l.received, where: 'Building near ' + b.street + ' and ' + b.cross, source: l.source, wait: l.wait, last: 'At the door, ' + l.received, visit: 'None', who: l.who, prefill: { source: 'Canvass', area: 'Building near ' + b.street + ' and ' + b.cross } }); return; }
if ((l.n === 1 && web1) || gone('n' + l.n)) return;
const replied = /replied (\d+:\d+ am)/.exec(l.wait);
rows.push({ key: 'n' + l.n, lead: l.short, where: l.where.replace(/ \(matches no job\)/, ', matches no job'), source: l.source, wait: l.wait, who: l.who, prefill: (pre[l.source] || (() => ({})))(l),
last: replied ? 'Reply, today ' + replied[1] : l.source === 'Referral' ? 'Call, ' + l.received : 'None', visit: l.source === 'Booking' ? 'Roof inspection Tue Nov 17, 4:00 pm, booking request' : 'None' });
});
BUILDINGS.forEach((b) => { if (LEADS.some((l) => l.building === b.id) || gone(b.id)) return; const d = this.kitDoorOf(b.id, f); if (!d || d.status !== 'Interested') return;
rows.push({ key: b.id, lead: 'Canvass door, today', where: 'Building near ' + b.street + ' and ' + b.cross, source: 'Canvass', wait: 'spoken to at the door: no timer', last: 'At the door, today', visit: 'None', who: d.by || 'eli', prefill: { source: 'Canvass', area: 'Building near ' + b.street + ' and ' + b.cross } }); });
return rows;
}
pgExec(id, f) { const j = this.kitJobOf(id) || {}; return !!((j.agreement && j.agreement.executed) || j.closed || j.completed || f[String(id).slice(2) + '.executed']); }
pgDragStart(id, e) { this._pgDrag = id; try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); } catch (x) {} }
pgDrop(gid, e) {
if (e && e.preventDefault) e.preventDefault();
const id = this._pgDrag; this._pgDrag = null; this.setState({ pgOver: '' });
if (!id) return;
const st = this.state || {}, R = role(st.shWho), f = st.shStory || story(), s = this.kitStepNow(id), from = (step(s) || {}).group;
const btn = this.shEl('pg-mv-' + id), ev = { currentTarget: btn };
if (!this.kitJobOf(id)) { this.shToast('File it as a lead first. An unfiled lead has no step to move from.'); return; }
if (from === gid) return;
const gi = (g) => GROUPS.findIndex((x) => x.id === g);
if (R === 'gc') { if (gid === 'lost-dead') this.shToast('Only Carson or the job’s salesperson retires a job.'); else if (gid !== 'install' && gid !== 'closeout') this.shToast('You move a job only between Materials, Install and Closeout.'); else this.kitOpen('P-23', ev, { step: GROUPS[gi(gid)].steps[0] }, { kitFor: id }); return; }
if (gid === 'lost-dead') { if (f[String(id).slice(2) + '.cancelled']) { this.kitOpen('P-23', ev, { step: 'lost-dead' }, { kitFor: id }); return; } if (this.pgExec(id, f)) { this.shToast('Cancel on the Agreement tab.', null, false, { href: 'Project-Agreement.dc.html#job=' + id + '&s=cancel', label: 'Open' }); return; } this.pgRetire(id, ev); return; }
if ((R === 'sales' || R === 'pm') && gi(gid) > gi('agreement')) { this.shToast('Only Carson moves a job past Agreement.'); return; }
this.kitOpen('P-23', ev, { step: GROUPS[gi(gid)].steps[0] }, { kitFor: id });
}
pgRetire(id, e) { this.setState({ pgRetBy: Object.assign({}, (this.state || {}).pgRetBy, { [id]: person((this.state || {}).shWho).name }) }); this.kitRetireOpen(id, e); }
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, me = person(who), R = me.role, owner = R === 'owner', sales = R === 'sales' || R === 'pm', gc = R === 'gc';
const f = st.shStory || story(), pn = this.shPanel(), firstUse = pn.first || !!(this.props || {}).emptyStates, leadsDo = may(who, 'leads') === 'do';
const name = (id) => (PEOPLE[id] || {}).name || 'Needs a person', cap = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t), plural = (n) => n + (n === 1 ? ' job' : ' jobs');
// ---- Where every job is now (kitStepNow lays moves, retires and restores over the registry step).
const filed = Object.keys(f).filter((k) => /^lead\.P-\d+$/.test(k) && f[k] && typeof f[k] === 'object' && !f[k].callbackOf).map((k) => k.slice(5)).filter((id) => !JOBS[id]);
const at = {}; STEPS.forEach((x) => { at[x.id] = []; });
Object.keys(JOBS).filter((id) => JOBS[id].step).concat(filed).forEach((id) => { const s = this.kitStepNow(id); if (at[s]) at[s].push(id); });
const opp = this.pgOpp(f), nowOf = (s) => (s === 'opportunity-leads' ? opp.length : at[s].length);
// ---- Stages strip and tree: jobs in each step now (6.4) and how many entered each step in the chosen period (kept from this file).
const PER = this.shPeriodList(), pIdx = Math.max(0, PER.findIndex((x) => x[0] === st.shPeriod)), perWords = ['this month', 'last month', 'in the past 3 months', 'in the past 6 months', 'in the past year', 'in the past 5 years'][pIdx];
const UP = { 'opportunity-leads': [14, 31, 78, 171, 298, 1240], leads: [COUNTS.leadsFiledThisMonth, 13, 33, 74, 127, 534], inspection: [4, 9, 24, 55, 96, 402], quote: [3, 7, 18, 41, 71, 297], proposal: [2, 6, 15, 36, 64, 270], agreement: [1, 4, 10, 24, 43, 181],
materials: [1, 4, 10, 23, 42, 178], install: [1, 4, 9, 23, 41, 176], closeout: [1, 3, 9, 22, 40, 173], paid: [2, 3, 9, 21, 39, 170], 'follow-up': [2, 5, 14, 33, 61, 262], 'lost-dead': [2, 6, 15, 36, 66, 281] };
const short = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace('.0', '') + 'k' : String(n)), upStyle = (n) => (n >= 1000 ? 'font-size:12px;letter-spacing:-.04em;gap:1px' : '');
const nF = filed.length, HL = st.pgHl || '', STEP = st.pgStep || '';
const pgTops = GROUPS.map((g) => {
const kids = g.steps, now = kids.reduce((a, s) => a + nowOf(s), 0), lead = g.id === 'leads' && pIdx === 0;
// The Leads group counts every lead that arrived this month (COUNTS: 7 filed + 12 not filed yet), so filing one leaves the total at 19.
const upN = lead ? COUNTS.leadsEnteredThisMonth : kids.reduce((a, s) => a + UP[s][pIdx], 0);
const upSr = upN.toLocaleString('en-US') + (kids.length > 1 ? ' stage entries ' : ' entered ') + perWords + (lead ? ' (' + (COUNTS.leadsFiledThisMonth + nF) + ' filed, ' + (upN - COUNTS.leadsFiledThisMonth - nF) + ' not filed yet)' : '');
return { slug: g.id, name: g.name, sym: g.badge, c: g.id === 'bids' ? '#C98F00' : step(g.badge).color, n: kids.length, pct: (100 / kids.length).toFixed(4), now, up: short(upN), upStyle: upStyle(upN), upSr, cls: g.exit ? 'sv-p5x' : '',
cur: HL === g.id ? 'true' : 'false', hlCls: HL === g.id ? ' is-hl' : '', aria: g.name + ': ' + plural(now) + ', ' + upSr, treeAria: g.name + ' stage, ' + plural(now) + '. Emphasize its steps',
pick: () => this.setState({ pgHl: g.id, pgStep: '' }), toggle: () => this.setState({ pgHl: S().pgHl === g.id ? '' : g.id, pgStep: '' }),
ticks: kids.map((k, t) => ({ left: 'calc(' + (t * 100 / kids.length).toFixed(4) + '% + 24.25px)' })) }; });
const kid = (x, i) => { const n = nowOf(x.id), up = UP[x.id][pIdx], hl = HL && x.group === HL ? ' is-hl' : '', tx = x.id === 'lost-dead' ? 'sv-tx' : '';
return { id: x.id, name: x.name, now: n, up: short(up), upStyle: upStyle(up), upSr: up.toLocaleString('en-US') + ' entered ' + perWords, kcls: tx + hl, anchor: x.id === 'lost-dead' ? 'stage-lost-dead' : 'kid-' + i,
on: STEP === x.id ? 'true' : 'false', aria: x.name + ': ' + plural(n) + '. Show these jobs',
pick: () => { const same = S().pgStep === x.id; this.setState({ pgStep: same ? '' : x.id, pgHl: same ? '' : x.group, pgView: 'list', pgMsg: same ? 'Showing all jobs.' : 'Showing ' + plural(n) + ' in ' + x.name + '.' }); } }; };
// ---- Rows. Same targets as the Dashboard Projects rows; a job without its own artboard opens the Overview.
const GO = { 'P-1039': 'Survey2-Project', 'P-1041': 'Survey2-Quote', 'P-1043': 'Survey2-Quote', 'P-1036': 'Project-Production', 'P-1032': 'Project-Closeout' };
const goOf = (id) => { const s = this.kitStepNow(id); return (GO[id] || (s === 'leads' || s === 'inspection' || s === 'opportunity-leads' ? 'Project-Lead' : 'Survey2-Project')) + '.dc.html#job=' + id; };
const PJ = ['P-1001', 'P-1039', 'P-1041', 'P-1045', 'P-1043', 'P-1036', 'P-1032'];
const LW = { 'P-1001': 'Today', 'P-1039': 'Today', 'P-1041': 'Fri', 'P-1045': 'Today', 'P-1043': 'Fri', 'P-1036': 'Thu', 'P-1032': 'Wed', 'P-1046': 'Today', 'P-1044': 'Wed' };
const MODEL = { 'P-1039': 'one-story house, attached two-car garage on the east side, both roof sections measured', 'P-1041': 'two-story house with a long front roof slope; the detached garage is a dashed outline because it is a draft, not measured',
'P-1036': 'long one-story ranch, one ridge, garage door at the east end', 'P-1032': 'two-story house with a hip roof and a one-story garage wing on the west side' };
const DUE = ['P-1046', 'P-1045', 'P-1043', 'P-1044', 'P-1032', 'P-1036', 'P-1039', 'P-1041'];
// One blocker chip per job; each links to the place that clears it. A filter chip picks the matching one.
const BLK = { 'P-1039': [['held', 'Held: release unknown', 'Project-Agreement.dc.html#job=P-1039&s=hold'], ['wait', 'Waiting on Carson', 'Survey2-Project.dc.html#job=P-1039&s=wait']],
'P-1041': [['overdue', 'Reply overdue since Thu 7:05 pm', 'TeamHub-Customers.dc.html#customer=morgan-tate']],
'P-1036': [['wait', 'Waiting on Carson', 'Project-Production.dc.html#job=P-1036&s=changes'], ['ready', 'Not ready: 4 lines', 'Project-Production.dc.html#job=P-1036&s=readiness']],
'P-1032': [['paid', sales ? 'Outstanding' : 'Not paid', 'Project-Payments.dc.html#job=P-1032&s=states'], ['close', '1 punch item open', 'Project-Closeout.dc.html#job=P-1032&s=punch']] };
// A General contractor opens no customer thread (D112.2): a chip that links one drops for him.
const facts = (id) => (BLK[id] || []).filter((b) => !(gc && b[2].indexOf('#customer=') >= 0)).filter((b) => !(b[0] === 'wait' && id === 'P-1036' && f['1036.changeOrderApproved']) && !(b[0] === 'held' && f['1039.holdReleased']) && !(b[0] === 'close' && f['1032.punchDone']) && !(b[0] === 'paid' && (moneyNow(id) || {}).outstanding === 0));
const BACK = ['materials', 'install', 'closeout'];
const LOST = { 'P-1038': ['No response (after three calls)', 'gabe', 'Nov 5'], 'P-1042': ['Out of our area', 'eli', 'Nov 9'] };
const amt = (id) => { const j = this.kitJobOf(id) || {}, s = this.kitStepNow(id);
if (sales && !own(id, who)) return '';
if (s === 'paid' || s === 'follow-up') return 'Paid';
if (s === 'lost-dead' || may(who, 'amounts') === 'none') return '';
const cN = contractNow(id); if (cN.amount !== null || cN.cos.some((c) => c.state === 'applied')) return cN.amount === null ? 'Contract unknown' : usd(cN.amount) + ' contract';
const ap41 = id === 'P-1041' ? story()['1041.approved'] : null;
if (ap41 && typeof ap41 === 'object' && typeof ap41.price === 'number') return 'Quote v' + (ap41.v || 2) + ' ' + usd(ap41.price) + ', approved';
if (id === 'P-1041') { const b = this.kitBl41(); return b.garage && b.addOn ? 'Quote v2 waits for approval' : b.garage || b.addOn ? 'Quote v2 unknown' : 'Quote v2 unknown · known so far ' + usd(j.knownSoFar) + ', not a price'; }
if (j.knownSoFar) return 'Known so far, not a price: ' + usd(j.knownSoFar);
return 'No quote yet'; };
const row = (id, chip) => {
const j = this.kitJobOf(id) || {}, s = this.kitStepNow(id), x = step(s) || {}, n = this.kitFrNext(id), mine = own(id, who), canAct = owner || (sales && mine) || (gc && BACK.indexOf(s) >= 0);
const p = n.who ? PEOPLE[n.who] : null, addr = j.addr || '', cust = j.ownBuilding ? j.customer || '' : '', m = amt(id), lost = s === 'lost-dead', when = LW[id] || String(j.lastWorked || 'Today').replace(/, 2026.*$/, '');
let bl = facts(id).filter((b) => gc || b[0] !== 'close'); if (sales && !mine) bl = [];
const b = bl.find((y) => y[0] === chip) || bl[0];
const dd = (/^not set$/i.test(n.due || '') ? '' : n.due) || (/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2}$/.exec(n.next || '') || [])[0] || '';
const dueT = !n.who ? 'Needs a person' : dd ? cap(dd) : 'unknown', dueCls = 'pg-due' + (!n.who || !dd ? ' is-none' : /^overdue/i.test(n.due) ? ' is-ov' : '');
const L = LOST[id], ret = (st.kitRetired || {})[id], by = L ? name(L[1]) : (st.pgRetBy || {})[id] || me.name;
const why = lost ? 'Reason: ' + (L ? L[0] : String(ret || 'not recorded').replace(/[“”]/g, '')) : '';
const next = lost ? 'Retired ' + (L ? L[2] : 'today') + ' by ' + by : n.next || (j.note ? cap(j.note) : 'No next action set');
return { id, addr, addrT: addr + (cust ? ' · ' + cust : ''), cust, act: canAct, noAddr: !addr, where: j.where ? (/^no address/.test(j.where) ? 'no address yet' : j.where) : 'no address yet', place: (addr || (j.where && !/^no address/.test(j.where) ? j.where : 'No address yet')) + (cust ? ' · ' + cust : ''), when, go: goOf(id), sid: s, stage: x.name, money: m, hasMoney: !!m, next,
model: !!MODEL[id], noModel: !MODEL[id], mid: id.slice(2), alt: MODEL[id] ? '3D model of ' + addr + ': ' + MODEL[id] : '',
ini: p ? p.init : '?', avs: p ? p.avatar : 'background:#F1F4F7;color:#3B4A5A', accWho: p ? p.name : 'Needs a person',
due: dueT, dueCls, canNext: canAct && !lost, noNext: !canAct && !lost, live: !lost, nextAria: 'Next action for ' + id + ': ' + next + ', due ' + dueT + '. Change it',
nextGo: (e) => this.kitOpen('P-26', e, {}, { kitFor: id, kitP26: 'change' }),
blk: !!b && !lost, blkT: b ? b[1] : '', blkHref: b ? b[2] : '', blkCls: b && b[0] === 'wait' ? 'pg-blk is-wait' : 'pg-blk',
lost, why, restoreOn: lost && canAct, restore: (e) => this.kitRestoreOpen(id, e),
menu: canAct && !lost, menuX: st.shPop === 'PG-ROW' && st.pgRow === id ? 'true' : 'false', menuAria: 'More actions for ' + id, menuGo: (e) => this.shOpen('PG-ROW', e.currentTarget, { pgRow: id }),
aria: id + (cust ? ', ' + cust : '') + (addr ? ', ' + addr : ', no address yet') + ', ' + x.name + '. ' + [m, next].filter(Boolean).join('. ') + '. Accountable: ' + (p ? p.name : 'needs a person') + '. Last worked ' + when + '.' };
};
// ---- Jobs list: the six open jobs plus leads filed in this walk; GC sees his assigned jobs only.
const base = PJ.concat(filed).filter((id) => this.kitStepNow(id) !== 'lost-dead');
const isMine = (id) => { const j = this.kitJobOf(id) || {}; return (owner ? j.soldBy === me.id || j.accountable === me.id : own(id, who)) || this.kitFrNext(id).who === me.id; };
const match = (c, id) => (c === 'all' ? true : c === 'mine' ? isMine(id) : facts(id).some((b) => b[0] === c));
const chip = st.pgChip || (sales ? 'mine' : 'all');
const CHIPS = [['all', 'All open'], ['mine', 'Mine'], ['wait', 'Waiting on Carson'], ['overdue', 'Next action overdue'], ['held', 'Held']];
const pgChips = CHIPS.map((c) => { const n = base.filter((id) => match(c[0], id)).length;
return { label: c[1], n, on: chip === c[0] ? 'true' : 'false', aria: c[1] + ', ' + plural(n), pick: () => { if ((S().pgChip || (sales ? 'mine' : 'all')) === c[0]) return; this.setState({ pgChip: c[0], pgMsg: c[1] + ': ' + plural(n) + '.' }); } }; });
const SORTS = [['due', 'Due date'], ['last', 'Last worked'], ['step', 'Step']], so = SORTS.find((x) => x[0] === st.pgSort) || SORTS[1];
const key = { due: (id) => { const i = DUE.indexOf(id); return i < 0 ? 99 : i; }, last: (id) => PJ.indexOf(id), step: (id) => STEPS.findIndex((x) => x.id === this.kitStepNow(id)) }[so[0]];
const sorted = (l) => l.slice().sort((a, b) => key(a) - key(b));
const lists = { 'opportunity-leads': 1, leads: 1, inspection: 1 }, leadOn = !!lists[STEP], lostOn = STEP === 'lost-dead';
const stepIds = STEP ? at[STEP] || [] : [];
const pgRows = (STEP ? (leadOn ? [] : sorted(stepIds)) : sorted(base.filter((id) => match(chip, id)))).map((id) => row(id, STEP ? '' : chip));
// ---- Lead work list (Opportunity Leads, Leads, Inspection).
const wt = (t) => { const mm = /waiting (\d+) min/i.exec(t || ''); return mm ? Number(mm[1]) : null; };
const oppRow = (o) => { const p = PEOPLE[o.who] || {}, w = wt(o.wait);
return { isOpp: true, isJob: false, id: '', lead: o.lead, where: o.where, source: o.source, wait: cap(o.wait), timer: w !== null, noTimer: w === null, red: w !== null && w > 30, waitCls: 'pg-wt' + (w !== null && w > 30 ? ' is-red' : ''),
last: o.last, visit: o.visit, acc: p.name, ini: p.init, avs: p.avatar, act: false, canText: false, canFile: leadsDo, fileAria: 'File as a lead: ' + o.lead + ', ' + o.where,
file: (e) => { this._pgFiling = o.key; this.kitOpen('P-15', e, {}, { kitLeadPrefill: o.prefill }); } }; };
const jobLead = (id) => { const j = this.kitJobOf(id) || {}, fl = FILED_LEADS.find((x) => x.job === id) || {}, n = this.kitFrNext(id), p = PEOPLE[n.who] || {}, c0 = (this.kitContacts(id) || [])[0], w = wt(fl.first);
const first = j.ownBuilding ? '' : String(j.customer || '').split(' ')[0];
return { isOpp: false, isJob: true, id, lead: (j.addr || (j.where && !/^no address/.test(j.where) ? j.where : 'no address yet')) + (j.ownBuilding && j.customer ? ' · ' + j.customer : ''), go: goOf(id), source: fl.source || j.source || 'unknown', wait: cap(fl.first || 'none yet'), timer: w !== null, noTimer: w === null, red: w !== null && w > 30, waitCls: 'pg-wt' + (w !== null && w > 30 ? ' is-red' : ''),
last: cap(fl.last || 'none'), visit: cap(fl.visit || 'none'), acc: p.name || 'Needs a person', ini: p.init || '?', avs: p.avatar || '', canFile: false, act: owner || (sales && own(id, who)), canText: !!(c0 && c0.phone),
call: (e) => this.kitOpen('P-17', e, {}, { kitFor: id }), book: (e) => this.kitOpen('P-20', e, {}, { kitFor: id }),
text: (e) => this.kitOpen('MSG', e, {}, { kitMsgFor: { job: id, cust: j.cust, to: c0, text: 'Hi ' + (first && first !== 'Not' ? first : 'there') + ', this is ' + me.name + ' with ' + COMPANY.name + '.' } }) }; };
const pgLeadRows = leadOn ? (STEP === 'opportunity-leads' ? opp.map(oppRow) : stepIds.map(jobLead)) : [];
// ---- Board: six columns by stage group. A drop asks the Move confirm (P-23); Lost & Dead asks Retire (P-24).
const board = st.pgView === 'board' && !st.pgSmall;
const card = (id) => { const r = row(id, ''), canMove = !r.lost && r.act;
return Object.assign(r, { canMove, drag: canMove ? 'true' : 'false', dragStart: (e) => this.pgDragStart(id, e), moveGo: (e) => this.kitOpen('P-23', e, {}, { kitFor: id }) }); };
const pgCols = board ? GROUPS.map((g) => { const ids = g.steps.reduce((a, s2) => a.concat(at[s2]), []), opps = g.id === 'leads' ? opp.map(oppRow) : [], n = ids.length + opps.length;
return { id: g.id, name: g.name, sym: g.badge, n, none: !n, cards: ids.map(card), opps, over: st.pgOver === g.id ? ' is-over' : '',
dragOver: (e) => { if (!this._pgDrag) return; e.preventDefault(); if (S().pgOver !== g.id) this.setState({ pgOver: g.id }); },
dragLeave: (e) => { try { if (e.currentTarget.contains(e.relatedTarget)) return; } catch (x) {} if (S().pgOver === g.id) this.setState({ pgOver: '' }); },
drop: (e) => this.pgDrop(g.id, e) }; }) : [];
// ---- Titles, empties, the row menu.
const stepName = STEP ? step(STEP).name : '', rdy = pn.ready && !firstUse;
const listN = STEP ? (STEP === 'opportunity-leads' ? opp.length : stepIds.length) : pgRows.length;
const EMPTY = { all: 'No open jobs. A lead is the start of every job.', mine: 'None of the open jobs are yours.', wait: 'Nothing is waiting on Carson.', overdue: 'No next action is overdue.', held: 'No job is held.' };
const rid = st.pgRow || '', rs = rid ? this.kitStepNow(rid) : '', rx = rid ? this.pgExec(rid, f) : false;
const pgRm = { id: rid, title: 'Actions for ' + rid, go: rid ? goOf(rid) : 'Pipeline.dc.html', canLog: leadsDo, retire: !gc && !!rid && !rx && rs !== 'lost-dead', cancel: !gc && !!rid && rx && !f[String(rid).slice(2) + '.cancelled'], cancelHref: 'Project-Agreement.dc.html#job=' + rid + '&s=cancel',
label26: owner || R === 'pm' ? 'Change person, next action or due…' : 'Change next action or due…' };
return { pgTitle: 'Pipeline', pgMsg: st.pgMsg || '', pgTreeOn: true, pgTops, pgTreeF: pgTops.slice(0, 3), pgTreeB: pgTops.slice(3, 5), pgTreeCls: HL ? ' has-hl' : '',
pgKidsF: STEPS.slice(0, 6).map((x, i) => kid(x, i)), pgKidsB: STEPS.slice(6, 12).map((x, i) => kid(x, i + 6)),
pgJobsTitle: STEP ? 'Jobs in ' + stepName : board ? 'Jobs by stage' : 'Jobs',
pgJobsSub: !rdy ? '' : STEP ? (lostOn ? listN + ' retired' : plural(listN) + ' in ' + stepName) : board ? '' : listN + ' open', pgAsOf: pn.offline, pgDateLine: NOW.line, pgAsOfText: NOW.asOf,
pgStepOn: !!STEP, pgClearStep: () => this.setState({ pgStep: '', pgHl: '', pgMsg: 'Showing all jobs.' }), pgLostOn: lostOn,
pgNewOn: leadsDo, pgNewLead: (e) => this.kitOpen('P-15', e),
pgBarOn: !STEP, pgChipsOn: !board && rdy, pgChips, pgSegOn: true, pgListOn: board ? 'false' : 'true', pgBoardOn: board ? 'true' : 'false', pgBoardShow: board,
pgShowList: () => { if (S().pgView !== 'board') return; this.setState({ pgView: 'list', pgMsg: 'Showing the list.' }); },
pgShowBoard: () => { if (S().pgView === 'board') return; this.setState({ pgView: 'board', pgStep: '', pgMsg: 'Showing the board: six columns by stage.' }); },
pgSortLabel: so[1], pgSortX: st.shPop === 'PG-SORT' ? 'true' : 'false', pgSortOpen: (e) => this.shToggle('PG-SORT', e),
pgSorts: SORTS.map((x) => ({ label: x[1], on: x[0] === so[0], checked: x[0] === so[0] ? 'true' : 'false', pick: () => { this.setState({ pgSort: x[0], pgMsg: 'Jobs sorted by ' + x[1].toLowerCase() + '.' }); this.shClose(); } })),
pgArchOn: may(who, 'index') !== 'none',
pgReady: rdy, pgFirst: firstUse && !pn.loading && !pn.unavailable, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgRetry: pn.retry,
pgFirstTitle: leadOn ? 'No leads in this step.' : 'No jobs yet. A lead is the start of every job.',
pgListCls: board ? ' is-boardon' : '', pgPlainOn: !leadOn, pgRows, pgEmpty: !leadOn && !pgRows.length,
pgEmptyText: STEP ? 'No jobs in ' + stepName + ' right now.' : EMPTY[chip], pgEmptyAct: !STEP && chip !== 'all' ? 'Show all open jobs' : '', pgEmptyGo: () => this.setState({ pgChip: 'all', pgMsg: 'All open: ' + plural(base.length) + '.' }),
pgLeadOn: leadOn, pgLeadRows, pgLeadEmpty: leadOn && !pgLeadRows.length, pgCols,
pgDragEnd: () => { this._pgDrag = null; if (S().pgOver) this.setState({ pgOver: '' }); },
// Row menu (about 245 px wide) opens right-aligned to its button, but never past the left edge: left stays at least 256 px.
// The row menu opens above its button when the room below is short (the last rows).
pgRowAnch: ((an) => { let up = false; try { up = an.top - window.scrollY + 250 > window.innerHeight; } catch (e) {} return 'left:' + Math.round(Math.max(an.right, 256)) + 'px;top:' + Math.round(up ? (an.ttop === undefined ? an.top : an.ttop) - 6 : an.top) + 'px;transform:translate(-100%,' + (up ? '-100%' : '0') + ')'; })(st.shAnch || { right: 200, top: 120 }),
pgRm, pgRmNext: (e) => this.kitOpen('P-26', e, {}, { kitFor: S().pgRow, kitP26: 'change' }), pgRmMove: (e) => this.kitOpen('P-23', e, {}, { kitFor: S().pgRow }),
pgRmCall: (e) => this.kitOpen('P-17', e, {}, { kitFor: S().pgRow }), pgRmRetire: (e) => this.pgRetire(S().pgRow, e) };
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
