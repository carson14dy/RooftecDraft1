// The sample build's Index board (logic move, 2026-12-14). The design's own logic for the pinned Index.dc.html, relocated here from
// app/ui/legacy/Index.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  LEAD_SOURCES, story, person, PEOPLE, DELETED, JOBS, JOB_ORDER, own,
  moneyNow, step, contractNow, STEPS, usd, LEADS, NOW, CUSTOMERS,
  DOCS, moneyDocs, word, panel, nextP, customer,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Index.dc.html', title: 'Index', nav: 'index', frame: null, tab: null, defaultJob: null, area: null };
// PAGE end

export function sampleIndex(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's name is the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Index: find anything on file. Eight tabs picked by the hash (#tab=…&q=…&source=…); the search field filters the open tab as you type.
// Owner: everything, with merge, delete and export. Sales: own jobs, customers, properties, photos and warranties; documents without invoices,
// receipts and credit memos; archive read, Restore own; no Deleted tab, no Export. General contractor (Carson, 2026-11-16): reads every tab
// except Deleted, no amount on any row, documents without a customer amount only; no merge, restore, delete or export.
pgTabList() { return [['jobs', 'Jobs', 'jobs'], ['customers', 'Customers', 'customers'], ['properties', 'Properties', 'properties'], ['documents', 'Documents', 'documents'], ['photos', 'Photos', 'photos'], ['warranties', 'Warranties', 'warranties'], ['archive', 'Archive', 'retired jobs'], ['deleted', 'Deleted', 'deleted records']]; }
pgFromHash() {
let raw = ''; try { raw = String(window.location.hash || '').replace(/^#/, ''); } catch (e) {}
const o = {}; raw.split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) { try { o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); } catch (e) {} } });
const tab = this.pgTabList().some((t) => t[0] === o.tab) ? o.tab : '';
const source = LEAD_SOURCES.concat(['Callback']).find((x) => x.toLowerCase() === String(o.source || '').toLowerCase()) || '';
return { tab, q: o.q || '', source };
}
pgHashSet(patch) {
const st = Object.assign({}, this.state || {}, patch || {});
const h = '#tab=' + (st.pgTab || 'jobs') + (st.pgQ ? '&q=' + encodeURIComponent(st.pgQ) : '') + (st.pgSrc ? '&source=' + encodeURIComponent(st.pgSrc) : '');
try { window.history.replaceState(null, '', h); } catch (e) {}
}
pgFilters0() { return { pgStep: '', pgSrc: '', pgWho: '', pgYear: '', pgChip: '', pgPJob: '', pgPStage: '', pgPState: '', pgOld: false }; }
pageState() { const h = this.pgFromHash(); return Object.assign(this.pgFilters0(), { pgTab: h.tab || 'jobs', pgQ: h.q, pgSrc: h.source, pgSort: null, pgDf: '', pgDfT: '', pgDfErr: '', pgDfBusy: false, pgEx: 'csv', pgExOut: null, pgExBusy: false, pgFocus: '' }); }
pgMount() {
this._pgHash = () => { const h = this.pgFromHash(); if (!h.tab && !h.q && !h.source) return; this.setState({ pgTab: h.tab || (this.state || {}).pgTab || 'jobs', pgQ: h.q, pgSrc: h.source }); };
try { window.addEventListener('hashchange', this._pgHash); } catch (e) {}
}
pgUnmount() { try { window.removeEventListener('hashchange', this._pgHash); } catch (e) {} clearTimeout(this._pgT); }
pgReset() { this.setState(Object.assign(this.pgFilters0(), { pgQ: '', pgSort: null }), () => this.pgHashSet()); }
pgUpdate(p) {
const st = this.state || {}, was = p.kitStepOf || {}, now = st.kitStepOf || {};
// The kit's Undo on Restore clears kitStepOf only; withdraw the story fact too, so the record goes back where it was.
const undone = Object.keys(was).filter((id) => !now[id] && story()['restored.' + id]);
if (undone.length) { undone.forEach((id) => story('restored.' + id, false)); this.setState({ shStory: story() }); }
if (p.shPop === 'P-15' && st.shPop !== 'P-15') this._pgFiling = null;
if (p.shPop === 'P-126' && !st.shPop && story()['merged.terry-olsen']) this.pgFocusTo(() => this.shEl('pg-dup-undo'));
if (p.shPop === 'PG-DFG' && !st.shPop && this._pgAfterDf && story()['purged.' + this._pgAfterDf.df]) { const nid = this._pgAfterDf.id; this._pgAfterDf = null; this.pgFocusTo(() => { const r = nid ? [...document.querySelectorAll('.pg-tw tbody tr')].find((t) => t.firstElementChild && t.firstElementChild.textContent.trim() === nid) : null; return (r && r.querySelector('a[href],button')) || this.shEl('pg-sec-h'); }); }
if (st.pgFocus && st.pgFocus !== p.pgFocus) { const el = this.shEl(st.pgFocus); if (el) el.focus(); this.setState({ pgFocus: '' }); }
// The duplicates rail changed (Not a duplicate, a merge, or a toast Undo of either): when focus fell to the page body, put it on the rail's control.
const dk = (story()['merged.terry-olsen'] ? 'm' : '') + (story()['index.notdup.terry-olsen'] ? 'n' : '');
if (this._pgDk !== undefined && this._pgDk !== dk) this.pgFocusTo(() => { const a = document.activeElement; if (a && a !== document.body && a.isConnected) return null; return this.shEl(dk === 'm' ? 'pg-dup-undo' : dk ? 'sh-undo-b' : 'pg-dup-cmp') || this.shEl('pg-sec-h'); });
this._pgDk = dk;
}
// Focus after a popup closes on a record that is gone: runs after the shell puts focus back, so it wins.
pgFocusTo(get) { setTimeout(() => { try { const el = get(); if (el && el.isConnected) el.focus(); } catch (e) {} }, 30); }
pgLeadFiled(id) { if (!this._pgFiling) return; story('index.filed.' + this._pgFiling, id); this._pgFiling = null; this.setState({ shStory: story() }); }
pgCallback() { this.setState({ shStory: story() }); }
pgDfOpen(id, e) { this._pgAfterDf = null; this.shOpen('PG-DFG', e.currentTarget, { pgDf: id, pgDfT: '', pgDfErr: '', pgDfBusy: false }); this._shFocusSel = '#pg-df-ref'; }
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, me = person(who), R = me.role, owner = R === 'owner', gc = R === 'gc';
const s = Object.assign({}, story(), st.shStory || {}), pn = this.shPanel(), offline = this.shOffline();
const nm = (id) => (PEOPLE[id] ? PEOPLE[id].name : 'not on file');
const ql = String(st.pgQ || '').trim().toLowerCase(), qd = ql.replace(/\D/g, '');
const hit = (fields) => !ql || fields.some((f) => { const t = String(f || '').toLowerCase(); return t.indexOf(ql) >= 0 || (qd.length >= 3 && t.replace(/\D/g, '').indexOf(qd) >= 0); });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const plus90 = (m, d) => { const t = new Date(Date.UTC(2026, m - 1, d + 90)); return MON[t.getUTCMonth()] + ' ' + t.getUTCDate() + ', ' + t.getUTCFullYear(); };
const tabs = this.pgTabList().filter((t) => t[0] !== 'deleted' || owner), tab = tabs.some((t) => t[0] === st.pgTab) ? st.pgTab : 'jobs';
const tabRow = tabs.find((t) => t[0] === tab);

