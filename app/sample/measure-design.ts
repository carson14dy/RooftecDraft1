// The sample build's Project measure board (logic rewrite, 2026-12-14). The design's own logic for the pinned Project-Measure.dc.html, relocated here from
// app/ui/legacy/Project-Measure.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no
// legacy file for this board any more). It is hand-owned from here: the live page (app/pages/project/measure/) shares nothing with it and never imported it, and the
// sample frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  story, STORY_TIMES, setting, JOBS, role, own, person, may,
  usd, PHOTOS, panel, NOW, COUNTS, PRICEBOOK, PICKLISTS,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Project-Measure.dc.html', title: 'Project measure', nav: 'pipeline', frame: 'project', tab: 'measure', defaultJob: 'P-1041', area: null };
// PAGE end
export function sampleMeasure(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's and the company's names are the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Project measure and inspect (B10). P-1041 full, P-1043 two sections measured and ready, P-1039 / P-1036 / P-1032 locked snapshots
// (6.3a); every other job gets the frame's first-use panel. Recorded facts are story keys per job: <n>.measure (section events: add,
// struct, edit, correct, retract), <n>.out (left out of scope; P-1041 uses 1041.leftOff per quote version so the Quote tab agrees),
// <n>.inspect (checklist answers and notes, append only), <n>.findings, <n>.edges. Nothing measured is overwritten: a change is a
// correct or retract event, and the old value stays in the row's history.
pageState() { return { pgF: {}, pgE: {}, pgMsg: '', pgFocus: '', pgFacts: {}, pgWarnOpen: true, pgRm: '', pgPh: {} }; }
pgFactsNow() { return Object.assign({}, (this.state || {}).pgFacts || {}, story()); }
// Several facts at once; the state mirror keeps the page right when browser storage is blocked.
pgPut(o) { Object.keys(o).forEach((k) => story(k, o[k])); this.setState({ shStory: story(), pgFacts: Object.assign({}, (this.state || {}).pgFacts, o) }); }
pgArr(v) { return Array.isArray(v) ? v : []; }
pgStamp() { return STORY_TIMES.other; }
// Pitch add-on (PRC-3): Carson's Pricebook figure (custom.PRC-3), else the Settings value (a record or a number), else unknown.
pgAddOn(f) { const p3 = f['setting.PRC-3'], c3 = Number((f['custom.PRC-3'] || {}).value), s3 = Number(p3 && typeof p3 === 'object' ? p3.value : p3); return c3 > 0 ? c3 : s3 > 0 ? s3 : null; }
pgN2(n) { return Number(n).toFixed(2); }
pgPitchT(p) { return !p ? 'unknown' : p.lo === p.hi ? p.lo.toFixed(2) + '/12' : p.lo.toFixed(2) + ' to ' + p.hi.toFixed(2) + '/12'; }
pgCross(p) { return !!p && p.lo < 7 && p.hi >= 7; }
pgRise(v) {
const s = String(v == null ? '' : v).trim();
if (!s) return { blank: true };
if (!/^\d+(\.\d+)?$/.test(s)) return { err: 'Enter the rise as a number, like 6 or 6.5.' };
if ((s.split('.')[1] || '').length > 2) return { err: 'Enter at most two decimals; a pitch is never rounded.' };
const n = Number(s); if (n > 24) return { err: 'Enter a rise of 24 or less.' };
return { n, text: n.toFixed(2) + '/12' };
}
pgNumIn(v) { const s = String(v == null ? '' : v).trim(); return !s ? null : /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; }
pgWhole(v) { const s = String(v == null ? '' : v).trim(); return !s ? null : /^\d+$/.test(s) ? Number(s) : NaN; }
pgRate(id) { return parseFloat(String((setting(id) || {}).value || '').replace(/[^0-9.]/g, '')) || null; }
pgFocusId(id) { setTimeout(() => { try { const el = document.getElementById(id); if (el) { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); } } catch (e) {} }, 40); }
pgLocked(job) { return { 'P-1039': 3, 'P-1036': 2, 'P-1032': 1 }[job] || 0; }
pgEditable(job) { return job === 'P-1041' || job === 'P-1043' || job === 'P-1044'; }
// P-1044 is first use: a job with no sections and nothing recorded yet.
pgJobFirst(job, f) { return job === 'P-1044' && !this.pgArr(f['1044.measure']).length; }
// The registry's sections and checklist for the two jobs measured on this tab (6.3, 6.3a, 6.14 photo indexes).
pgBase(job) {
const sec = (o) => Object.assign({ pitch: null, how: 'Gauge on the roof', area: 'Sloped area on the roof', sqft: null, traced: 'walls', eave: null, stories: null, layers: null, system: '', note: '', sq: null, draft: null, photos: [], foot: null, hist: [] }, o);
if (job === 'P-1041') return {
structs: [{ name: 'House', kind: 'House', draft: 21.90 }, { name: 'Detached garage', kind: 'Detached garage' }],
secs: [sec({ key: 'front', name: 'Front', struct: 'House', pitch: { lo: 7, hi: 7 }, sqft: 1840, sq: 18.40, layers: 1, note: 'Gauge and tape on the roof', on: 'Fri Nov 6', by: 'Gabe', photos: [2, 4], foot: { sqft: 1582, factor: 1.158, sq: 18.32 } }),
sec({ key: 'back', name: 'Back', struct: 'House', pitch: { lo: 6, hi: 6 }, sqft: 410, sq: 4.10, layers: 1, note: 'Gauge on the roof', on: 'Fri Nov 6', by: 'Gabe', photos: [3] }),
sec({ key: 'garage', name: 'Detached garage', struct: 'Detached garage', how: '', draft: 2.50, draftNote: 'draft from the aerial photo', photos: [8] })],
lines: { Layers: ['OK', 'one layer', []], Decking: ['Issue', 'soft near the north chimney, about 2 sheets', [5], JOBS['P-1041'].changedAnswer], Ventilation: ['OK', '', [7]],
Flashing: ['Issue', 'chimney step flashing lifted', [6]], Gutters: ['OK', '', []], Access: ['Not inspected', 'garage not walked', [8]] },
by: 'Mon Nov 9 by Gabe', insp: 'Recorded at the inspection, Mon Nov 9, 10 to 11 am · Gabe',
findings: [{ id: 'f0', kind: 'Pre-existing damage', note: 'Decking soft near the north chimney, about 2 sheets', by: 'Mon Nov 9 by Gabe', photos: [5] }] };
if (job === 'P-1043') return {
structs: [{ name: 'House', kind: 'House', draft: 21.60 }, { name: 'Garage', kind: 'Detached garage', open: 'A separate roof, not measured, neither in nor out of scope yet. Eli’s note: “@Carson the garage is a separate roof”' }],
secs: [sec({ key: 'front', name: 'Front', struct: 'House', pitch: { lo: 5, hi: 5 }, sqft: 1120, sq: 11.20, note: 'Gauge on the roof', on: 'Tue Nov 10', by: 'Eli', photos: [2, 4] }),
sec({ key: 'back', name: 'Back', struct: 'House', pitch: { lo: 5, hi: 5 }, sqft: 1120, sq: 11.20, note: 'Gauge on the roof', on: 'Tue Nov 10', by: 'Eli', photos: [3] })],
lines: { Layers: ['OK', '', []], Decking: ['OK', '', []], Ventilation: ['OK', '', [6]], Flashing: ['OK', '', []], Gutters: ['OK', '', [5]], Access: ['OK', '', [7]] },
by: 'Tue Nov 10 by Eli', insp: 'Recorded at the inspection, Tue Nov 10, 9 to 10 am · Eli', findings: [] };
if (job === 'P-1044') { const ni = ['Not inspected', '', []]; return { structs: [{ name: 'House', kind: 'House' }], secs: [],
lines: { Layers: ni, Decking: ni, Ventilation: ni, Flashing: ni, Gutters: ni, Access: ni }, insp: 'Not inspected yet. Roof inspection Mon Nov 16, 9:00 am, proposed.', findings: [] }; }
return { structs: [], secs: [], lines: {}, findings: [] };
}
// Left out of scope, by section or structure name. P-1041 keeps it per quote version (1041.leftOff, shared with the Quote tab).
pgQv(f) { return 2 + this.pgArr(f['1041.prepared']).length; }
pgOutMap(job, f) { return job === 'P-1041' ? Object.assign({}, ((f['1041.leftOff'] || {})[this.pgQv(f)]) || {}) : Object.assign({}, f[job.slice(2) + '.out'] || {}); }
pgSetOut(job, f, name, why) {
const m = this.pgOutMap(job, f); if (why) m[name] = why; else delete m[name];
if (job === 'P-1041') { const lo = Object.assign({}, f['1041.leftOff'] || {}); lo[this.pgQv(f)] = m; this.pgPut({ '1041.leftOff': lo }); } else this.pgPut({ [job.slice(2) + '.out']: m });
}
pgModel(job, f) {
const b = this.pgBase(job), secs = b.secs.map((s) => Object.assign({}, s, { hist: [] })), structs = b.structs.map((s) => Object.assign({}, s));
this.pgArr(f[job.slice(2) + '.measure']).forEach((e) => {
const s = secs.find((x) => x.key === e.key);
if (e.t === 'add') secs.push(Object.assign({ hist: [] }, e.rec));
else if (e.t === 'struct') structs.push({ name: e.name, kind: e.kind });
else if (s && e.t === 'edit') Object.assign(s, e.set);
else if (s && e.t === 'correct') { s[e.field] = e.val; if (e.field === 'sq') { s.area = 'Sloped area on the roof'; s.sqft = Math.round(e.val * 100); } s.hist = s.hist.concat([e]); }
else if (s && e.t === 'retract') { s[e.field] = null; if (e.field === 'sq') s.sqft = null; s.hist = s.hist.concat([e]); }
});
const out = this.pgOutMap(job, f);
secs.forEach((s) => { s.out = out[s.name] || out[s.struct] || null; });
structs.forEach((s) => { s.out = out[s.name] || null; s.n = secs.filter((x) => x.struct === s.name).length; });
return { secs, structs, out };
}
// What still stands between these sections and a price: one group per kind, in the order the finding line names them.
pgWarns(job, m, f, owner) {
const inS = m.secs.filter((s) => !s.out), add = this.pgAddOn(f);
const g = [
{ kind: 'Area not measured', items: inS.filter((s) => s.sq == null).map((s) => ({ s, text: s.name + ' has no measured area.', block: true })) },
{ kind: 'Pitch unknown', items: inS.filter((s) => s.sq != null && !s.pitch).map((s) => ({ s, text: s.name + ' has no pitch, so it prices as unknown.', block: true })) },
{ kind: 'Crosses the steep threshold', items: inS.filter((s) => this.pgCross(s.pitch)).map((s) => ({ s, text: s.name + ' is a range across 7.00/12: this section prices as unknown.' })) },
{ kind: 'Pitch add-on unknown', items: add ? [] : inS.filter((s) => s.pitch && s.pitch.lo >= 7).map((s) => ({ s, chip: true, text: s.name + ' is at ' + this.pgPitchT(s.pitch) + ': its pitch add-on has no amount.' })) }];
if (owner && !this.kitIsSet(this.kitSetting('PRC7'))) g.push({ kind: 'Margin floor not checked', items: [{ floor: true, text: 'The margin floor is not checked on approval. It does not block.' }] });
return g.filter((x) => x.items.length);
}
pgEdges(job, f) { const l = this.pgArr(f[job.slice(2) + '.edges']); return { now: l[l.length - 1] || null, all: l }; }
pgLines(job, f) {
const b = this.pgBase(job), ev = this.pgArr(f[job.slice(2) + '.inspect']), L = {};
['Layers', 'Decking', 'Ventilation', 'Flashing', 'Gutters', 'Access'].forEach((n) => { const x = b.lines[n] || [null, '', []]; L[n] = { name: n, ans: x[0], note: x[1], photos: x[2], hist: x[3] ? [{ text: x[3] }] : [] }; });
ev.forEach((e) => { const l = L[e.line]; if (!l) return;
if (e.ans) { l.hist = l.hist.concat([{ text: 'Changed by ' + e.by + ', ' + e.at, was: l.ans || 'Not inspected' }]); l.ans = e.ans; }
if (e.note !== undefined) { l.hist = l.hist.concat([{ text: 'Note changed by ' + e.by + ', ' + e.at, was: l.note ? '“' + l.note + '”' : 'no note' }]); l.note = e.note; } });
return ['Layers', 'Decking', 'Ventilation', 'Flashing', 'Gutters', 'Access'].map((n) => L[n]);
}
pgOpenSheet(pop, e, F, extra) {
const t = e && e.currentTarget ? e.currentTarget : (e && e.nodeType ? e : null);
this._pgF0 = Object.assign({}, F);
this.shOpen(pop, t, Object.assign({ pgF: Object.assign({}, F), pgE: {}, pgMsg: '', kitBusy: false, kitStale: false, kitStaleOk: false }, extra || {}));
}
pgBad(errs, msg) {
const keys = Object.keys(errs).filter((k) => errs[k]);
if (!keys.length) return false;
this.setState({ pgE: errs, pgMsg: msg || (keys.length > 1 ? 'Fix the ' + keys.length + ' marked fields. Nothing was saved.' : ''), pgFocus: msg || keys.length > 1 ? 'pg-msg' : 'pg-f-' + keys[0] });
return true;
}
pgSave(fn) { if (this.shOffline()) return; this.kitSave(() => this.kitRun(fn)); }
pgJob() { const st = this.state || {}; return st.kitJob || PAGE.defaultJob; }
pgCanEdit(who, job) { const R = role(who); return this.pgEditable(job) && R !== 'gc' && own(job, who); }
pgSecOpen(e, s, struct) {
const st = this.state || {}, job = this.pgJob();
const pn = this.shPanel(); if (!this.pgCanEdit(st.shWho, job) || pn.loading || pn.unavailable) return;
const p = s && s.pitch, F = s ? { mode: 'edit', key: s.key, name: s.name, struct: s.struct, pmode: p && p.lo !== p.hi ? 'range' : 'one', rise: p ? String(p.lo) : '', rise2: p && p.lo !== p.hi ? String(p.hi) : '',
how: s.how || 'Gauge on the roof', area: s.area || 'Sloped area on the roof', sqft: s.sqft == null ? '' : String(s.sqft), traced: s.traced || 'walls', eave: s.eave == null ? '' : String(s.eave),
stories: s.stories == null ? '' : String(s.stories), layers: s.layers == null ? '' : String(s.layers), system: s.system || '', note: s.note || '', why: '' }
: { mode: 'new', key: '', name: '', struct: struct || 'House', pmode: 'one', rise: '', rise2: '', how: 'Gauge on the roof', area: 'Sloped area on the roof', sqft: '', traced: 'walls', eave: '', stories: '', layers: '', system: '', note: '', why: '' };
this.pgOpenSheet('PG-SEC', e, F);
}
pgOpen(id) {
const st = this.state || {}, job = this.pgJob();
if (id === 'section') this.pgSecOpen({ currentTarget: this.shEl('pg-add-sec') || null });
if (id === 'waste' && role(st.shWho) === 'owner' && this.pgEditable(job)) this.kitOpen('P-72', { currentTarget: this.shEl('pg-waste-b') }, {}, { kitFor: job });
}
pgFrameActs() {
const st = this.state || {}, who = st.shWho, job = this.pgJob(), R = role(who), m = this.kitFrMode(PAGE.file, job), acts = [];
if (R === 'gc') return acts;
const phone = { label: 'Open the phone view', href: 'Field-Sales.dc.html#screen=measure' + (['P-1045', 'P-1043', 'P-1041'].indexOf(job) >= 0 ? '&job=' + job : '') };
const pn = this.shPanel();
if (this.pgCanEdit(who, job) && !pn.loading && !pn.unavailable) acts.push({ label: 'Add section', popup: 'dialog', go: (e) => this.pgSecOpen(e) });
if (m === 'std-empty' || this.pgEditable(job)) acts.push(phone);
return acts;
}
pgPhotoTaken(job, rec) { const k = this._pgCam; if (!k) return; const ph = Object.assign({}, (this.state || {}).pgPh); ph[k] = (ph[k] || 0) + 1; this.setState({ pgPh: ph }); }
pgCam(e, job, key, shot, section, stage) { this._pgCam = job + ':' + key; this.kitOpen('P-98', e, {}, { kitCam: { job, stage: stage || 'Inspection', section: section || 'Whole roof', shot } }); }
pgUpdate(p) {
const st = this.state || {};
if (st.pgFocus && st.pgFocus !== p.pgFocus) { setTimeout(() => { const el = this.shEl((this.state || {}).pgFocus); if (el) el.focus(); this.setState({ pgFocus: '' }); }, 0); }
}
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, R = role(who), owner = R === 'owner', gc = R === 'gc', sales = !owner && !gc, me = person(who);
const job = this.pgJob(), J = JOBS[job] || {}, f = this.pgFactsNow(), pn = this.shPanel(), offline = this.shOffline(), F = st.pgF || {}, E = st.pgE || {}, busy = !!st.kitBusy;
const lockV = this.pgLocked(job), live = this.pgEditable(job), edit = this.pgCanEdit(who, job), mine = own(job, who), amt = may(who, 'amounts'), money = owner || (amt === 'own' ? mine : amt !== 'none'), cost = may(who, 'cost') !== 'none';
const usd2 = (n) => (n == null ? 'unknown' : usd(n)), n2 = (n) => this.pgN2(n), photosT = (n) => (n === 1 ? '1 photo' : n + ' photos');
const set = (o) => this.setState({ pgF: Object.assign({}, S().pgF, o), pgE: {}, pgMsg: '', shDirty: true });
const inF = (k) => (e) => { const v = e && e.target ? e.target.value : e; this.setState({ pgF: Object.assign({}, S().pgF, { [k]: v }), pgE: Object.assign({}, S().pgE, { [k]: '' }), pgMsg: '', shDirty: true }); };
const opts = (key, list) => list.map((v) => ({ label: v[1] || v[0], pressed: F[key] === v[0] ? 'true' : 'false', pick: () => { if ((S().pgF || {})[key] !== v[0]) set({ [key]: v[0] }); } }));
const out = { pgGridCls: 'pg-grid' + (gc ? ' is-one' : ''), pgRows: [], pgCk: [], pgFinds: [], pgWarns: [], pgTk: [], pgEdgeCards: [], pgLockRows: [], pgLock: !!lockV, pgLiveCards: live, pgEditOn: edit, pgOwner: owner, pgNotGc: !gc, pgGc: gc, pgOffline: offline, pgOnline: !offline, pgP: job };

