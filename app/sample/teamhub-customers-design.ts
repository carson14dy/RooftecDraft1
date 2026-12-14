// The sample build's Team Hub Customers board (logic move, 2026-12-14). The design's own logic for the pinned TeamHub-Customers.dc.html, relocated here from
// app/ui/legacy/TeamHub-Customers.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  PEOPLE, gone, person, MESSAGES, step, role, may, customer,
  OPEN_JOBS, own, COMPANY, JOBS, story, CUSTOMERS, STORY_TIMES, word,
  PANEL_WORDS, JOB_ORDER, PHOTOS,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'TeamHub-Customers.dc.html', title: 'Team Hub Customers', nav: 'teamhub', frame: null, tab: null, defaultJob: null, area: null };
// PAGE end

export function sampleTeamHubCustomers(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's name is the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Team Hub. TeamHub.dc.html and TeamHub-Customers.dc.html are this one file: only the PAGE line (file and title) and <title> differ,
// and the first tab follows PAGE.file. Company chat is the pg… code; the customer panel is the PANEL:CUSTOMER block further down.
pgFirstTab() { return PAGE.file === 'TeamHub-Customers.dc.html' ? 'customers' : 'chats'; }
pgFilDefault() { return { chats: 'all', folders: 'storm', teams: 'sales', channels: 'all', customers: 'all' }; }
pageState() {
return Object.assign({ pgTab: this.pgFirstTab(), pgSel: { chats: 'jaran', folders: 'sales-team', teams: 'sales-team', channels: 'everyone' }, pgFil: this.pgFilDefault(), pgQ: {},
pgRead: {}, pgSent: {}, pgNew: [], pgMade: { folders: [], teams: [], channels: [] }, pgSms: true, pgNc: { who: {}, job: '', text: '', err: '' }, pgNameKind: 'folder', pgName: '', pgNameErr: '' }, this.cpState());
}
// The company chats as the canvas has them (6.10). "by" is a PEOPLE id; a direct chat is named after the other person.
pgChats() {
const m = (by, at, text, o) => Object.assign({ by, at, text }, o || {});
const all = Object.keys(PEOPLE).filter((p) => !gone(p));
const base = {
'sales-team': { name: 'Sales team', kind: 'team', ini: 'ST', conv: true, members: ['gabe', 'eli', 'carson'], unread: 3, mention: true, when: '9:58 am',
  msgs: [{ day: 'Friday' }, m('carson', '4:10 pm', 'Hail hit the east side around 3. Check on open quotes there.', { seen: 'Seen by 2' }), { day: 'Today' },
    m('gabe', '9:40 am', '@Carson Eli and I are free Monday after 1. Routes attached.', { file: 'Monday-inspection-routes.pdf' }),
    m('eli', '9:51 am', 'I can take two inspections Monday.'), m('eli', '9:58 am', 'East side: two more doors want a look after the hail.')] },
jaran: { kind: 'dm', conv: true, members: ['carson', 'jaran'], job: 'P-1036', unread: 1, when: 'Fri 4:52 pm', cust: 'chris-jensen',
  msgs: [{ day: 'Thursday' }, { sys: OWNER + ' linked this chat to P-1036, 915 N Prairie Rose Dr' },
    m('carson', '2:05 pm', 'Wednesday install at P-1036 is on. Site plan is in the project files.', { seen: 'Seen', file: 'P-1036-site-plan.pdf' }),
    m('carson', '2:12 pm', 'Can you be on site by 6:45? Supplier drops at 7.', { seen: 'Seen' }), { call: 'Voice call, 4 min', meta: 'Carson and Jaran · 2:20 pm' },
    m('jaran', '3:02 pm', 'Yes. Driveway is clear for the drop.', { photo: 'driveway at Prairie Rose Dr' }), { day: 'Friday' }, m('jaran', '4:52 pm', 'Trailer loaded. Need the dumpster spot.')] },
gabe: { kind: 'dm', conv: true, members: ['carson', 'gabe'], job: 'P-1039', unread: 2, when: 'Fri',
  msgs: [{ day: 'Friday' }, m('gabe', '', 'Signed copy for the job file.', { file: 'P-1039-agreement-signed.pdf' }), m('gabe', '', 'Kestrel Ct agreement is signed.')] },
everyone: { name: 'Everyone', kind: 'channel', ini: 'DC', conv: true, members: all, when: 'Thu', sms: true, facts: [['Reaches', 'All ' + all.length + ' people'], ['Delivery', 'In the app and by text message']],
  msgs: [{ day: 'Thursday' }, m('carson', '4:30 pm', 'Hail in the forecast for Friday. Tarp any open deck.', { seen: 'Sent to all ' + Object.keys(PEOPLE).length + ' people in the app and by text · Seen by 3 of ' + Object.keys(PEOPLE).length })] },
eli: { kind: 'dm', conv: true, members: ['carson', 'eli'], job: 'P-1032', when: 'Wed',
  msgs: [{ day: 'Wednesday' }, m('eli', '', 'Juniper Ln: cleanup is done. Walk is Saturday at 3.')] },
'storm-watch': { name: 'Storm watch', kind: 'channel', ini: 'SW', members: all, when: 'Fri', msgs: [{ day: 'Friday' }, m('gabe', '', 'Hail report for Friday is posted.')] },
safety: { name: 'Safety', kind: 'channel', ini: 'SF', members: all, when: 'Wed', muted: true, msgs: [{ day: 'Wednesday' }, m('jaran', '', 'Harness check is done.')] }
};
const st = this.state || {}, out = {};
(st.pgNew || []).forEach((c) => { out[c.id] = c; });
Object.keys(base).forEach((k) => { out[k] = base[k]; });
((st.pgMade || {}).channels || []).forEach((c) => { out[c.id] = c; });
Object.keys(out).forEach((k) => { const extra = (st.cpTeam || {})['chat:' + k] || []; if (extra.length) out[k] = Object.assign({}, out[k], { members: out[k].members.concat(extra.filter((x) => out[k].members.indexOf(x) < 0)) }); });
return out;
}
pgFolders() {
const st = this.state || {}, me = person(st.shWho);
const base = me.id === 'carson' ? [{ id: 'storm', name: 'Storm jobs', chats: ['sales-team', 'storm-watch', 'everyone'] }, { id: 'insurance', name: 'Insurance claims', chats: ['eli'] }, { id: 'warranty', name: 'Warranty', chats: ['eli'] }] : [];
return base.concat(((st.pgMade || {}).folders || []).filter((f) => f.owner === me.id));
}
pgTeams() {
const st = this.state || {}, me = person(st.shWho);
const base = [{ id: 'sales', name: 'Sales team', members: ['gabe', 'eli'], chats: ['sales-team', 'gabe', 'eli'] }, { id: 'install', name: 'Install', members: ['jaran'], chats: ['jaran'] }];
return base.concat((st.pgMade || {}).teams || []).filter((t) => me.id === 'carson' || t.members.indexOf(me.id) >= 0);
}
pgFile(name, by, day, job) {
const f = MESSAGES.files.find((x) => x[0] === name) || [name, ''], photo = f[1] === 'photo' || !/\.pdf$/i.test(name);
return { name: photo ? name.replace(/^./, (c) => c.toUpperCase()) : name, kind: photo ? 'Photo' : 'PDF', size: photo ? '' : f[1], who: (PEOPLE[by] || PEOPLE.carson).name, when: day, doc: this.kitDocRec(null, name), job: job || '' };
}
pgJobLine(id) { const j = this.kitJobOf(id) || {}, s = step(j.step) || { name: 'Callback', color: '#8A97A6' }; return { id, label: id + ' · ' + s.name, sw: 'background:' + s.color, href: this.cpJobHref(id), where: j.addr || j.where || 'no address yet' }; }
pageVals() {
const st = this.state || {}, S = () => this.state || {}, set = (o, cb) => this.setState(o, cb), pn = this.shPanel(), who = st.shWho, R = role(who), me = person(who), owner = R === 'owner', off = this.shOffline();
const custOk = may(who, 'customers') !== 'none';
const tab = st.pgTab === 'customers' && !custOk ? 'chats' : st.pgTab;
const chats = this.pgChats(), vis = (id) => !!chats[id] && chats[id].members.indexOf(me.id) >= 0;
const unreadOf = (id) => (me.id === 'carson' && !(st.pgRead || {})[id] ? chats[id].unread || 0 : 0);
const fil = Object.assign(this.pgFilDefault(), st.pgFil || {}), q = String((st.pgQ || {})[tab] || '').trim().toLowerCase();
const setFil = (k, v) => set({ pgFil: Object.assign({}, S().pgFil, { [k]: v }) });
const title = (c) => { if (c.kind !== 'dm') return c.name; const o = c.members.find((x) => x !== me.id) || c.members[0]; return PEOPLE[o].name; };
const other = (c) => PEOPLE[c.members.find((x) => x !== me.id) || c.members[0]];
const lastMsg = (id) => { const c = chats[id], all = (c.msgs || []).concat((st.pgSent || {})[id] || []).filter((x) => x.text || (x.atts || []).length); return all[all.length - 1]; };
const preview = (id) => { const c = chats[id], x = lastMsg(id); if (!x) return 'No messages yet.'; const tx = x.text || x.atts[0].name; if (x.by === me.id) return 'You: ' + tx; return (c.kind === 'dm' ? '' : PEOPLE[x.by].name + ': ') + tx; };
const row = (id, sel) => { const c = chats[id], o = c.kind === 'dm' ? other(c) : null, n = unreadOf(id), jl = c.job ? this.pgJobLine(c.job) : null;
return { id, ini: o ? o.init : c.ini, avc: o ? '' : 'th-avK', avs: o ? o.avatar : '', name: title(c), chip: o ? (o.role === 'sales' ? 'Sales team' : o.roleName) : c.kind === 'channel' ? c.members.length + ' people' : '', hasChip: !!o || c.kind === 'channel',
when: (lastMsg(id) || {}).sent ? '10:12 am' : c.when || 'today', msg: preview(id), hasJob: !!jl, job: jl ? jl.label : '', sw: jl ? jl.sw : '', n, hasN: n > 0, unread: n > 0 ? '1' : '0', cur: id === sel ? 'true' : 'false',
pick: () => set({ pgSel: Object.assign({}, S().pgSel, { [tab]: id }), pgRead: Object.assign({}, S().pgRead, { [id]: true }) }) }; };
const match = (r) => !q || (r.name + ' ' + r.msg).toLowerCase().indexOf(q) >= 0;
const unreadTotal = Object.keys(chats).filter((k) => chats[k].conv && vis(k)).reduce((a, k) => a + unreadOf(k), 0);
const drafts = this.cpWaiting().length;
const HINT = { chats: 'Every chat you are in: one to one, groups and channels. Customers never see these.', folders: 'Your own saved groups of chats. A chat can sit in more than one folder.',
teams: 'One group chat per team, plus the people on it.', channels: 'Topic chats anyone in the company can join. Everyone reaches the whole company at once.', customers: this.cpTalk() ? 'Texts and emails with customers, kept apart from company chat.' : 'Contact details for customers on your own jobs, read only. Customer messages are for Carson, Allen and Sales.' };
const pill = (k, id, label, n) => ({ label, n: String(n), on: fil[k] === id ? 'true' : 'false', pick: () => setFil(k, id) });
const nameOpen = (kind) => (e) => this.shOpen('PG-NAME', e.currentTarget, { pgNameKind: kind, pgName: '', pgNameErr: '' });
let L = { title: '', sub: '', search: '', fLabel: 'Show', filters: [], hasAdd: false, addText: '', add: null, rows: [], none: '', noneAct: false, noneLabel: '', noneGo: null };
let selId = '';
if (tab === 'chats') {
const ids = Object.keys(chats).filter((k) => chats[k].conv && vis(k));
const unr = ids.filter((k) => unreadOf(k) > 0), men = ids.filter((k) => chats[k].mention && me.id === 'carson');
selId = vis((st.pgSel || {}).chats) ? st.pgSel.chats : ids[0];
const pickIds = fil.chats === 'unread' ? unr : fil.chats === 'mentions' ? men : ids;
L = Object.assign(L, { title: 'Conversations', sub: unreadTotal ? unreadTotal + ' unread' : 'All read', search: 'Search people and chats', filters: [pill('chats', 'all', 'All', ids.length), pill('chats', 'unread', 'Unread', unr.length), pill('chats', 'mentions', 'Mentions', men.length)],
rows: pickIds.map((k) => row(k, selId)).filter(match) });
L.none = fil.chats === 'unread' ? 'Nothing unread.' : fil.chats === 'mentions' ? 'No one mentioned you.' : 'No chat matches.';
} else if (tab === 'folders') {
const fs = this.pgFolders(), cur = fs.find((f) => f.id === fil.folders) || fs[0];
selId = vis((st.pgSel || {}).folders) ? st.pgSel.folders : Object.keys(chats).find((k) => chats[k].conv && vis(k));
L = Object.assign(L, { title: 'Folders', sub: cur ? cur.name : 'None yet', search: 'Search this folder', fLabel: 'Folder', filters: fs.map((f) => Object.assign(pill('folders', f.id, f.name, f.chats.filter(vis).length), { on: cur && cur.id === f.id ? 'true' : 'false' })),
hasAdd: true, addText: 'New folder', add: nameOpen('folder'), rows: cur ? cur.chats.filter(vis).map((k) => row(k, selId)).filter(match) : [] });
L.none = cur ? (q ? 'No chat matches.' : 'No chats in ' + cur.name + ' yet.') : 'No folders yet. A folder keeps a group of chats together.';
if (!cur) Object.assign(L, { noneAct: true, noneLabel: 'New folder', noneGo: nameOpen('folder') });
} else if (tab === 'teams') {
const ts = this.pgTeams(), cur = ts.find((t) => t.id === fil.teams) || ts[0];
selId = vis((st.pgSel || {}).teams) ? st.pgSel.teams : Object.keys(chats).find((k) => chats[k].conv && vis(k));
L = Object.assign(L, { title: 'Teams', sub: cur ? cur.name : 'None yet', search: 'Search this team', fLabel: 'Team', filters: ts.map((t) => Object.assign(pill('teams', t.id, t.name, t.members.length), { on: cur && cur.id === t.id ? 'true' : 'false' })),
hasAdd: owner, addText: 'New team', add: nameOpen('team'), rows: cur ? cur.chats.filter(vis).map((k) => row(k, selId)).filter(match) : [] });
L.none = cur ? (q ? 'No chat matches.' : 'No chats on ' + cur.name + ' yet.') : 'You are not on a team yet.';
} else if (tab === 'channels') {
const ids = Object.keys(chats).filter((k) => chats[k].kind === 'channel' && vis(k)), mu = ids.filter((k) => chats[k].muted);
selId = vis((st.pgSel || {}).channels) && chats[st.pgSel.channels].kind === 'channel' ? st.pgSel.channels : ids[0];
L = Object.assign(L, { title: 'Channels', sub: ids.length + ' channels', search: 'Search channels', filters: [pill('channels', 'all', 'All', ids.length), pill('channels', 'muted', 'Muted', mu.length)],
hasAdd: owner, addText: 'New channel', add: nameOpen('channel'), rows: (fil.channels === 'muted' ? mu : ids).map((k) => row(k, selId)).filter(match) });
L.none = fil.channels === 'muted' ? 'No muted channels.' : 'No channel matches.';
} else {
const cs = this.cpVisible(), T = this.cpThreads(), cur = this.cpCustomer().id, talk = this.cpTalk();
if (!talk && (fil.customers === 'drafts' || fil.customers === 'msgs')) fil.customers = 'all';
const withT = cs.filter((c) => T[c.id]), mine = cs.filter((c) => this.cpMine(c.id)), dr = cs.filter((c) => this.cpWaiting().some((d) => d.cust === c.id));
const base = fil.customers === 'mine' ? mine : fil.customers === 'drafts' ? dr : fil.customers === 'msgs' ? withT : cs;
const list = q ? cs.filter((c) => (c.name + ' ' + ((this.kitJobOf(c.jobs[0]) || {}).addr || (this.kitJobOf(c.jobs[0]) || {}).where || '')).toLowerCase().indexOf(q) >= 0) : base;
L = Object.assign(L, { title: 'Customers', sub: !talk ? 'Contact details, read only' : drafts ? drafts + (drafts === 1 ? ' draft waiting' : ' drafts waiting') : 'No drafts waiting', search: 'Search customers and addresses',
filters: [pill('customers', 'all', 'All', cs.length)].concat(talk ? [pill('customers', 'msgs', 'With messages', withT.length)] : [], [pill('customers', 'mine', 'Mine', mine.length)], talk ? [pill('customers', 'drafts', 'Drafts waiting', dr.length)] : []), rows: list.map((c) => this.cpRow(c, cur)) });
L.none = fil.customers === 'drafts' && !q ? 'No drafts waiting.' : 'No customer matches.';
}
if (!pn.ready) Object.assign(L, { sub: '', filters: [] });
L.isNone = !L.rows.length;
L.q = (st.pgQ || {})[tab] || '';
L.onQ = (e) => set({ pgQ: Object.assign({}, S().pgQ, { [tab]: e.target.value }) });
// The tab row. Pressed again, Conversations clears the filters and goes to the first unread chat; Customers toggles "Drafts waiting".
const goUnread = () => setTimeout(() => { try { const b = document.querySelector('.th-rows [data-unread="1"]') || document.querySelector('.th-rows .th-row'); const ul = document.querySelector('.th-rows'); if (ul) ul.scrollTop = 0; if (b) { b.scrollIntoView({ block: 'nearest' }); b.focus({ preventScroll: true }); } } catch (e) {} }, 30);
const tabs = [['chats', 'Conversations', 'cpi-chat', unreadTotal, ' unread'], ['folders', 'Folders', 'cpi-folder', 0], ['teams', 'Teams', 'cpi-team', 0], ['channels', 'Channels', 'cpi-hash', 0]];
if (custOk) tabs.push(['customers', 'Customers', 'cpi-cust', drafts, drafts === 1 ? ' draft waiting' : ' drafts waiting']);
const pgTabs = tabs.map((t) => ({ id: t[0], label: t[1], icon: t[2], n: String(t[3]), hasN: pn.ready && t[3] > 0, nWord: t[4] || '', on: tab === t[0] ? 'true' : 'false',
pick: () => {
if (tab !== t[0]) { set({ pgTab: t[0] }); if (t[0] === 'customers') this.cpSeen(); return; }
if (t[0] === 'chats') { set({ pgFil: Object.assign({}, S().pgFil, { chats: 'all' }), pgQ: Object.assign({}, S().pgQ, { chats: '' }) }); goUnread(); }
else if (t[0] === 'customers') setFil('customers', fil.customers === 'drafts' || !this.cpTalk() ? 'all' : 'drafts');
else { set({ pgQ: Object.assign({}, S().pgQ, { [t[0]]: '' }) }); goUnread(); }
} }));
// The open team chat (the customer panel draws its own thread).
const cid = tab === 'customers' ? '' : selId, c = cid ? chats[cid] : null, key = 'chat:' + cid;
let T = { on: false };
if (c) {
const o = c.kind === 'dm' ? other(c) : null, jl = c.job ? this.pgJobLine(c.job) : null;
let day = 'today';
const msgs = []; const files = [];
const sent = (st.pgSent || {})[cid] || [], lastD = ((c.msgs || []).filter((x) => x.day).pop() || {}).day;
(c.msgs || []).concat(sent.length && lastD !== 'Today' ? [{ day: 'Today' }] : [], sent).forEach((x) => {
if (x.day) { day = this.cpDayShort(x.day); msgs.push({ isDay: true, text: x.day }); return; }
if (x.sys) { msgs.push({ isSys: true, text: x.sys }); return; }
if (x.call) { msgs.push({ isCall: true, text: x.call, meta: x.meta }); return; }
const p = PEOPLE[x.by] || me, atts = [];
if (x.file) { const f = this.pgFile(x.file, x.by, day, c.job); atts.push(f); files.push(f); }
if (x.photo) { const f = this.pgFile(x.photo, x.by, day, c.job); atts.push(f); files.push(f); }
(x.atts || []).forEach((a) => { const f = a.kind === 'voice' ? { name: a.name, kind: 'Voice' } : this.pgFile(a.name, x.by, day, a.job || c.job); atts.push(f); if (a.kind !== 'voice') files.push(f); });
const mine = x.by === me.id;
msgs.push({ isIn: !mine, isOut: mine, ini: p.init, avs: p.avatar, who: p.name, meta: mine ? (x.at ? x.at + ' · ' : '') + (x.seen || 'Sent') : p.roleName + (x.at ? ' · ' + x.at : ''), text: x.text, atts: this.cpAttView(atts), hasAtts: atts.length > 0 });
});
const people = c.members.map((pid) => { const p = PEOPLE[pid]; return { ini: p.init, avs: p.avatar, name: p.name + (pid === me.id ? ' (you)' : ''), role: p.roleName + ' · ' + p.duty, contact: pid !== me.id, phone: p.phone, email: p.email }; });
const links = [];
if (jl) links.push({ sw: jl.sw, title: c.job + ' · ' + jl.where, sub: 'Project · ' + jl.label.split(' · ')[1], href: jl.href });
const seeC = (id) => this.cpVisible().some((x) => x.id === id); // D112.2: only customers on the viewer's list
if (c.cust && custOk && seeC(c.cust)) { const cu = customer(c.cust); links.push({ sw: 'background:#FFFFFF;box-shadow:inset 0 0 0 1.5px #8A97A6;border-radius:50%', title: cu.name, sub: 'Customer', href: 'TeamHub-Customers.dc.html#customer=' + cu.id }); }
((st.cpLinks || {})[key] || []).filter((l) => !/#customer=/.test(l.href) || seeC(l.href.split('#customer=')[1])).forEach((l) => links.push(l));
const ph = c.kind === 'dm' ? 'Message ' + o.name : c.id === 'everyone' || cid === 'everyone' ? 'Message everyone at ' + COMPANY.name : 'Message ' + title(c);
const callOpen = (video) => (e) => this.cpCallOpen(e, { name: o.name, phone: o.phone, video });
T = { on: true, id: cid, ini: o ? o.init : c.ini, avc: o ? '' : 'th-avK', avs: o ? o.avatar : '', title: title(c), sub: o ? o.roleName : c.members.length + ' people',
hasJob: !!jl, job: jl ? jl.label : '', sw: jl ? jl.sw : '', jobHref: jl ? jl.href : '', jobAria: jl ? 'Open ' + c.job + ', ' + jl.label.split(' · ')[1] : '',
canCall: !!o, call: callOpen(false), video: callOpen(true), add: (e) => this.cpAddOpen(e, key, c.members, false),
msgs, empty: !msgs.some((x) => !x.isDay), ph, send: cid === 'everyone' ? 'Send to everyone' : 'Send', sms: !!c.sms, smsOn: st.pgSms ? 'true' : 'false', smsToggle: () => set({ pgSms: !S().pgSms }),
dSub: c.kind === 'dm' ? 'Chat · ' + o.roleName : c.kind === 'team' ? 'Team chat · ' + c.name : 'Company channel · ' + (cid === 'everyone' ? COMPANY.name : c.name),
facts: (c.facts || []).map((f) => ({ k: f[0], v: f[1] })), hasFacts: !!(c.facts && c.facts.length), pTitle: c.kind === 'dm' ? 'People in this chat' : c.kind === 'channel' ? 'People' : 'People in this chat', people,
links, hasLinks: links.length > 0, noLinks: !links.length, link: (e) => this.cpLinkOpen(e, key),
files: files.map((f) => ({ name: f.name, meta: f.kind + (f.size ? ' · ' + f.size : '') + ' · ' + f.who + ', ' + f.when, open: (e) => this.cpFileOpen(e, f) })), hasFiles: files.length > 0, noFiles: !files.length };
T.comp = this.cpCompose(key, c.job || '', (e) => {
const txt = String(((S().cpText || {})[key]) || '').trim(), atts = (S().cpAtt || {})[key] || [];
if (!txt && !atts.length) { this.cpErrSet(key, 'Write a message first.'); return; }
const msg = { by: me.id, at: '10:12 am', text: txt, atts, sent: true, seen: this.shOffline() ? 'Saved. Sends when you are back online.' : cid === 'everyone' && S().pgSms ? 'Sent in the app and by text' : 'Sent' };
set({ pgSent: Object.assign({}, S().pgSent, { [cid]: ((S().pgSent || {})[cid] || []).concat(msg) }), cpText: Object.assign({}, S().cpText, { [key]: '' }), cpAtt: Object.assign({}, S().cpAtt, { [key]: [] }), cpErr: Object.assign({}, S().cpErr, { [key]: '' }), cpRec: '' });
});
}
// New chat sheet
const nc = st.pgNc || { who: {} }, ncJobs = OPEN_JOBS.filter((j) => owner || own(j, who));
const ncStart = () => {
const f = S().pgNc || {}, picked = Object.keys(f.who || {}).filter((k) => f.who[k]), txt = String(f.text || '').trim();
if (!picked.length || !txt) { set({ pgNc: Object.assign({}, f, { err: !picked.length ? 'Pick at least one teammate.' : 'Write the first message.' }) }); return; }
const dm = picked.length === 1 && !f.job ? Object.keys(this.pgChats()).find((k) => { const x = this.pgChats()[k]; return x.kind === 'dm' && x.members.length === 2 && x.members.indexOf(me.id) >= 0 && x.members.indexOf(picked[0]) >= 0; }) : null;
if (dm) { this.setState({ pgSent: Object.assign({}, S().pgSent, { [dm]: ((S().pgSent || {})[dm] || []).concat({ by: me.id, at: '10:12 am', text: txt, sent: true, seen: this.shOffline() ? 'Saved. Sends when you are back online.' : 'Sent' }) }), pgTab: 'chats', pgSel: Object.assign({}, S().pgSel, { chats: dm }), pgFil: Object.assign({}, S().pgFil, { chats: 'all' }), pgQ: Object.assign({}, S().pgQ, { chats: '' }), shDirty: false }, () => { this.shClose(true); this.shToast('Sent in your chat with ' + PEOPLE[picked[0]].name); }); return; }
const id = 'new-' + ((S().pgNew || []).length + 1), members = [me.id].concat(picked);
const chat = { id, kind: picked.length === 1 ? 'dm' : 'team', name: picked.map((p) => PEOPLE[p].name).join(', '), ini: picked.map((p) => PEOPLE[p].init[0]).join('').slice(0, 2), conv: true, members, job: f.job || '', when: '10:12 am',
msgs: [{ day: 'Today' }].concat(f.job ? [{ sys: me.name + ' linked this chat to ' + f.job }] : [], [{ by: me.id, at: '10:12 am', text: txt, sent: true, seen: this.shOffline() ? 'Saved. Sends when you are back online.' : 'Sent' }]) };
set({ pgNew: [chat].concat(S().pgNew || []), pgTab: 'chats', pgSel: Object.assign({}, S().pgSel, { chats: id }), pgFil: Object.assign({}, S().pgFil, { chats: 'all' }), pgQ: Object.assign({}, S().pgQ, { chats: '' }), shDirty: false }, () => {
this.shClose(true); this.shToast('Chat started with ' + chat.name); });
};
const ncSet = (o) => set({ pgNc: Object.assign({}, S().pgNc, o, { err: '' }), shDirty: true });
// Name dialog: New folder, New team, New channel
const nk = st.pgNameKind || 'folder', NK = { folder: 'New folder', team: 'New team', channel: 'New channel' };
const nameSave = () => {
const v = String(S().pgName || '').trim(); if (!v) { set({ pgNameErr: 'Enter a name.' }); return; }
const id = nk + '-' + Date.now(), made = Object.assign({ folders: [], teams: [], channels: [] }, S().pgMade);
const o = {};
if (nk === 'folder') { made.folders = made.folders.concat({ id, name: v, chats: [], owner: me.id }); o.pgFil = Object.assign({}, S().pgFil, { folders: id }); }
if (nk === 'team') { made.teams = made.teams.concat({ id, name: v, members: [me.id], chats: [] }); o.pgFil = Object.assign({}, S().pgFil, { teams: id }); }
if (nk === 'channel') { made.channels = made.channels.concat({ id, name: v, kind: 'channel', ini: v.slice(0, 2).toUpperCase(), members: Object.keys(PEOPLE).filter((p) => !gone(p)), when: 'today', msgs: [] }); o.pgSel = Object.assign({}, S().pgSel, { channels: id }); o.pgFil = Object.assign({}, S().pgFil, { channels: 'all' }); }
set(Object.assign({ pgMade: made, shDirty: false }, o), () => { this.shClose(true); this.shToast(NK[nk].replace('New ', '').replace(/^./, (x) => x.toUpperCase()) + ' ' + v + ' made'); });
};
const custOn = tab === 'customers';
return Object.assign({ pgCo: COMPANY.name + ' · ' + Object.keys(PEOPLE).filter((p) => !gone(p)).length + ' people', pgTabs, pgHint: HINT[tab], pgList: L, pgPn: pn, pgAsOf: pn.offline, pgTeamOn: !custOn && T.on, pgT: T, pgCustOn: custOn,
pgDetailsOn: st.cpDetails !== false ? 'true' : 'false', pgDetails: st.cpDetails !== false && !custOn && T.on, pgDetailsToggle: () => set({ cpDetails: S().cpDetails === false }),
pgEveryone: () => set({ pgTab: 'channels', pgSel: Object.assign({}, S().pgSel, { channels: 'everyone' }), pgFil: Object.assign({}, S().pgFil, { channels: 'all' }), pgQ: Object.assign({}, S().pgQ, { channels: '' }) }, () => setTimeout(() => { const t = this.shEl('cp-msg-chat'); if (t) t.focus(); }, 30)),
pgNewChat: (e) => this.shOpen('PG-NEW', e.currentTarget, { pgNc: { who: {}, job: '', text: '', err: '' } }),
pgNcPeople: Object.keys(PEOPLE).filter((p) => !gone(p)).filter((k) => k !== me.id).map((k) => ({ name: PEOPLE[k].name, role: PEOPLE[k].roleName, on: (nc.who || {})[k] ? 'true' : 'false', pick: () => ncSet({ who: Object.assign({}, (S().pgNc || {}).who, { [k]: !((S().pgNc || {}).who || {})[k] }) }) })),
pgNcJobs: [{ v: '', label: 'No job' }].concat(ncJobs.map((j) => ({ v: j, label: j + ' · ' + ((this.kitJobOf(j) || {}).addr || (this.kitJobOf(j) || {}).where || '') }))).map((o) => Object.assign(o, { sel: (nc.job || '') === o.v })),
pgNcJob: nc.job || '', pgNcText: nc.text || '', pgNcErr: nc.err || '', pgNcHasErr: !!nc.err,
pgNcJobIn: (e) => ncSet({ job: e.target.value }), pgNcTextIn: (e) => ncSet({ text: e.target.value }), pgNcStart: ncStart,
pgNameTitle: NK[nk], pgNameLabel: nk === 'folder' ? 'Folder name' : nk === 'team' ? 'Team name' : 'Channel name', pgName: st.pgName || '', pgNameErr: st.pgNameErr || '', pgNameHasErr: !!st.pgNameErr,
pgNameCount: String(st.pgName || '').length + ' of 60', pgNameIn: (e) => set({ pgName: String(e.target.value).slice(0, 60), pgNameErr: '', shDirty: true }), pgNameSave: nameSave,
pgNameKey: (e) => { if (e.key === 'Enter') { e.preventDefault(); nameSave(); } } }, this.cpVals(custOn));
}
// #chat=<id or person> selects a chat; #customer=<id> selects a customer the viewer may open (D112.2).
pgHash() {
const raw = ((this.state || {}).kitHash || {}).raw || '', o = {};
raw.split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) { try { o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
const S = () => this.state || {}, who = S().shWho, me = person(who);
if (o.customer && customer(o.customer) && may(who, 'customers') !== 'none' && this.cpVisible().some((c) => c.id === o.customer)) { this.setState({ pgTab: 'customers', cpCust: o.customer }); this.cpSeen(o.customer); this.pgRowShow(); return; }
if (o.chat) {
const chats = this.pgChats(); let id = chats[o.chat] ? o.chat : null;
if (!id && PEOPLE[o.chat]) id = Object.keys(chats).find((k) => chats[k].kind === 'dm' && chats[k].members.indexOf(o.chat) >= 0 && chats[k].members.indexOf(me.id) >= 0) || null;
if (!id && o.chat === me.id) id = null;
if (!id && PEOPLE[o.chat] && o.chat !== me.id) { const nid = 'dm-' + o.chat; this.setState({ pgNew: [{ id: nid, kind: 'dm', conv: true, members: [me.id, o.chat], when: 'today', msgs: [] }].concat((S().pgNew || []).filter((x) => x.id !== nid)), pgTab: 'chats', pgSel: Object.assign({}, S().pgSel, { chats: nid }) }); return; }
if (id && chats[id].members.indexOf(me.id) >= 0) this.setState({ pgTab: chats[id].conv ? 'chats' : 'channels', pgSel: Object.assign({}, S().pgSel, chats[id].conv ? { chats: id } : { channels: id }), pgRead: Object.assign({}, S().pgRead, { [id]: true }) });
}
}
pgRowShow() { setTimeout(() => { try { const r = document.querySelector('.th-rows .th-row[aria-current="true"]'), ul = r && r.closest('.th-rows'); if (ul && ul.scrollHeight > ul.clientHeight + 1) ul.scrollTop += r.getBoundingClientRect().top - ul.getBoundingClientRect().top - 8; } catch (e) {} }, 60); }
pgScrollEnd() { setTimeout(() => { try { document.querySelectorAll('.th-msgs').forEach((el) => { el.scrollTop = el.scrollHeight; }); } catch (e) {} }, 0); }
pgMount() { this.pgHash(); this.cpSync(); this.pgScrollEnd(); }
pgUpdate(p) {
const s = this.state || {};
if (((s.kitHash || {}).raw || '') !== ((p.kitHash || {}).raw || '')) this.pgHash();
const k = [s.pgTab, JSON.stringify(s.pgSel), s.cpCust, JSON.stringify(s.pgSent), (s.cpOut || []).length, (s.cpNotes || []).length, (s.kitDel || []).map((r) => r.status).join()].join('|');
if (k !== this._pgK) { this._pgK = k; this.pgScrollEnd(); }
this.cpSync();
this.cpFocusBack(p);
}
pgReset() {
this.setState({ pgFil: this.pgFilDefault(), pgQ: {} });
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