// Records: restored, deleted, deleted for good, retired. Facts from the kit state and the story store, over the registry.
const stepOf = st.kitStepOf || {}, kRet = st.kitRetired || {}, kDel = st.kitDeleted || {};
const restored = (id) => !!stepOf[id] || !!s['restored.' + id], purged = (id) => !!s['purged.' + id];
const deleted = (id) => !purged(id) && !restored(id) && (DELETED.some((d) => d.id === id) || !!s['deleted.' + id] || !!kDel[id]);
const P1040 = Object.assign({}, JOBS['P-1041'], { id: 'P-1040', step: 'leads', contract: null, versions: [], agreement: null, schedule: [], ledger: [], knownSoFar: null, dup: 'Duplicate entry of P-1041' });
const jobOf = (id) => (id === 'P-1040' ? P1040 : this.kitJobOf(id) || {});
const retiredOf = (id) => {
if (restored(id)) return null;
const w = s['retired.' + id] || kRet[id];
if (w) return { why: '“' + String(w).replace(/^“|”$/g, '') + '”', who: 'not on file', on: 'Sat Nov 14', until: plus90(11, 14) };
const j = JOBS[id], m = j && j.step === 'lost-dead' && /^(\w{3}) (\d+) by (\w+): (.*)$/.exec(j.retired || '');
return m ? { why: m[4], who: m[3], on: { 5: 'Thu', 9: 'Mon' }[m[2]] + ' ' + m[1] + ' ' + m[2], until: plus90(11, Number(m[2])) } : null;
};
const stepNow = (id) => stepOf[id] || (restored(id) && JOBS[id] && JOBS[id].step === 'lost-dead' ? 'leads' : retiredOf(id) ? 'lost-dead' : jobOf(id).step);
const walk = Object.keys(s).filter((k) => /^lead\.P-\d+$/.test(k) && s[k] && typeof s[k] === 'object').map((k) => k.slice(5)).filter((id) => !JOBS[id]);
const ids = JOB_ORDER.concat(walk, ['P-1040']).filter((id) => !deleted(id) && !purged(id));
const sees = (id) => owner || gc || own(jobOf(id), who);
// D112.2: the General contractor reads every job, but a customer's name and phone only on his own jobs.
const hideCust = (id) => gc && !own(jobOf(id), who);
const hrefOf = (id) => { const j = jobOf(id); if (id === 'P-1040') return 'Pipeline.dc.html#stage-leads'; if (JOBS[id]) return this.shJobHref(id); return (j.callbackOf ? 'Survey2-Project.dc.html#job=' : 'Project-Lead.dc.html#job=') + id; };