// ---- Locked snapshot: the measured sections behind the accepted version (6.3a). Edit controls give way to a change order.
if (lockV) {
const rate = J.rate || this.pgRate('PRC-1');
out.pgLockFind = 'Measurements are frozen in accepted Quote v' + lockV + '. A change makes a change order.';
out.pgLockLine = 'Measured values behind version ' + lockV + ' are locked. A change goes through a change order.';
out.pgLockRows = (J.sections || []).map((s) => ({ name: s.name, pitch: s.pitch, sq: n2(s.sq), how: 'on the roof', price: usd(Math.round(s.sq * rate * 100) / 100) }));
out.pgLockTotal = n2((J.sections || []).reduce((a, s) => a + s.sq, 0)) + ' billable squares';
out.pgLockPrice = usd(Math.round((J.sections || []).reduce((a, s) => a + s.sq, 0) * rate * 100) / 100) + ' at ' + usd(rate) + ' per square' + (job === 'P-1036' ? ' (roof only; extras are on the Quote tab)' : '');
out.pgLockMoney = money; out.pgLockCo = !gc; out.pgLockCoHref = 'Project-Production.dc.html#job=' + job + '&s=changes'; out.pgLockQHref = 'Survey2-Quote.dc.html#job=' + job;
out.pgLockQT = 'Open Quote v' + lockV;
// Photos and hidden conditions: the crew's record (story <n>.hiddenCondition, as the crew phone and Production read it). Jaran adds on his assigned jobs only.
const hc = f[job.slice(2) + '.hiddenCondition'], hcOn = !!hc && typeof hc === 'object', nPh = ((PHOTOS[job] || {}).n || 0) + ((st.pgPh || {})[job + ':lock'] || 0);
Object.assign(out, { pgHcOn: hcOn, pgHcNone: !hcOn, pgHcWhat: hcOn ? hc.what : '', pgHcText: hcOn ? (hc.n === 1 ? '1 sheet' : hc.n + ' sheets') + ', ' + hc.where : '',
pgHcBy: hcOn ? 'Recorded by ' + hc.by + ' · ' + photosT(Number(hc.photos) || 0) + ' · Carson decides what happens next.' : '', pgHcCan: gc && mine, pgLockPhT: nPh ? photosT(nPh) : 'No photos yet', pgLockPhOn: nPh > 0,
pgLockPhotos: (e) => this.kitOpen('P-33', e, {}, { kitPhotoJob: job, kitPick: false, kitFor: job }), pgLockCam: (e) => this.pgCam(e, job, 'lock', '', 'Whole roof', 'Decking and repairs'),
pgHcGo: (e) => { if (!(gc && own(job, who))) return; this.pgOpenSheet('PG-HC', e, { what: '', other: '', n: '', where: ((J.sections || [])[0] || {}).name || 'Whole roof', photos: 0 }); } });
}
out.pgEmptyNote = this.kitFrMode(PAGE.file, job) === 'std-empty' && J.inspection ? J.inspection.split(';')[0] + '.' : '';
out.pgEmptyOn = !!out.pgEmptyNote && job !== 'P-1044';
if (job === 'P-1044') Object.assign(out, { kitFrEmpty: false, kitFrFull: true });
if (!live) return Object.assign(out, this.pgSheetVals(job, null, f, F, E, busy, offline, set, inF, opts));

// ---- Sections (P-1041, P-1043)
const jf = this.pgJobFirst(job, f), fu = pn.first || (pn.ready && jf);
const c1 = Number((f['custom.PRC-1'] || {}).value), m = this.pgModel(job, f), warns = jf ? [] : this.pgWarns(job, m, f, owner), rate = c1 > 0 ? c1 : this.pgRate('PRC-1'), add = this.pgAddOn(f); // Carson's Pricebook cash price first (the Quote tab rule)
const inS = m.secs.filter((s) => !s.out), blocks = warns.filter((g) => g.items.some((i) => i.block)), first = blocks.length ? blocks[0].items[0] : null;
const ready = !first && inS.length > 0;
const priceOf = (s) => {
if (s.out) return { t: 'not in this scope', known: false, base: null };
if (s.sq == null) return { t: 'unknown · not measured', known: false, base: null };
const base = Math.round(s.sq * rate * 100) / 100;
if (!s.pitch) return { t: usd(base) + ' base · pitch unknown', known: false, base };
if (this.pgCross(s.pitch)) return { t: usd(base) + ' base · range across 7.00/12, prices as unknown', known: false, base };
if (s.pitch.lo >= 7) return add ? { t: usd(Math.round((base + s.sq * add) * 100) / 100), known: true, base: Math.round((base + s.sq * add) * 100) / 100 } : { t: usd(base) + ' base +', chip: true, known: false, base };
return { t: usd(base), known: true, base };
};
const cols = 7 + (owner || gc ? 1 : 0) + (money ? 1 : 0) + (edit ? 1 : 0);
const rows = [];
m.structs.forEach((st0) => {
const secs = m.secs.filter((s) => s.struct === st0.name), sIn = secs.filter((s) => !s.out), sMeas = sIn.length && sIn.every((s) => s.sq != null) ? sIn.reduce((a, s) => a + s.sq, 0) : null;
const dRow = st0.draft != null && !st0.out && secs.length > 0;
rows.push({ isStruct: !dRow, isStructD: dRow, isSec: false, isHist: false, name: st0.name, draftT: dRow ? n2(st0.draft) : '', sqT: dRow ? (sMeas == null ? 'unknown' : n2(sMeas)) : '',
diff: !dRow ? '' : sMeas == null ? 'unknown' : (sMeas - st0.draft >= 0 ? '+' : '−') + n2(Math.abs(sMeas - st0.draft)) + ' sq', kind: st0.kind === st0.name ? '' : st0.kind, cols, open: st0.open && !st0.out && !secs.length ? st0.open : '', openOn: !!(st0.open && !st0.out && !secs.length),
outT: st0.out ? 'Left out of scope: ' + st0.out : '', outOn: !!st0.out, none: !secs.length && !st0.open && !st0.out, canAdd: edit && !st0.out && !secs.length, canOut: edit && !st0.out && !secs.length, canBack: edit && !!st0.out && !secs.length,
add: (e) => this.pgSecOpen(e, null, st0.name), offOut: (e) => this.pgOutOpen(e, st0.name), back: (e) => this.pgBack(e, st0.name), offOff: offline });
secs.forEach((s) => {
const p = priceOf(s), gauge = s.how === 'Gauge on the roof', meas = s.sq != null || !!s.pitch, key = s.key, inSt = s.draft == null && st0.draft != null;
const ph = s.photos.length + ((st.pgPh || {})[job + ':s.' + key] || 0);
rows.push({ isStruct: false, isSec: true, isHist: false, key, name: s.name, struct: s.struct, ds: key === 'garage' ? 'garage' : null, cols,
pitch: s.pitch ? this.pgPitchT(s.pitch) : 'unknown', pitchSub: s.pitch ? (this.pgCross(s.pitch) ? 'crosses the steep threshold' : s.pitch.lo >= 7 ? 'steep' : 'not steep') : s.sq == null ? 'not measured' : 'not entered',
sls: (s.stories == null ? 'stories unknown' : s.stories + (s.stories === 1 ? ' story' : ' stories')) + ' · ' + (s.layers == null ? 'layers unknown' : s.layers + (s.layers === 1 ? ' layer' : ' layers')) + ' · ' + (s.system || 'system not chosen'),
labCls: !meas ? 'kit-lab' : gauge ? 'kit-lab is-measured' : 'kit-lab is-entered', lab: !meas ? 'not measured' : gauge ? 'measured' : 'entered',
how: !meas ? (s.draftNote ? 'Not walked yet' : 'Nothing entered yet') : (s.note || s.how) + (s.on ? ', ' + s.on : '') + (s.by ? ' · ' + s.by : ''),
phBtn: ph > 0 && s.photos.length > 0, phT: photosT(ph), noEdit: !edit, ph: (e) => this.kitOpen('P-32', e, { i: s.photos[0] || 0 }, { kitPhotoJob: job, kitPick: false }), phIdx: s.photos.length > 0,
draftOn: s.draft != null, draftT: s.draft != null ? n2(s.draft) : '', draftNone: s.draft == null, draftNoneT: inSt ? 'in the ' + s.struct.toLowerCase() + ' draft' : 'no draft',
sqOn: s.sq != null, sqT: s.sq != null ? n2(s.sq) : '', sqNone: s.sq == null,
diff: s.draft == null ? (inSt ? 'on the ' + s.struct.toLowerCase() + ' row' : 'no draft to compare') : s.sq == null ? 'unknown' : (s.sq - s.draft >= 0 ? '+' : '−') + n2(Math.abs(s.sq - s.draft)) + ' sq',
priceT: p.t, chip: !!p.chip, chipId: 'pg-chip-' + key, chipGo: (e) => this.kitSetOpen('PRC3', e, 'The ' + s.name.toLowerCase() + ' section is at ' + this.pgPitchT(s.pitch) + ' and has no pitch add-on, so its price is unknown.'),
outOn: !!s.out, outT: s.out ? 'Left out of scope: ' + s.out : '',
editId: 'pg-sec-' + key, menuId: 'pg-rm-' + key, menuX: st.shPop === 'PG-RM' && st.pgRm === key ? 'true' : 'false', canEdit: edit,
edit: (e) => this.pgSecOpen(e, s), menu: (e) => this.shOpen('PG-RM', e.currentTarget, { pgRm: key }) });
if (s.hist.length) rows.push({ isStruct: false, isSec: false, isHist: true, cols, hist: s.hist.map((h) => ({ old: h.field === 'sq' ? n2(h.old) + ' sq' : this.pgPitchT(h.old),
text: h.t === 'correct' ? (h.field === 'sq' ? n2(h.val) + ' sq' : this.pgPitchT(h.val)) + ' replaces it, why: ' + h.why + ' · ' + h.by + ', ' + h.at : 'retracted, why: ' + h.why + ' · ' + h.by + ', ' + h.at })) });
});
});
const sqIn = inS.filter((s) => s.sq != null).reduce((a, s) => a + s.sq, 0), draftIn = inS.filter((s) => s.draft != null).reduce((a, s) => a + s.draft, 0) + m.structs.filter((x) => x.draft != null && !x.out).reduce((a, x) => a + x.draft, 0);
const known = inS.reduce((a, s) => a + (priceOf(s).base || 0), 0), allKnown = inS.length > 0 && inS.every((s) => priceOf(s).known);
Object.assign(out, { pgRows: rows, pgCols: cols, pgColDraft: true, pgColDiff: owner || gc, pgColPrice: money, pgColAct: edit,
pgTotSq: n2(sqIn), pgTotSub: inS.some((s) => s.sq == null) ? inS.filter((s) => s.sq == null).map((s) => s.name).join(', ') + ' not measured' : 'every section measured',
pgTotDraft: draftIn ? n2(draftIn) : 'none', pgTotPrice: allKnown ? usd(known) : 'unknown', pgTotKnown: !allKnown && known > 0, pgTotKnownT: 'Known so far, not a price: ' + usd(known),
pgOutN: m.secs.filter((s) => s.out).length + m.structs.filter((s) => s.out && !s.n).length });