// Jobs tab
const LAST = { 'P-1045': ['Fri Nov 13, 5:10 pm', 20261113.171], 'P-1046': ['Today, 9:52 am', 20261114.0952], 'P-1044': ['Wed Nov 11', 20261111], 'P-1043': ['Tue Nov 10', 20261110],
'P-1041': ['Fri Nov 13, 5:40 pm', 20261113.174], 'P-1039': ['Fri Nov 13, 2:20 pm', 20261113.142], 'P-1036': ['Fri Nov 13, 5:10 pm', 20261113.171], 'P-1032': ['Thu Nov 12', 20261112], 'P-1037': ['Oct 8, 2026', 20261008] };
const dayKey = (t) => { const m = /([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/.exec(t || ''); return m ? Number(m[3]) * 10000 + (MON.indexOf(m[1]) + 1) * 100 + Number(m[2]) : 0; };
const bal = (id, j) => {
if (j.callbackOf) return ['No charge', 'is-none'];
if (j.balance === 'Paid' || (moneyNow(id) || {}).outstanding === 0) return ['Paid', 'is-paid'];
if (j.contract == null) return ['No contract yet', 'is-none'];
return gc ? ['Not paid', 'is-due'] : ['Outstanding', 'is-due'];
};
const jobRows = ids.filter(sees).map((id) => {
const j = jobOf(id), sid = stepNow(id), stp = sid ? step(sid) : null, lw = LAST[id] || (j.lastWorked ? [j.lastWorked, dayKey(j.lastWorked)] : ['Today', 20261114.2]), b = bal(id, j);
const c = contractNow(id).amount;
return { id, n: Number(id.slice(2)), href: hrefOf(id), addr: j.addr || 'Property without an address', where: j.addr ? (j.dup || '') : (j.where || ''), customer: hideCust(id) ? '' : j.customer || 'Not named yet', phone: hideCust(id) ? '' : j.phone || '',
sid: sid || '', sym: !!stp, step: stp ? stp.name : 'Callback', stepIx: stp ? STEPS.indexOf(stp) : 12, whoId: j.accountable || j.crew || '', who: nm(j.accountable || j.crew), last: lw[0], lastK: lw[1],
year: id === 'P-1024' || id === 'P-1027' ? '2025' : '2026', source: j.source || (j.callbackOf ? 'Callback' : 'not on file'),
contract: j.callbackOf ? 'No charge' : j.contract == null ? 'none yet' : usd(c), cCls: c == null || j.callbackOf ? 'sv-r' : 'sv-r sv-num', bal: b[0], balCls: 'pg-word ' + b[1],
clock: id === 'P-1039' || id === 'P-1032', unpaid: (!!j.completed || (id === 'P-1032' && !!s['1032.physicalRecorded'])) && b[0] !== 'Paid' };
});
const chip = st.pgChip || '', fil = (r) => (!st.pgSrc || r.source === st.pgSrc) && (!st.pgWho || r.whoId === st.pgWho);
let jr = jobRows.filter((r) => fil(r) && (!st.pgStep || r.sid === st.pgStep || (st.pgStep === 'callback' && !r.sym)) && (!st.pgYear || r.year === st.pgYear)
&& (chip !== 'clock' || r.clock) && (chip !== 'unpaid' || r.unpaid) && hit([r.id, r.addr, r.where, r.customer, r.phone, r.step, r.source, r.who]));
const so = st.pgSort, SK = { id: 'n', addr: 'addr', customer: 'customer', step: 'stepIx', who: 'who', last: 'lastK' };
if (so) jr = jr.slice().sort((a, b) => { const x = a[SK[so.k]], y = b[SK[so.k]]; return (x < y ? -1 : x > y ? 1 : 0) * so.dir; });
const cols = [['id', 'P-number'], ['addr', 'Address'], ['customer', 'Customer'], ['step', 'Step'], ['who', 'Accountable'], ['last', 'Last worked']].map((c) => {
const on = so && so.k === c[0];
return { label: c[1], sort: on ? (so.dir > 0 ? 'ascending' : 'descending') : 'none', asc: on && so.dir > 0, desc: on && so.dir < 0, none: !on,
pick: () => this.setState({ pgSort: { k: c[0], dir: on ? -so.dir : 1 } }) };
});

// Opportunity Leads, not filed yet (no P-number)
const filedAs = (n) => { const p = s['index.filed.' + n] || (n === 1 ? s.leadFiled : ''); return p && s['lead.' + p] ? p : ''; };
const leadsAll = LEADS.filter((L) => (owner || gc || L.who === me.id) && !filedAs(L.n));
const inq = (t) => (/^today \d/.test(t) ? 'Sat Nov 14, ' + t.slice(6) : /^(Fri|Thu)/.test(t) ? t.replace(/ \(.*$/, '') : NOW.short + ', ' + NOW.time);
const leadRows = leadsAll.filter((L) => (!st.pgSrc || L.source === st.pgSrc) && (!st.pgWho || L.who === st.pgWho) && hit([L.what, L.short, L.where, L.source, L.received, nm(L.who)])).map((L) => ({
short: L.short, what: L.what, where: L.building ? 'Building ' + L.building + ', east side' : L.where, source: L.source, received: L.received, wait: L.wait, who: nm(L.who),
file: (e) => { this._pgFiling = L.n; const pre = L.n === 2 ? { source: 'Booking', address: '1408 E Aspen Ridge Pl' } : L.building ? { source: 'Canvass', pin: true, pinText: 'Building ' + L.building + ', east side' }
: L.source === 'Website form' ? { source: 'Website form', area: /^Brandon/.test(L.where) ? 'Brandon' : 'East side, Sioux Falls' } : { source: L.source };
this.kitOpen('P-15', e, { who: L.who, inquiry: inq(L.received) }, { kitLeadPrefill: pre }); } }));

// Customers tab (the two Terry Olsen records become one once merged)
const merged = s['merged.terry-olsen'] || '';
const consent = (c, jobs) => { if (c.id === 'pat-lindgren') return 'Pat: call, text and email yes · Sam: none'; const k = (JOBS[jobs[0]] || {}).consent; return k && k.call ? 'Call ' + k.call + ' · Text ' + k.text + ' · Email ' + k.email : 'Unknown on each channel'; };
const custAll = CUSTOMERS.filter((c) => !(merged && /^terry-olsen/.test(c.id) && c.id !== merged)).map((c) => {
const jobs = merged && c.id === merged ? ['P-1046', 'P-1029'] : c.jobs;
return { id: c.id, name: c.name, phone: c.phone, email: c.email, jobsL: jobs, jobs: jobs.join(' · '), consent: consent(c, jobs), href: 'CustomerDrawer.dc.html#customer=' + c.id,
note: merged && c.id === merged ? 'Merged record: both histories kept' : /^two records/.test(c.note || '') ? 'Possible duplicate: same phone as another record' : c.note ? c.note.charAt(0).toUpperCase() + c.note.slice(1) : '', addrs: jobs.map((id) => (JOBS[id] || {}).addr || '') };
}).filter((c) => owner || c.jobsL.some((id) => own(jobOf(id), who)));
const custRows = custAll.filter((c) => hit([c.name, c.phone, c.email, c.jobs].concat(c.addrs)));

// Properties tab (P-1037 shares P-1027's property)
const STRUCT = { 'P-1045': ['House', true], 'P-1043': ['House · separate garage roof'], 'P-1041': ['House · detached garage'], 'P-1039': ['House · garage'], 'P-1036': ['House with rear addition and attached garage'], 'P-1032': ['House · garage · porch'] };
const propMap = {}, propAll = [];
ids.filter(sees).forEach((id) => { const j = jobOf(id), key = j.addr ? 'a:' + j.addr.toLowerCase() : 'p:' + id; let p = propMap[key];
if (!p) { const w = String(j.where || ''); p = propMap[key] = { addr: j.addr || 'Property without an address', where: j.addr ? '' : w, loc: j.addr ? 'Street address' : /pin/i.test(w) ? 'Pin on the map' : /^Canton/.test(w) ? 'Town only' : 'Area only', s: STRUCT[id] || null, jobs: [], names: [] }; propAll.push(p); }
if (!p.s && STRUCT[id]) p.s = STRUCT[id]; const sid = stepNow(id); p.jobs.push({ id, href: hrefOf(id), step: sid ? step(sid).name : 'Callback' }); p.names.push(hideCust(id) ? '' : j.customer || ''); });
const propRows = propAll.filter((p) => hit([p.addr, p.where].concat(p.jobs.map((x) => x.id), p.names))).map((p) => ({ addr: p.addr, where: p.where, loc: p.loc, structs: p.s ? p.s[0] : 'not recorded', draft: !!(p.s && p.s[1]), jobs: p.jobs, repeat: p.jobs.length > 1,
again: (e) => this.kitOpen('P-15', e, { repeat: true }, { kitLeadPrefill: p.where && p.loc === 'Pin on the map' ? { source: 'Repeat customer', pin: true, pinText: p.where } : { source: 'Repeat customer', address: p.where || p.addr } }) }));

// Documents tab: the stored documents; the fingerprint is the one Document.dc.html prints
const hex = (x) => { let a = 2166136261, b = 5381, o = ''; for (let i = 0; i < x.length; i++) { a = Math.imul(a ^ x.charCodeAt(i), 16777619) >>> 0; b = (Math.imul(b, 33) + x.charCodeAt(i)) >>> 0; } for (let i = 0; i < 12; i++) { a = Math.imul(a ^ (a >>> 13) ^ b, 2246822519) >>> 0; o += (a >>> 28).toString(16); } return o; };
const fpOf = (x) => (x === 'contract-1039' ? '9f3c8a1be21a' : hex(x));
const DDATE = { 'quote-1041-v1': 'Fri Nov 13', 'quote-1039-v3': 'Tue Nov 10', 'contract-1039': 'Fri Nov 13', 'notice-1039': 'Fri Nov 13', 'execrec-1039': 'Fri Nov 13', 'invoice-1032-deposit': 'Fri Oct 30', 'receipt-1032-deposit': 'Mon Nov 2',
'invoice-1032-progress': 'Mon Nov 9', 'receipt-1036-deposit': 'Fri Nov 13', 'picklist-1036': 'Thu Nov 12', 'inspection-1041': 'Mon Nov 9', 'quote-1036-v2': 'Wed Oct 28', 'contract-1036': 'Fri Oct 30', 'quote-1032-v1': 'Fri Oct 23', 'contract-1032': 'Mon Oct 26' };
const GC_DOCS = ['Pick list', 'Work order', 'Inspection report', 'Completion certificate', 'Warranty'];
const docAll = DOCS.map((d) => this.kitDocInfo(d.id)).filter((d) => d.stored && (owner || (gc ? GC_DOCS.indexOf(d.kind) >= 0 : !d.owner && ['Invoice', 'Receipt', 'Credit memo'].indexOf(d.kind) < 0))).map((d) => {
const v = /-v(\d+)$/.exec(d.id), fp = fpOf(d.id), rec = gc ? '' : this.kitDocRec(d.id);
return { id: d.id, kind: d.label.replace(/, P-\d+/, '').replace(/ v\d+$/, ''), job: d.job, v: v ? 'v' + v[1] : 'v1', state: d.state + (rec ? ' · ' + rec : ''), fp: fp.slice(0, 4) + '…' + fp.slice(-4), date: DDATE[d.id] || 'Sat Nov 14', href: 'Document.dc.html#doc=' + d.id + '&from=Index.dc.html' };
}).concat(!owner ? [] : [].concat(...ids.map((id) => moneyDocs(id).filter((m) => !m.reg))).map((m) => { const fp = fpOf(m.id), rec = this.kitDocRec(m.id), inst = String(m.inst || '');
// C2: a money document made in the walk (story moneyDoc.<id>) is stored like the registry's: the Owner's list holds it.
return { id: m.id, kind: m.kind === 'Credit memo' ? 'Credit memo, ' + (inst ? inst.toLowerCase() + ' ' : '') + 'invoice' : inst ? inst.charAt(0).toUpperCase() + inst.slice(1) + ' ' + String(m.kind).toLowerCase() : m.kind, job: m.job, v: 'v1', state: 'Stored (Owner only)' + (rec ? ' · ' + rec : ''), fp: fp.slice(0, 4) + '…' + fp.slice(-4), date: m.on || 'Sat Nov 14', href: 'Document.dc.html#doc=' + m.id + '&from=Index.dc.html' }; }));
const docRows = docAll.filter((d) => hit([d.id, d.kind, d.job, d.state, d.fp, d.date, hideCust(d.job) ? '' : jobOf(d.job).customer, jobOf(d.job).addr]));

// Photos tab: 71 on file or on a phone (6.14), grouped by job and stage
const phAll = [];
const tile = (job, subject, stage, phone, i) => phAll.push({ job, subject, stage, phone: phone || '', i });
['P-1039', 'P-1041', 'P-1043', 'P-1036', 'P-1032'].forEach((job) => this.kitPhotoList(job).forEach((p, i) => {
const ph = /phone/.test(p.state) ? p.state.replace(/^On /, '') : '';
if (job === 'P-1036' && i === 12) { tile(job, p.subject.replace('two possible dumpster spots', 'possible dumpster spot, 1 of 2'), p.stage, ph, i); tile(job, 'possible dumpster spot, 2 of 2', p.stage, ph, i); }
else tile(job, p.subject, p.stage, ph, i);
}));
const phSee = phAll.filter((p) => sees(p.job));
const phRows = phSee.filter((p) => (!st.pgPJob || p.job === st.pgPJob) && (!st.pgPStage || p.stage === st.pgPStage) && (!st.pgPState || (st.pgPState === 'phone' ? !!p.phone : !p.phone)) && hit([p.job, p.subject, p.stage, p.phone, hideCust(p.job) ? '' : jobOf(p.job).customer, jobOf(p.job).addr]));
const phGroups = [];
phRows.forEach((p) => { const k = p.job + ' · ' + p.stage; let g = phGroups.find((x) => x.k === k); if (!g) { g = { k, title: p.job + ' · ' + (jobOf(p.job).addr || 'Property without an address') + ' · ' + p.stage, tiles: [] }; phGroups.push(g); }
const word = p.phone ? 'On ' + p.phone + ' · not backed up yet' : 'Uploaded', aria = 'Photo: ' + p.subject + ', ' + p.job + '. ' + word + '. Open the photo';
g.tiles.push(p.job === 'P-1032' ? { subject: p.subject, word, icon: 'kitg-cloud', cls: 'kit-tile is-uploaded', isLink: true, isBtn: false, href: 'Project-Closeout.dc.html#job=P-1032&s=photos', aria: 'Photo: ' + p.subject + ', P-1032. Uploaded. Open the closeout photos' }
: { subject: p.subject, word, icon: p.phone ? 'kitg-phone' : 'kitg-cloud', cls: 'kit-tile ' + (p.phone ? 'is-phone' : 'is-uploaded'), isBtn: true, isLink: false, aria, view: (e) => this.kitOpen('P-32', e, { i: p.i }, { kitPhotoJob: p.job, kitPick: false }) }); });
phGroups.forEach((g) => { g.n = g.tiles.length === 1 ? '1 photo' : g.tiles.length + ' photos'; });
const opt = (list, all) => [{ v: '', label: all }].concat(list.map((x) => (Array.isArray(x) ? { v: x[0], label: x[1] } : { v: x, label: x })));
const uniq = (a) => a.filter((x, i) => a.indexOf(x) === i);

// Warranties tab: the seven closed jobs
const W = ['P-1033', 'P-1035', 'P-1024', 'P-1026', 'P-1027', 'P-1029', 'P-1031'].filter((id) => sees(id) && !deleted(id) && !purged(id));
const cbOf = (id) => { const l = Object.keys(s).filter((k) => /^lead\.P-\d+$/.test(k) && s[k] && s[k].callbackOf === id).map((k) => k.slice(5) + ' · open'); if (id === 'P-1027') l.unshift('P-1037 · closed Oct 8, 2026, no charge'); return l.length ? l.join('; ') : 'None'; };
const wAll = W.map((id) => { const j = JOBS[id]; return { id, addr: j.addr, done: j.completed, reg: 'Not entered', cb: cbOf(id), href: 'Project-Closeout.dc.html#job=' + id + '&s=warranty', callback: (e) => this.kitOpen('P-94', e, {}, { kitFor: id }) }; });
const wRows = wAll.filter((w) => hit([w.id, w.addr, w.done, w.cb, hideCust(w.id) ? '' : JOBS[w.id].customer]));

// Archive tab: retired jobs, 90 days
const aAll = ids.filter((id) => sees(id) && retiredOf(id)).map((id) => { const j = jobOf(id), r = retiredOf(id);
return Object.assign({ id, addr: j.addr || j.where || 'Property without an address', href: hrefOf(id), customer: hideCust(id) ? '' : j.customer, canRestore: owner || (!gc && own(j, who)),
restore: (e) => this.kitRestoreOpen(id, e), del: (e) => this.kitOpen('DEL', e, {}, { kitFor: id }), purge: (e) => this.pgDfOpen(id, e) }, r); });
const aRows = aAll.filter((a) => hit([a.id, a.addr, a.why, a.who, a.on, a.customer]));

// Deleted tab (Owner): soft-deleted records, restorable 90 days
const xIds = owner ? uniq(DELETED.map((d) => d.id).concat(Object.keys(s).filter((k) => /^deleted\.P-\d+$/.test(k) && s[k]).map((k) => k.slice(8)), Object.keys(kDel).filter((k) => kDel[k]))).filter(deleted) : [];
const xAll = xIds.map((id) => { const j = jobOf(id), reg = id === 'P-1040';
return { id, what: reg ? 'Duplicate entry of P-1041 · “entered twice”' : (j.addr || j.where || 'Property without an address') + ' · ' + (j.customer || ''), who: OWNER, on: reg ? 'Wed Nov 4' : 'Sat Nov 14', until: reg ? 'Feb 2, 2027' : plus90(11, 14),
restore: (e) => this.kitRestoreOpen(id, e), purge: (e) => this.pgDfOpen(id, e) }; });
const old = owner && !!st.pgOld, xRows = old ? [] : xAll.filter((x) => hit([x.id, x.what, x.on]));

// Counts per tab and the open tab
const unf = chip === 'unfiled' && tab === 'jobs';
const per = { jobs: [jobRows.length, unf ? leadRows.length : jr.length], customers: [custAll.length, custRows.length], properties: [propAll.length, propRows.length], documents: [docAll.length, docRows.length],
photos: [phSee.length, phRows.length], warranties: [wAll.length, wRows.length], archive: [aAll.length, aRows.length], deleted: [xAll.length, xRows.length] };
const shown = per[tab][1], total = unf ? leadsAll.length : per[tab][0], noun0 = unf ? 'leads not filed yet' : tabRow[2];
const noun = () => (total === 1 ? noun0.replace(/ies\b/, 'y').replace(/(job|customer|document|photo|record|lead)s\b/, '$1') : noun0);
const filtOn = !!(st.pgStep || st.pgSrc || st.pgWho || st.pgYear || chip), pFiltOn = !!(st.pgPJob || st.pgPStage || st.pgPState);
const narrowed = !!ql || (tab === 'jobs' && !!(st.pgStep || st.pgSrc || st.pgWho || st.pgYear || (chip && !unf))) || (tab === 'photos' && pFiltOn);
const pnl = panel(tabRow[1] + ' tab (Index)') || { what: tabRow[2], first: 'Nothing on file yet.' };
const emptyText = tab === 'deleted' && old ? 'No job was deleted more than 90 days ago.' : total === 0 && !narrowed ? (tab === 'archive' ? 'Nothing retired.' : tab === 'deleted' ? 'Nothing deleted.' : 'Nothing on file yet.') : 'Nothing matches. Check the spelling or try the address.';
const sel = (k) => (e) => { const v = e && e.target ? e.target.value : ''; this.setState({ [k]: v }); if (k === 'pgSrc') this.pgHashSet({ pgSrc: v }); };

// Possible duplicates (Owner): P-1046 and P-1029, same phone and name
const notDup = !!s['index.notdup.terry-olsen'];
const dupRec = (id) => { const j = JOBS[id]; return { id, href: hrefOf(id), name: j.customer, where: j.addr || 'Property without an address · pin, 9 miles northwest', phone: j.phone, step: step(j.step).name }; };

// Delete for good (P-125) and Export
const df = st.pgDf || '', dj = df ? jobOf(df) : {}, dn = df.slice(2), dv = (dj.versions || []).find((v) => v.approved || v.accepted);
const dWhy = !df ? '' : dv || s[dn + '.quoteApproved'] ? 'an approved quote' + (dv ? ' (v' + dv.v + (dv.approved ? ', approved ' + dv.approved : ', accepted ' + dv.accepted) + ')' : '')
: dj.agreement || s[dn + '.executed'] ? 'a signed agreement' : (dj.schedule || []).some((x) => x.state === 'settled') || (dj.ledger || []).length ? 'a payment' : '';
const dWhat = df === 'P-1040' ? 'P-1040 is a duplicate entry of P-1041, deleted Wed Nov 4 by Carson.' : df ? df + ' · ' + (dj.addr || dj.where || 'Property without an address') + ' · ' + (dj.customer || '') : '';
const exLines = () => { const t = tabRow[1], L = [unf ? 'Not filed yet: ' + leadRows.length + ' rows' : t + ': ' + shown + (shown === 1 ? ' row' : ' rows')];
L.push(ql || filtOn || pFiltOn ? 'The search and filters on the screen are applied' : 'No search or filter applied');
L.push(tab === 'photos' ? 'Left out: the photo files; Everything on file holds them' : tab === 'documents' ? 'Left out: the document files; Everything on file holds them' : 'Left out: nothing');
return L.map((x) => ({ t: x })); };
const exFile = 'index-' + (unf ? 'not-filed' : tab) + '-2026-11-14.csv';

return {
pgOwner: owner, pgOffline: offline, pgTab: tab, pgTabWord: unf ? 'leads not filed yet' : tabRow[2], pgQ: st.pgQ || '', pgQOn: !!ql, pgNextP: nextP(),
pgQIn: (e) => { const v = e && e.target ? e.target.value : ''; this.setState({ pgQ: v }); this.pgHashSet({ pgQ: v }); },
pgQClear: () => { this.setState({ pgQ: '', pgFocus: 'pg-q' }); this.pgHashSet({ pgQ: '' }); },
pgCount: tab === 'deleted' && old ? '0 deleted more than 90 days ago' : narrowed ? shown + ' of ' + total + ' ' + noun() + (ql ? (shown === 1 ? ' matches “' : ' match “') + String(st.pgQ).trim() + '”' : ' shown') : total + ' ' + noun(),
pgTabs: tabs.map((t) => ({ label: t[1], n: ql ? per[t[0]][1] : per[t[0]][0], cur: t[0] === tab ? 'page' : null, href: '#tab=' + t[0] + (st.pgQ ? '&q=' + encodeURIComponent(st.pgQ) : '') + (st.pgSrc ? '&source=' + encodeURIComponent(st.pgSrc) : '') })),
pgSecTitle: unf ? 'Not filed yet' : tabRow[1], pgIs: { [tab]: true }, pgAny: shown > 0, pgNone: shown === 0, pgNoneText: emptyText, pgNoneAct: narrowed && !(tab === 'deleted' && old), pgOldP: old ? 'true' : 'false', pgOldTog: () => this.setState({ pgOld: !S().pgOld }),
pgClearAll: () => { this.setState(Object.assign(this.pgFilters0(), { pgQ: '', pgFocus: 'pg-q' })); this.pgHashSet({ pgQ: '', pgSrc: '' }); },
pgDateLine: NOW.line + ' · Everything on file', pgAsOfText: NOW.asOf, pgArchiveNote: 'Retired jobs stay here for 90 days. Retention after 90 days: ', pgDeletedNote: 'Deleted jobs stay in this list for 90 days. After that the Owner or an Admin can still restore one under “Deleted more than 90 days ago”. Delete for good asks for its P-number.', pgOldLabel: 'Deleted more than 90 days ago',
pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgAsOf: pn.offline, pgRetry: pn.retry, pgFirstText: pn.first ? pnl.first : '', pgWhat: pnl.what,
pgUnavailText: pnl.what.charAt(0).toUpperCase() + pnl.what.slice(1) + ' cannot be shown right now. That is not the same as none.',
// Jobs
pgJobFilters: !unf, pgStep: st.pgStep || '', pgSrc: st.pgSrc || '', pgWho: st.pgWho || '', pgYear: st.pgYear || '',
pgStepOpts: opt(STEPS.map((x) => [x.id, x.name]).concat([['callback', 'Callback']]), 'All steps'), pgSrcOpts: opt(LEAD_SOURCES.concat(['Callback']), 'All sources'),
pgWhoOpts: opt(['carson', 'allen', 'gabe', 'eli', 'jaran'].map((id) => [id, nm(id)]), 'Everyone'), pgYearOpts: opt(['2026', '2025'], 'All years'),
pgStepIn: sel('pgStep'), pgSrcIn: sel('pgSrc'), pgWhoIn: sel('pgWho'), pgYearIn: sel('pgYear'),
pgChips: [['unfiled', 'Not filed yet · ' + leadsAll.length], ['clock', 'Has a legal clock running'], ['unpaid', 'Complete but unpaid']].map((c) => ({ label: c[1], on: chip === c[0] ? 'true' : 'false', pick: () => this.setState({ pgChip: chip === c[0] ? '' : c[0] }) })),
pgFiltOn: filtOn, pgFiltClear: () => { this.setState(Object.assign(this.pgFilters0(), { pgFocus: 'pg-f-src' })); this.pgHashSet({ pgSrc: '' }); },
pgJobsShow: !unf && jr.length > 0, pgLeadsShow: unf && leadRows.length > 0, pgJCols: cols, pgJRows: jr, pgLRows: leadRows, pgAmtCol: !gc, pgCanFile: !gc,
pgSortCap: so ? ', sorted by ' + cols.find((c, i) => ['id', 'addr', 'customer', 'step', 'who', 'last'][i] === so.k).label + (so.dir > 0 ? ', ascending' : ', descending') : '',
// Customers, properties, documents
pgCRows: custRows, pgPRows: propRows, pgDRows: docRows, pgFpCol: !gc,
// Photos
pgPJob: st.pgPJob || '', pgPStage: st.pgPStage || '', pgPState: st.pgPState || '', pgPJobIn: sel('pgPJob'), pgPStageIn: sel('pgPStage'), pgPStateIn: sel('pgPState'),
pgPJobOpts: opt(uniq(phSee.map((p) => p.job)), 'All jobs'), pgPStageOpts: opt(uniq(phSee.map((p) => p.stage)), 'All stages'), pgPStateOpts: opt([['phone', 'Not backed up yet'], ['uploaded', 'Uploaded']], 'All states'),
pgPFiltOn: pFiltOn, pgPFiltClear: () => this.setState({ pgPJob: '', pgPStage: '', pgPState: '', pgFocus: 'pg-f-pjob' }), pgPhGroups: phGroups,
// Warranties, archive, deleted
pgWRows: wRows, pgARows: aRows, pgArchActs: !gc && aRows.some((a) => a.canRestore || owner), pgXRows: xRows,
// Duplicates rail
pgDup: { open: !merged && !notDup, merged: !!merged, none: !merged && notDup, why: 'Same phone, (605) 555-0129, and the same name', recs: [dupRec('P-1046'), dupRec('P-1029')],
mergedText: 'Kept the record for ' + (merged ? customer(merged).jobs[0] : '') + '. P-1046 and P-1029 now list under one Terry Olsen.' },
pgDupCompare: (e) => this.kitOpen('P-126', e),
pgDupNot: () => { story('index.notdup.terry-olsen', true); this.setState({ shStory: story() }); this.shToast('Marked not a duplicate: P-1046 and P-1029', () => { story('index.notdup.terry-olsen', false); this.setState({ shStory: story() }); }); },
pgDupUndo: () => { const k = merged; story('merged.terry-olsen', false); this.setState({ shStory: story(), pgFocus: 'pg-dup-cmp' }); this.shToast('Merge undone. Two Terry Olsen records again.', () => { story('merged.terry-olsen', k); this.setState({ shStory: story(), pgFocus: 'pg-dup-undo' }); }); },
// Delete for good
pgDf: { id: df, blocked: !!dWhy, free: !dWhy, why: df + ' cannot be deleted for good: it has ' + dWhy + '. A job with an approved quote, a signed agreement or a payment stays on file. It can still be restored.', what: dWhat,
bad: st.pgDfErr ? 'true' : 'false', off: offline || !!st.pgDfBusy, label: st.pgDfBusy ? 'Deleting…' : 'Delete for good' },
pgDfT: st.pgDfT || '', pgDfErr: st.pgDfErr || '',
pgDfIn: (e) => this.setState({ pgDfT: e && e.target ? e.target.value : '', pgDfErr: '', shDirty: true }),
pgDfGo: () => { const c = S(); if (c.pgDfBusy || this.shOffline() || dWhy) return;
if (String(c.pgDfT || '').trim().toUpperCase() !== df) { this.setState({ pgDfErr: 'Type ' + df + ' exactly to delete it for good.', pgFocus: 'pg-df-in' }); return; }
const tr = this._shBack && this._shBack.closest ? this._shBack.closest('tr') : null, nx = tr && tr.nextElementSibling;
this._pgAfterDf = { df: df, id: nx && nx.firstElementChild ? nx.firstElementChild.textContent.trim() : '' };
this.setState({ pgDfBusy: true }); clearTimeout(this._pgT);
this._pgT = setTimeout(() => { story('purged.' + df, true); this.setState({ shStory: story(), pgDfBusy: false, shDirty: false }, () => { this.shClose(true); this.shToast(df + ' deleted for good', null, true); }); }, 400); },
// Export (Owner)
pgExOpen: (e) => this.shOpen('PG-EXP', e.currentTarget, { pgEx: 'csv', pgExOut: null, pgExBusy: false }),
pgEx: { form: !st.pgExOut, done: !!st.pgExOut, lines: st.pgExOut || [], file: exFile, off: offline || !!st.pgExBusy, popup: st.pgEx === 'all' ? 'dialog' : null,
label: st.pgExBusy ? 'Exporting…' : st.pgEx === 'all' ? 'Continue…' : 'Export',
opts: [['csv', 'This list as CSV', (unf ? 'Not filed yet' : tabRow[1]) + ', ' + shown + (shown === 1 ? ' row' : ' rows') + ' as the screen shows them'], ['all', 'Everything on file', 'Records and photos, in parts if large']].map((o) => ({ label: o[1], sub: o[2], pressed: (st.pgEx || 'csv') === o[0] ? 'true' : 'false', pick: () => this.setState({ pgEx: o[0] }) })) },
pgExGo: () => { const c = S(); if (c.pgExBusy || this.shOffline()) return;
if (c.pgEx === 'all') { const back = this._shBack; this.shClose(true); setTimeout(() => this.kitOpen('P-120', back, {}, { kitExp: 'company' }), 0); return; }
this.setState({ pgExBusy: true }); clearTimeout(this._pgT); const lines = exLines();
this._pgT = setTimeout(() => this.setState({ pgExBusy: false, pgExOut: lines, pgFocus: 'pg-ex-out' }), 600); } };
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