// ---- Finding line, warnings, ready-for-quote bar
const loadingWord = pn.loading ? 'Sections are loading.' : pn.unavailable ? 'Sections cannot be shown right now.' : fu ? 'No sections yet.' : '';
out.pgFind = loadingWord || (ready ? 'Ready: every section is measured.' : !inS.length ? 'The draft quote is incomplete. First cause: no section is in scope.' : 'The draft quote is incomplete. First cause: ' + (first.s.name === 'Detached garage' ? 'the detached garage' : 'the ' + first.s.name.toLowerCase() + ' section') + (blocks[0].kind === 'Area not measured' ? ' is not measured.' : ' has no pitch.'));
out.pgFindCls = 'pg-find' + (loadingWord ? '' : ready ? ' is-ok' : ' is-warn');
const wn = warns.reduce((a, g) => a + g.items.length, 0);
out.pgWarnN = wn ? wn + ' open' : 'none open';
out.pgWarnOpen = st.pgWarnOpen !== false; out.pgWarnX = out.pgWarnOpen ? 'true' : 'false'; out.pgWarnTog = () => this.setState({ pgWarnOpen: !((this.state || {}).pgWarnOpen !== false) });
out.pgWarnTogT = out.pgWarnOpen ? 'Hide the list' : 'Show the list';
out.pgWarnNone = !wn; out.pgWarnList = !!wn && out.pgWarnOpen; out.pgWarnHas = !!wn; out.pgWarns = warns.map((g) => ({ kind: g.kind, n: g.items.length, items: g.items.map((i) => ({ text: i.text,
fix: (e) => { if (i.floor) { this.kitSetOpen('PRC7', e, 'The margin floor is not checked when Carson approves this job’s quote. It does not block.'); return; }
const k = i.s.key, chipOk = i.chip && money; this.setState({ pgWarnOpen: true }); this.pgFocusId(chipOk ? 'pg-chip-' + k : edit ? 'pg-sec-' + k : 'pg-row-' + k); },
pop: i.floor ? 'dialog' : 'false', aria: 'Fix: ' + i.text })) }));
out.pgReadyOn = !gc; out.pgReadyCls = 'pg-rt' + (ready && pn.ready ? ' is-ok' : ''); out.pgReady = ready && pn.ready; out.pgNotReady = !(ready && pn.ready);
out.pgReadyT = pn.ready && !jf ? (ready ? 'Ready: every total that can be known is known' : 'Not ready: ' + (first ? (first.s.name === 'Detached garage' ? 'the detached garage' : 'the ' + first.s.name.toLowerCase() + ' section') + (blocks[0].kind === 'Area not measured' ? ' is not measured' : ' has no pitch') : 'no section is in scope')) : fu ? 'Not ready: no sections yet' : 'Not ready: the sections are not shown right now';
out.pgQuoteHref = 'Survey2-Quote.dc.html#job=' + job;

// ---- Panel states for the Sections table (K2)
const pl = panel('Sections table (Measure)') || { first: 'No sections yet. Add the first one from the roof.' };
Object.assign(out, { pgSecBtns: edit && (pn.ready || pn.first), pgSecAddOn: edit && pn.ready && !fu, pgPnFirstAdd: edit, pgPnReady: pn.ready && !fu, pgPnFirst: fu, pgPnLoad: pn.loading, pgPnUnav: pn.unavailable, pgPnRetry: pn.retry, pgAsOf: pn.offline, pgAsOfText: NOW.asOf, pgStaleText: 'This changed since you opened it. ' + OWNER + ' edited it at 10:09 am.',
pgPnFirstT: pl.first.split('. ')[0] + '.', pgPnFirstS: edit ? pl.first.split('. ').slice(1).join('. ') : 'They show here once the person measuring this roof adds them.', pgAddSec: (e) => this.pgSecOpen(e), pgAddStr: (e) => this.pgOpenSheet('PG-STR', e, { name: '', kind: '' }) });

// ---- Two-way check: sloped area against footprint x slope factor, where a section was measured both ways
const tw = m.secs.find((s) => s.foot && s.sq != null && !s.out), tol = Number(f['setting.QTY-6']) > 0 ? Number(f['setting.QTY-6']) : null;
if (tw) {
const d = tw.sq - tw.foot.sq, pc = Math.abs(d) / tw.foot.sq * 100, max = Math.max(tw.sq, tw.foot.sq);
Object.assign(out, { pgTwOn: true, pgTwJ: !!tol, pgTwSec: tw.name + ' · ' + this.pgPitchT(tw.pitch), pgTwA: n2(tw.sq) + ' sq', pgTwB: n2(tw.foot.sq) + ' sq', pgTwBsub: tw.foot.sqft.toLocaleString('en-US') + ' sq ft x ' + tw.foot.factor.toFixed(3) + ' at ' + this.pgPitchT(tw.pitch),
pgTwAw: 'width:' + Math.round(tw.sq / max * 100) + '%', pgTwBw: 'width:' + Math.round(tw.foot.sq / max * 100) + '%',
pgTwD: (d >= 0 ? '+' : '−') + n2(Math.abs(d)) + ' sq (' + pc.toFixed(1) + '%)', pgTwTol: !tol, pgTwJudge: tol ? 'Agreement: ' + (pc <= tol ? 'within' : 'outside') + ' the two-way tolerance of ' + tol + '%' : '' });
} else out.pgTwOn = false;
out.pgTwNone = !tw;

// ---- Edges and counts
const ed = this.pgEdges(job, f), en = ed.now, ft = (v) => (v == null ? null : v.ft + ' ft' + (v.inch ? ' ' + v.inch + ' in' : '')), lab = en ? (en.how === 'Taped and counted on the roof' ? ['kit-lab is-measured', 'measured'] : ['kit-lab is-entered', 'entered']) : null;
const EDGES = [['eaves', 'Eaves'], ['rakes', 'Rakes'], ['ridge', 'Ridge and hip'], ['valleys', 'Valleys']], COUNTS = [['vents', 'Vents'], ['boots', 'Pipe boots']];
const eVal = (k) => (en && en.v[k] != null ? en.v[k] : null), feet = (k) => { const v = eVal(k); return v == null ? null : v.ft + (v.inch || 0) / 12; };
out.pgEdgeCards = EDGES.map((x) => ({ name: x[1], v: ft(eVal(x[0])) || 'unknown', has: eVal(x[0]) != null, cls: eVal(x[0]) != null ? lab[0] : 'kit-lab', lab: eVal(x[0]) != null ? lab[1] : 'not entered' }))
.concat(COUNTS.map((x) => ({ name: x[1], v: eVal(x[0]) == null ? 'unknown' : String(eVal(x[0])), has: eVal(x[0]) != null, cls: eVal(x[0]) != null ? lab[0] : 'kit-lab', lab: eVal(x[0]) != null ? lab[1] : 'not entered' })));
out.pgEdgeMeta = en ? (en.how === 'Taped and counted on the roof' ? 'Taped and counted on the roof' : 'Typed from a report') + ' · ' + en.by + ', ' + en.at + (ed.all.length > 1 ? ' · replaces the entry of ' + ed.all[ed.all.length - 2].at : '') : 'No edges or counts entered yet. A blank stays unknown.';
out.pgEdgeGo = (e) => { const v = (k) => (en && en.v[k] != null ? en.v[k] : null), o = { how: en ? en.how : 'Taped and counted on the roof' };
EDGES.forEach((x) => { const q = v(x[0]); o[x[0] + 'Ft'] = q ? String(q.ft) : ''; o[x[0] + 'In'] = q && q.inch ? String(q.inch) : ''; }); COUNTS.forEach((x) => { o[x[0]] = v(x[0]) == null ? '' : String(v(x[0])); });
this.pgOpenSheet('PG-EDGE', e, o); };

// ---- Takeoff: the shingle recipe (6.8) on the measured squares. Waste is entered for this job through P-72.
const w = this.kitWasteOf(job), wp = w ? Number(w.pct) : null, sqKnown = inS.length && inS.every((s) => s.sq != null) ? sqIn : null;
const nmL = inS.filter((s) => s.sq == null).map((s) => s.name === 'Detached garage' ? 'the detached garage' : s.name.toLowerCase()), sqWhy = nmL.length ? 'unknown: ' + nmL.join(', ') + (nmL.length > 1 ? ' are' : ' is') + ' not measured' : jf ? 'unknown: no sections yet' : 'unknown: no section in scope';
const mat7 = Number(f['setting.MAT-7']) > 0 ? Number(f['setting.MAT-7']) : null, priceAge = 0; // a sample price (sample-figures.json); a listed row shows no age (D27)
const pb = {}; PRICEBOOK.products.filter((p) => p[2] === PRICEBOOK.suppliers[0].name).forEach((p) => { pb[p[0]] = { unit: p[4], price: p[6] }; });
const noPrice = (PICKLISTS['P-1036'] || {}).note || 'unknown: price not entered';
const sum = (ks) => (ks.every((k) => feet(k) != null) ? ks.reduce((a, k) => a + feet(k), 0) : null);
const R0 = [
{ line: 'Architectural shingle', pb: 'shingle', drv: 'squares', net: sqKnown, netT: sqKnown != null ? n2(sqKnown) + ' sq' : sqWhy, waste: true, per: (q) => Math.ceil(Math.round(q * 1e6) / 1e6 * 100 / 32.8), qu: 'bundles' },
{ line: 'Starter strip', pb: 'starter', drv: 'eaves and rakes', net: sum(['eaves', 'rakes']), waste: true, per: null },
{ line: 'Hip and ridge cap', pb: 'ridge', drv: 'ridge and hip', net: sum(['ridge']), waste: true, per: null },
{ line: 'Synthetic underlayment', pb: 'underlayment', drv: 'squares', net: sqKnown, netT: sqKnown != null ? n2(sqKnown) + ' sq' : sqWhy, waste: true, per: null },
{ line: 'Ice and water barrier', pb: 'icewater', drv: 'eaves and valleys', net: sum(['eaves', 'valleys']), waste: true, per: null },
{ line: 'Drip edge', pb: 'dripedge', drv: 'eaves and rakes', net: sum(['eaves', 'rakes']), waste: true, per: (q) => Math.ceil(Math.round(q * 1e6) / 1e6 / 10), qu: 'pieces' },
{ line: 'Roof vent (box)', pb: 'vent', drv: 'vents', net: eVal('vents'), count: true, per: (q) => q, qu: 'each' },
{ line: 'Coil nails', pb: 'nails', drv: 'squares', net: sqKnown, netT: sqKnown != null ? n2(sqKnown) + ' sq' : sqWhy, waste: true, per: null },
{ line: 'Pipe boot', pb: 'pipeboot', drv: 'pipe boots', net: eVal('boots'), count: true, per: (q) => q, qu: 'each' }];
let tKnown = 0, tAll = true;
out.pgTk = R0.map((r) => {
const netT = r.netT || (r.net == null ? 'unknown: ' + r.drv + ' not entered' : r.count ? String(r.net) : (Math.round(r.net * 100) / 100).toLocaleString('en-US') + ' ft');
const wq = r.count ? r.net : r.net != null && wp != null ? r.net * (1 + wp / 100) : null;
const wT = r.count ? 'no waste on counts' : r.net == null ? 'unknown' : wp == null ? 'unknown: waste not entered' : (r.drv === 'squares' ? n2(wq) + ' sq' : (Math.round(wq * 100) / 100).toLocaleString('en-US') + ' ft');
const q = wq != null && r.per ? r.per(wq) : null, qT = q != null ? (r.count ? String(q) : q + ' ' + r.qu) : wq != null && !r.per ? 'unknown: coverage not entered' : 'unknown';
const pr = (pb[r.pb] || {}).price == null ? null : pb[r.pb].price, st0 = pr == null ? ['No price: unknown', 'kit-pill is-failed'] : mat7 ? (priceAge > mat7 ? ['Stale', 'kit-pill is-failed'] : ['Current', 'kit-pill is-sent']) : ['Freshness unknown (MAT-7)', 'kit-pill is-draft'];
const ext = q != null && pr != null ? Math.round(q * pr * 100) / 100 : null; if (ext != null) tKnown += ext; else tAll = false;
return { line: r.line, drv: r.drv, netT, wT, qT, unit: (pb[r.pb] || {}).unit || 'unit not entered', ps: st0[0], pc: st0[1], up: pr == null ? noPrice : usd(pr), ext: usd2(ext) };
});
Object.assign(out, { pgTkCost: cost, pgTkState: true, pgTkTotal: tAll ? usd(tKnown) : 'unknown', pgTkKnown: !tAll && tKnown > 0, pgTkKnownT: 'Known so far, not a price: ' + usd(tKnown),
pgWasteOn: wp != null, pgWasteT: wp != null ? wp + '% entered for this job · ' + (w.why || 'no reason on file') : '', pgWasteNone: wp == null,
pgWasteChip: { cls: (out.kitChips || {}).cls || 'kit-chip sv-f', label: 'unknown · Waste for this job · QTY-3 · Carson', aria: 'Waste for this job, QTY-3, unknown. Carson enters it. Open the setting',
go: (e) => this.kitSetOpen('QTY3', e, wp != null ? 'The company default stays unset. ' + job + ' uses the ' + wp + '% entered for this job.' : 'Order quantities for ' + job + ' are unknown until waste is entered for this job.') },
pgWasteBtn: owner, pgWasteGo: (e) => this.kitOpen('P-72', e, {}, { kitFor: job }), pgWasteBtnT: wp != null ? 'Change waste for this job…' : 'Enter waste for this job…' });

// ---- Inspection checklist and findings
const b = this.pgBase(job), lines = this.pgLines(job, f), ph = st.pgPh || {};
const ANS = ['OK', 'Issue', 'Not inspected'];
out.pgCk = lines.map((l) => { const n = l.photos.length + (ph[job + ':l.' + l.name] || 0), cur = l.ans || 'Not inspected';
return { name: l.name, ans: l.ans ? l.ans : 'not inspected', ansCls: l.ans === 'OK' ? 'kit-pill is-sent' : l.ans === 'Issue' ? 'kit-pill is-failed' : 'kit-pill is-draft', note: l.note || 'No note', noteCls: l.note ? 'kit-p' : 'kit-p kit-muted',
segs: ANS.map((a) => ({ label: a, pressed: cur === a ? 'true' : 'false', off: offline, pick: () => { if (cur === a || this.shOffline()) return; this.pgAnswer(job, l.name, a); } })),
hist: l.hist, histOn: l.hist.length > 0, phT: n ? photosT(n) : 'No photos', phOn: l.photos.length > 0,
ph: (e) => this.kitOpen('P-32', e, { i: l.photos[0] || 0 }, { kitPhotoJob: job, kitPick: false }), cam: (e) => this.pgCam(e, job, 'l.' + l.name, l.name, 'Whole roof'),
noteGo: (e) => this.pgOpenSheet('PG-NOTE', e, { line: l.name, note: l.note || '', was: l.note || '' }), aria: l.name + ' answer' }; });
out.pgCkDone = lines.filter((l) => l.ans === 'OK' || l.ans === 'Issue').length + ' of 6 inspected';
out.pgCkBy = b.insp; out.pgCkPhotos = 'All ' + ((PHOTOS[job] || {}).n || 0) + ' photos'; out.pgCkPhOn = ((PHOTOS[job] || {}).n || 0) > 0; out.pgCkPhNone = !out.pgCkPhOn;
out.pgAllPhotos = (e) => this.kitOpen('P-33', e, {}, { kitPhotoJob: job, kitPick: false, kitFor: job });
out.pgCanAnswer = edit; out.pgCkOff = edit && offline; out.pgEdgesOn = true; out.pgTkMeta = cost ? 'Unit prices come from the stores’ online listings, captured Nov 15, before mail-in rebates and tax. Coverage for the lines other than shingle and drip edge is not entered, so their order quantity is unknown.' : sales ? 'Prices are internal costs: you see each line’s state, not its price. Coverage for the lines other than shingle and drip edge is not entered, so their order quantity is unknown.' : 'Coverage for the lines other than shingle and drip edge is not entered, so their order quantity is unknown.'; out.pgReadAnswer = !edit; out.pgCanCam = edit || (gc && mine);
const fds = b.findings.concat(this.pgArr(f[job.slice(2) + '.findings']));
out.pgFinds = fds.map((x) => { const n = (x.photos || []).length + (ph[job + ':f.' + x.id] || 0);
return { kind: x.kind, note: x.note, by: 'Recorded ' + x.by, phT: n ? photosT(n) : 'No photos', phOn: (x.photos || []).length > 0, phNone: !(x.photos || []).length,
ph: (e) => this.kitOpen('P-32', e, { i: (x.photos || [0])[0] }, { kitPhotoJob: job, kitPick: false }), cam: (e) => this.pgCam(e, job, 'f.' + x.id, x.kind, 'Whole roof') }; });
out.pgFindNone = !fds.length;
out.pgFindGo = (e) => this.pgOpenSheet('PG-FIND', e, { kind: '', note: '' });
out.pgExportOn = job === 'P-1041' && !gc; out.pgExportHref = 'Document.dc.html#doc=inspection-1041&from=Project-Measure.dc.html';
return Object.assign(out, this.pgSheetVals(job, m, f, F, E, busy, offline, set, inF, opts));
}
pgAnswer(job, line, ans) {
const st = this.state || {}, f = this.pgFactsNow(), k = job.slice(2) + '.inspect', was = (this.pgLines(job, f).find((l) => l.name === line) || {}).ans || 'Not inspected';
this.pgPut({ [k]: this.pgArr(f[k]).concat([{ line, ans, by: person(st.shWho).name, at: this.pgStamp() }]) });
this.shToast(line + ': ' + ans + ' recorded. The earlier answer (' + was + ') stays in the history.', null, true);
}
pgOutOpen(e, name) {
const t = e && e.currentTarget ? e.currentTarget : e, job = this.pgJob(), nm = name === 'Detached garage' ? 'the detached garage' : name;
this.kitReasonOpen({ title: 'Leave ' + nm + ' out of scope', label: 'Why it is not in this scope', confirm: 'Leave out', offAct: 'Leaving it out', hint: 'This prints under Work not included on the quote.' }, t,
(r, txt) => { const why = String(txt || r || '').trim(), f = this.pgFactsNow(); this.pgSetOut(job, f, name, why);
this.shToast(name + ' is left out of scope. It prints under Work not included.', () => this.pgSetOut(job, this.pgFactsNow(), name, null)); });
}
pgBack(e, name) {
if (this.shOffline()) return;
const job = this.pgJob(), f = this.pgFactsNow(), why = this.pgOutMap(job, f)[name];
this.shClose(true); this.pgSetOut(job, f, name, null);
this.shToast(name + ' is back in scope.', () => this.pgSetOut(job, this.pgFactsNow(), name, why));
}
pgEv(job, ev) { const f = this.pgFactsNow(), k = job.slice(2) + '.measure'; this.pgPut({ [k]: this.pgArr(f[k]).concat(ev) }); }
// Values for every page popup: Section, Correct, Retract, Add structure, Edges and counts, Add a finding, Note, the row menu.
pgSheetVals(job, m, f, F, E, busy, offline, set, inF, opts) {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, meName = person(who).name, pop = st.shPop || '';
const FIELDS = ['name', 'rise', 'rise2', 'sqft', 'eave', 'stories', 'layers', 'system', 'note', 'why', 'val', 'kind', 'field', 'struct',
'eavesFt', 'eavesIn', 'rakesFt', 'rakesIn', 'ridgeFt', 'ridgeIn', 'valleysFt', 'valleysIn', 'vents', 'boots', 'what', 'other', 'n', 'where'];
const out = { pgF: Object.assign(FIELDS.reduce((a, k) => Object.assign(a, { [k]: '' }), {}), F), pgErr: E, pgMsg: st.pgMsg || '', pgMsgOn: !!st.pgMsg,
pgBadA: FIELDS.reduce((a, k) => Object.assign(a, { [k]: E[k] ? 'true' : 'false' }), {}), pgIn: FIELDS.reduce((a, k) => Object.assign(a, { [k]: inF(k) }), {}),
pgStaleReload: () => this.setState({ kitStale: false, kitStaleOk: true, pgF: Object.assign({}, this._pgF0 || {}), pgE: {}, pgMsg: '', shDirty: false }),
pgSaveOff: offline || busy };
const offAct = { 'PG-SEC': 'Saving a section', 'PG-COR': 'Recording a correction', 'PG-RET': 'Retracting a value', 'PG-STR': 'Adding a structure', 'PG-EDGE': 'Saving edges and counts', 'PG-FIND': 'Adding a finding', 'PG-NOTE': 'Saving a note', 'PG-HC': 'Recording a hidden condition' }[pop];
out.pgOffLine = offline && offAct ? offAct + ' needs a connection. Nothing was saved.' : '';
out.pgLabel = busy ? 'Saving…' : 'Save';
// Found a hidden condition (the crew phone's fields), on a job assigned to the General contractor
const hcJ = JOBS[job] || {}, hcWas = f[job.slice(2) + '.hiddenCondition'];
Object.assign(out, { pgHcWhats: opts('what', [['Soft decking'], ['Extra layer'], ['Other']]), pgHcOther: F.what === 'Other',
pgHcWheres: opts('where', (hcJ.sections || []).map((s) => [s.name]).concat([['Whole roof']])),
pgHcWas: hcWas && typeof hcWas === 'object' ? 'This replaces the hidden condition recorded by ' + hcWas.by + ': ' + hcWas.what + ', ' + hcWas.where + '.' : '',
pgHcPhT: Number(F.photos) ? (Number(F.photos) === 1 ? '1 photo added' : F.photos + ' photos added') : 'No photo yet',
pgHcPhoto: () => set({ photos: (Number((S().pgF || {}).photos) || 0) + 1 }),
pgHcSave: () => {
const f0 = S().pgF || {}, n = String(f0.n || '').trim(), e = {};
if (!f0.what) e.what = 'Choose what you found.'; else if (f0.what === 'Other' && !String(f0.other || '').trim()) e.other = 'Say what it is.';
if (!/^\d+$/.test(n) || Number(n) < 1) e.n = 'Enter how many sheets, as a whole number like 2.';
if (!Number(f0.photos)) e.photos = 'Add at least one photo of it first.';
if (this.pgBad(e) || role(who) !== 'gc' || !own(job, who)) return;
const what = f0.what === 'Other' ? String(f0.other).trim() : f0.what, rec = { what, n: Number(n), where: f0.where || 'Whole roof', photos: Number(f0.photos), by: meName };
this.pgSave(() => { this.pgPut({ [job.slice(2) + '.hiddenCondition']: rec }); this.kitDone((rec.n === 1 ? '1 sheet' : rec.n + ' sheets') + ' recorded on ' + job + '. Carson decides what happens next.', null, true); });
} });
if (!m) return Object.assign(out, { pgSec: { structs: [], pmodes: [], hows: [], areas: [], traced: [] }, pgRm: { items: [] }, pgCor: { fields: [], pmodes: [] }, pgStrKinds: [], pgEdgeHows: [], pgEdgeRows: [], pgFindKinds: [] });
const sec = m.secs.find((s) => s.key === F.key) || null, lbl = (s) => s.name;
// Section sheet (the A-Field-Sales Measure fields)
const r1 = this.pgRise(F.rise), r2 = this.pgRise(F.rise2);
let hint = '7.00/12 or steeper counts as steep.', hintCls = 'kit-p kit-muted';
if (F.pmode === 'one' && r1.n != null) hint = 'Reads ' + r1.text + (r1.n >= 7 ? ': steep.' : ': not steep.') + ' 7.00/12 or steeper counts as steep.';
if (F.pmode === 'range' && r1.n != null && r2.n != null) { if (r1.n < 7 && r2.n >= 7) { hint = 'Crosses the steep threshold: this section prices as unknown'; hintCls = 'kit-refuse'; } else hint = 'Reads ' + this.pgN2(r1.n) + ' to ' + r2.text + (r1.n >= 7 ? ': steep.' : ': not steep.'); }
const draftP = () => { const a = this.pgRise(F.rise), b2 = F.pmode === 'range' ? this.pgRise(F.rise2) : a; return a.n == null || a.err || (b2 && (b2.err || b2.n == null)) ? null : { lo: a.n, hi: F.pmode === 'range' ? b2.n : a.n }; };
const sqOfF = () => { const v = this.pgNumIn(F.sqft), p = draftP(); return v == null || Number.isNaN(v) ? null : F.area === 'Footprint' ? (p && p.lo === p.hi ? v * Math.sqrt(1 + Math.pow(p.lo / 12, 2)) / 100 : null) : v / 100; };
const isEdit = F.mode === 'edit' && !!sec, pNow = draftP(), sqNow = sqOfF();
const chSq = isEdit && sec.sq != null && sqNow != null && Math.abs(sqNow - sec.sq) > 0.004, chP = isEdit && !!sec.pitch && !!pNow && (pNow.lo !== sec.pitch.lo || pNow.hi !== sec.pitch.hi);
out.pgSec = { title: isEdit ? sec.name + ' · ' + job : 'Add a section · ' + job, isEdit, structs: (m.structs || []).filter((s) => !s.out || s.name === F.struct).map((s) => ({ label: s.name, pressed: F.struct === s.name ? 'true' : 'false', pick: () => { if ((S().pgF || {}).struct !== s.name) set({ struct: s.name }); } })),
pmodes: opts('pmode', [['one', 'One pitch'], ['range', 'A range']]), range: F.pmode === 'range', hint, hintCls,
hows: opts('how', [['Gauge on the roof'], ['Typed from a report']]), areas: opts('area', [['Sloped area on the roof'], ['Footprint']]), foot: F.area === 'Footprint',
areaLab: F.area === 'Footprint' ? 'Footprint (sq ft)' : 'Sloped area on the roof (sq ft)', traced: opts('traced', [['walls', 'Walls'], ['drip line', 'Drip line']]),
sqT: sqNow != null ? 'Squares: ' + this.pgN2(sqNow) : F.area === 'Footprint' && this.pgNumIn(F.sqft) != null && !(pNow && pNow.lo === pNow.hi) ? 'Squares: unknown. A footprint needs one known pitch.' : 'Squares: unknown until an area is entered.',
corr: chSq || chP, corrT: 'Saving records a correction: ' + [chSq ? this.pgN2(sec ? sec.sq : 0) + ' sq becomes ' + this.pgN2(sqNow) + ' sq' : '', chP ? this.pgPitchT(sec ? sec.pitch : null) + ' becomes ' + this.pgPitchT(pNow) : ''].filter(Boolean).join('; ') + '. The old value stays in the history.',
label: busy ? 'Saving…' : chSq || chP ? 'Save as a correction' : 'Save' };
out.pgSecSave = () => {
const f0 = S().pgF || {}, e = {}, a = this.pgRise(f0.rise), b2 = f0.pmode === 'range' ? this.pgRise(f0.rise2) : null, nm = String(f0.name || '').trim();
if (!nm) e.name = 'Name the section, like Front or Garage.';
else if (m.secs.some((s) => s.name.toLowerCase() === nm.toLowerCase() && s.key !== f0.key)) e.name = 'That name is already used on ' + job + '.';
if (!f0.struct) e.struct = 'Choose the structure.';
if (a.err) e.rise = a.err;
if (b2 && b2.err) e.rise2 = b2.err;
if (b2 && !a.err && !b2.err && !!a.blank !== !!b2.blank) e.rise2 = 'Enter both ends of the range, or leave both blank.';
if (b2 && a.n != null && b2.n != null && b2.n <= a.n) e.rise2 = 'The second rise must be higher than the first.';
const sqft = this.pgNumIn(f0.sqft), eave = this.pgNumIn(f0.eave), stories = this.pgWhole(f0.stories), layers = this.pgWhole(f0.layers);
if (Number.isNaN(sqft)) e.sqft = 'Enter the area in square feet, like 1840.';
if (Number.isNaN(eave)) e.eave = 'Enter the overhang in inches, like 12.';
if (Number.isNaN(stories)) e.stories = 'Enter stories as a whole number, like 1 or 2.';
if (Number.isNaN(layers)) e.layers = 'Enter layers as a whole number, like 1 or 2.';
const s0 = f0.mode === 'edit' ? m.secs.find((s) => s.key === f0.key) : null;
const p = a.blank ? null : !a.err && (!b2 || !b2.err) ? { lo: a.n, hi: b2 ? b2.n : a.n } : null;
const sq = sqft == null || Number.isNaN(sqft) ? null : f0.area === 'Footprint' ? (p && p.lo === p.hi ? Math.round(sqft * Math.sqrt(1 + Math.pow(p.lo / 12, 2))) / 100 : null) : Math.round(sqft) / 100;
if (s0 && s0.sq != null && sq == null && !e.sqft) e.sqft = 'A measured area is never cleared here. Use Retract a value in the row menu.';
if (s0 && s0.pitch && !p && !e.rise) e.rise = 'A measured pitch is never cleared here. Use Retract a value in the row menu.';
const cSq = s0 && s0.sq != null && sq != null && Math.abs(sq - s0.sq) > 0.004, cP = s0 && s0.pitch && p && (p.lo !== s0.pitch.lo || p.hi !== s0.pitch.hi);
if ((cSq || cP) && !String(f0.why || '').trim()) e.why = 'Say why the measured value changes.';
if (this.pgBad(e)) return;
this.pgSave(() => {
const at = this.pgStamp(), base = { name: nm, struct: f0.struct, how: f0.how, area: f0.area, traced: f0.traced, eave, stories, layers, system: String(f0.system || '').trim(), note: String(f0.note || '').trim() };
if (!s0) { const rec = Object.assign({ key: 'n' + Date.now().toString(36), pitch: p, sqft, sq, draft: null, photos: [], foot: null, on: NOW.short, by: meName }, base); this.pgEv(job, [{ t: 'add', rec }]); this.kitDone(nm + ' saved on ' + job + '.', null, true); return; }
const evs = [], setO = Object.assign({}, base);
if (s0.sq == null && sq != null) Object.assign(setO, { sq, sqft, on: NOW.short, by: meName }); else if (!cSq && s0.sq != null) Object.assign(setO, { sqft: s0.sqft });
if (!s0.pitch && p) setO.pitch = p;
if (s0.sq == null && sq == null) setO.sqft = sqft;
evs.push({ t: 'edit', key: s0.key, set: setO });
if (cSq) evs.push({ t: 'correct', key: s0.key, field: 'sq', old: s0.sq, val: sq, why: String(f0.why).trim(), by: meName, at });
if (cP) evs.push({ t: 'correct', key: s0.key, field: 'pitch', old: s0.pitch, val: p, why: String(f0.why).trim(), by: meName, at });
this.pgEv(job, evs); this.kitDone(cSq || cP ? 'Correction recorded on ' + nm + '. The old value stays in the history.' : nm + ' saved.', null, true); });
};
// Row menu, Correct, Retract
const rm = m.secs.find((s) => s.key === st.pgRm) || null, back = () => this._shBack || null;
const meas = rm ? [rm.sq != null ? ['sq', 'Area'] : null, rm.pitch ? ['pitch', 'Pitch'] : null].filter(Boolean) : [];
out.pgRm = { on: !!rm, name: rm ? rm.name : '', items: !rm ? [] : [
{ label: 'Edit', pop: 'dialog', dis: false, go: () => this.pgSecOpen({ currentTarget: back() }, rm) },
meas.length ? { label: 'Correct a value…', pop: 'dialog', dis: false, go: () => this.pgOpenSheet('PG-COR', { currentTarget: back() }, { key: rm.key, field: meas[0][0], val: '', rise: '', rise2: '', pmode: 'one', why: '' }) } : null,
meas.length ? { label: 'Retract a value…', pop: 'dialog', dis: false, go: () => this.pgOpenSheet('PG-RET', { currentTarget: back() }, { key: rm.key, field: meas[0][0], why: '' }) } : null,
!rm.out ? { label: 'Leave out of scope…', pop: 'dialog', dis: false, go: () => this.pgOutOpen({ currentTarget: back() }, rm.name) } : null,
rm.out ? { label: offline ? 'Bring back into scope (needs a connection)' : 'Bring back into scope', pop: 'false', dis: offline, go: (e) => this.pgBack(e, rm.name) } : null].filter(Boolean) };
const cs = sec, cf = F.field || 'sq';
out.pgCor = { name: cs ? cs.name : '', fields: cs ? [cs.sq != null ? ['sq', 'Area'] : null, cs.pitch ? ['pitch', 'Pitch'] : null].filter(Boolean).map((x) => ({ label: x[1], pressed: cf === x[0] ? 'true' : 'false', pick: () => { if ((S().pgF || {}).field !== x[0]) set({ field: x[0] }); } })) : [],
isSq: cf === 'sq', isPitch: cf === 'pitch', cur: !cs ? '' : cf === 'sq' ? (cs.sq != null ? this.pgN2(cs.sq) + ' sq' : 'unknown') : this.pgPitchT(cs.pitch), pmodes: opts('pmode', [['one', 'One pitch'], ['range', 'A range']]), range: F.pmode === 'range',
label: busy ? 'Saving…' : 'Save the correction', retLabel: busy ? 'Saving…' : 'Retract' };
out.pgCorSave = () => {
const f0 = S().pgF || {}, s0 = m.secs.find((s) => s.key === f0.key), e = {}, why = String(f0.why || '').trim(); if (!s0) return;
let val = null;
if ((f0.field || 'sq') === 'sq') { const v = String(f0.val || '').trim(); if (!/^\d+(\.\d{1,2})?$/.test(v) || Number(v) <= 0) e.val = 'Enter squares with at most two decimals, like 18.40.'; else if (Math.abs(Number(v) - s0.sq) < 0.005) e.val = 'That is the current value.'; else val = Number(v); }
else { const a = this.pgRise(f0.rise), b2 = f0.pmode === 'range' ? this.pgRise(f0.rise2) : null;
if (a.blank) e.rise = 'Enter the new rise.'; else if (a.err) e.rise = a.err;
if (b2 && (b2.blank || b2.err)) e.rise2 = b2.err || 'Enter the second rise.'; else if (b2 && a.n != null && b2.n <= a.n) e.rise2 = 'The second rise must be higher than the first.';
if (!e.rise && !e.rise2) { val = { lo: a.n, hi: b2 ? b2.n : a.n }; if (val.lo === s0.pitch.lo && val.hi === s0.pitch.hi) e.rise = 'That is the current value.'; } }
if (!why) e.why = 'Say why it changes.';
if (this.pgBad(e)) return;
this.pgSave(() => { this.pgEv(job, [{ t: 'correct', key: s0.key, field: f0.field || 'sq', old: s0[f0.field || 'sq'], val, why, by: meName, at: this.pgStamp() }]); this.kitDone('Correction recorded on ' + s0.name + '. The old value stays in the history.', null, true); });
};
out.pgRetSave = () => {
const f0 = S().pgF || {}, s0 = m.secs.find((s) => s.key === f0.key), why = String(f0.why || '').trim(); if (!s0) return;
if (this.pgBad(why ? {} : { why: 'Say why it is retracted.' })) return;
const fl = f0.field || 'sq';
this.pgSave(() => { this.pgEv(job, [{ t: 'retract', key: s0.key, field: fl, old: s0[fl], why, by: meName, at: this.pgStamp() }]); this.kitDone((fl === 'sq' ? 'Area' : 'Pitch') + ' retracted on ' + s0.name + '. It reads unknown now; the old value stays in the history.', null, true); });
};
// Add structure
out.pgStrKinds = opts('kind', [['House'], ['Detached garage'], ['Other']]);
out.pgStrSave = () => {
const f0 = S().pgF || {}, nm = String(f0.name || '').trim(), e = {};
if (!nm) e.name = 'Name the structure, like Shed.'; else if (m.structs.some((s) => s.name.toLowerCase() === nm.toLowerCase())) e.name = 'That structure is already on ' + job + '.';
if (!f0.kind) e.kind = 'Choose what it is.';
if (this.pgBad(e)) return;
this.pgSave(() => { this.pgEv(job, [{ t: 'struct', name: nm, kind: f0.kind }]); this.kitDone(nm + ' added to ' + job + '. Add its sections next.', null, true); });
};
// Edges and counts
out.pgEdgeHows = opts('how', [['Taped and counted on the roof'], ['Typed from a report']]);
out.pgEdgeRows = [['eaves', 'Eaves'], ['rakes', 'Rakes'], ['ridge', 'Ridge and hip'], ['valleys', 'Valleys']].map((x) => ({ name: x[1], ftId: 'pg-f-' + x[0] + 'Ft', inId: 'pg-f-' + x[0] + 'In',
ft: (F[x[0] + 'Ft'] || ''), inch: (F[x[0] + 'In'] || ''), inFt: inF(x[0] + 'Ft'), inIn: inF(x[0] + 'In'), err: E[x[0] + 'Ft'] || E[x[0] + 'In'] || '', bad: E[x[0] + 'Ft'] || E[x[0] + 'In'] ? 'true' : 'false', ftAria: x[1] + ', feet', inAria: x[1] + ', inches' }));
out.pgEdgeSave = () => {
const f0 = S().pgF || {}, e = {}, v = {};
['eaves', 'rakes', 'ridge', 'valleys'].forEach((k) => { const a = this.pgWhole(f0[k + 'Ft']), b2 = this.pgWhole(f0[k + 'In']);
if (Number.isNaN(a)) e[k + 'Ft'] = 'Enter whole feet, like 42.'; else if (Number.isNaN(b2) || (b2 != null && b2 > 11)) e[k + 'In'] = 'Enter inches from 0 to 11.'; else if (a == null && b2 != null) e[k + 'Ft'] = 'Enter the feet too, or leave both blank.';
v[k] = a == null ? null : { ft: a, inch: b2 || 0 }; });
['vents', 'boots'].forEach((k) => { const a = this.pgWhole(f0[k]); if (Number.isNaN(a)) e[k] = 'Enter a whole count, like 0 or 6.'; v[k] = a; });
if (this.pgBad(e)) return;
this.pgSave(() => { const k = job.slice(2) + '.edges'; this.pgPut({ [k]: this.pgArr(this.pgFactsNow()[k]).concat([{ how: f0.how, v, by: meName, at: this.pgStamp() }]) }); this.kitDone('Edges and counts saved on ' + job + '.', null, true); });
};
// Add a finding (the A-Field-Sales Inspect row: kind, note, photos)
out.pgFindKinds = opts('kind', [['Pre-existing damage'], ['Access limitation']]);
out.pgFindSave = () => {
const f0 = S().pgF || {}, e = {};
if (!f0.kind) e.kind = 'Choose the kind of finding.';
if (!String(f0.note || '').trim()) e.note = 'Say what was found.';
if (this.pgBad(e)) return;
this.pgSave(() => { const k = job.slice(2) + '.findings'; this.pgPut({ [k]: this.pgArr(this.pgFactsNow()[k]).concat([{ id: 'n' + Date.now().toString(36), kind: f0.kind, note: String(f0.note).trim(), by: this.pgStamp() + ' by ' + meName, photos: [] }]) });
this.kitDone(f0.kind + ' recorded on ' + job + '. Add its photos from the finding.', null, true); });
};
// Checklist note
out.pgNoteSave = () => {
const f0 = S().pgF || {}, nt = String(f0.note || '').trim();
if (nt === String(f0.was || '').trim()) { this.pgBad({ note: 'The note is the same as before.' }); return; }
this.pgSave(() => { const k = job.slice(2) + '.inspect'; this.pgPut({ [k]: this.pgArr(this.pgFactsNow()[k]).concat([{ line: f0.line, note: nt, by: meName, at: this.pgStamp() }]) });
this.kitDone(f0.line + ' note saved. The earlier note stays in the history.', null, true); });
};
return out;
}
// PAGE:LOGIC end
}
Component.page = PAGE;

return Component;
}
