// The sample build's Canvass board (logic move, 2026-12-14). The design's own logic for the pinned Canvass.dc.html, relocated here from
// app/ui/legacy/Canvass.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  STORMS, story, BUILDINGS, MAP_REPORTS, may, person, role, PEOPLE,
  BUILDING_ASSIGNED, BUILDING_STATUSES, doorSeen, doorDot, VIEWERS, gone, licOf, NOW,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Canvass.dc.html', title: 'Canvass', nav: 'canvass', frame: null, tab: null, defaultJob: null, area: 'canvass' };
// PAGE end

export function sampleCanvass(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
// The owner's name is the registry's, not typed here (design-leftovers).
const OWNER = person('owner').name;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// Canvass: choose doors (this map view, a territory, near a storm day), status tiles that filter the list and the map dots, the building
// list, and the Owner tools (assign, territories, peddler licences, the canvass CSV). The map, the Building drawer (P-101), Do not knock
// (P-100) and New lead (P-15) are the kit's (K17, 2.9); door results write door.<id> there. Nothing is placed by hand here.
pgHash() {
let raw = ''; try { raw = String(window.location.hash || ''); } catch (e) {}
const h = {}; raw.replace(/^#/, '').split('&').forEach((p) => { const i = p.indexOf('='); if (i > 0) h[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); });
if (h.storm) return { pgMode: 'storm', pgDay: STORMS.days.some((d) => d.date === h.storm) ? h.storm : '2026-11-13', pgKm: ['0.5', '1', '3'].indexOf(h.km) >= 0 ? h.km : '1' };
if (h.territory) return { pgMode: 'territory', pgTer: h.territory };
return null;
}
pageState() { return Object.assign({ pgMode: 'territory', pgTer: 'east-side', pgDay: '2026-11-13', pgKm: '1', pgF: {}, pgAsg: 'eli', pgBusy: false, pgLicOpen: false, pgLicF: {}, pgLicE: {}, pgTerF: { name: '', who: 'eli' }, pgTerE: '', pgWd: null }, this.pgHash() || {}); }
pgMount() {
this._pgHashFn = () => { const h = this.pgHash(); if (h) this.pgPick(h); };
try { window.addEventListener('hashchange', this._pgHashFn); } catch (e) {}
setTimeout(() => this.pgFly(), 0);
}
pgUnmount() { try { window.removeEventListener('hashchange', this._pgHashFn); } catch (e) {} clearTimeout(this._pgBusyT); }
pgReset() {
const t = this.pgTers()[0];
this.pgPick({ pgMode: 'territory', pgTer: t ? t.id : null, pgF: {}, pgLicOpen: false });
try { window.scrollTo(0, 0); const h = document.getElementById('pg-h1'); if (h) h.focus({ preventScroll: true }); } catch (e) {}
}
// K5: a second press within half a second does nothing; a refused press (a field to fix) frees the button at once.
pgOnce(fn) { if (this._pgOnce) return; this._pgOnce = true; clearTimeout(this._pgOnceT); this._pgOnceT = setTimeout(() => { this._pgOnce = false; }, 500); fn(); }
pgUndo(fn) { return () => { this._shToastHold = false; fn(); }; }
// A selection change shows "Selecting…" briefly and moves the map to the selection (not in "This map view", which is the map itself).
pgPick(patch) {
clearTimeout(this._pgBusyT);
this.setState(Object.assign({ pgBusy: true }, patch), () => { this.pgFly(); this.pgAddr(); });
this._pgBusyT = setTimeout(() => this.setState({ pgBusy: false }), 350);
}
// The address follows the selection (#territory=<id>, #storm=<day>&km=<km>), so a reload or a shared link opens the same list.
pgAddr() {
const st = this.state || {}, h = st.pgMode === 'territory' && st.pgTer ? '#territory=' + st.pgTer : st.pgMode === 'storm' ? '#storm=' + st.pgDay + '&km=' + st.pgKm : '';
try { if (String(window.location.hash || '') !== h) window.history.replaceState(null, '', window.location.pathname + window.location.search + h); } catch (e) {}
}
pgFly() {
const st = this.state || {}; if (st.pgMode === 'view') return;
const l = this.pgSelOf(st).list; if (!l.length) return;
const c = (k) => l.reduce((t, b) => t + b[k], 0) / l.length;
this.kitMapZoom(Math.max(1, (st.kitMapV || {}).z || 0), c('x'), c('y'));
}
// Territories: the three of 6.6, then any saved here (story territory.<id>), less the retired ones (story territoryRetired.<id>).
pgTers(f) {
f = f || story();
const sets = { 'east-side': 'es', brandon: 'br', 'harrisburg-south': 'hs' };
const base = STORMS.territories.map((t) => ({ id: t.id, name: t.name, n: t.buildings, who: t.who, set: sets[t.id] }));
const saved = Object.keys(f).filter((k) => /^territory\.[a-z0-9-]+$/.test(k) && f[k] && typeof f[k] === 'object').map((k) => Object.assign({ id: k.slice(10) }, f[k]));
return base.concat(saved).filter((t) => !f['territoryRetired.' + t.id]).map((t) => {
const ids = new Set(t.ids || []);
return Object.assign(t, { list: () => BUILDINGS.filter((b) => (t.set ? b.set === t.set : ids.has(b.id))) }); });
}
// The storm selection (6.6a): 1 km is b-es-001 to b-es-148 plus every b-sx (386). 0.5 km keeps those within 0.5 km of a Nov 13 report;
// 3 km adds every building within 3 km of one. Distances in drawing units, about 30 m a unit (as the kit's drawer counts them).
pgStorm(km) {
const c = this._pgKm || (this._pgKm = {}); if (c[km]) return c[km];
const reps = MAP_REPORTS.filter((r) => r.day === '2026-11-13'), near = (b) => Math.min.apply(null, reps.map((r) => Math.hypot(r.x - b.x, r.y - b.y))) * 0.03;
const one = BUILDINGS.filter((b) => b.set === 'sx' || (b.set === 'es' && Number(b.id.slice(5)) <= 148)), inOne = new Set(one);
return (c[km] = km === '1' ? one : km === '0.5' ? one.filter((b) => near(b) <= 0.5) : BUILDINGS.filter((b) => inOne.has(b) || near(b) <= 3));
}
pgSelOf(st) {
if (st.pgMode === 'territory') { const all = this.pgTers(), t = all.find((x) => x.id === st.pgTer) || all[0] || null; return t ? { list: t.list(), name: t.name, ter: t } : { list: [], line: 'No territory is active.', name: '' }; }
if (st.pgMode === 'storm') {
const d = STORMS.days.find((x) => x.date === st.pgDay) || STORMS.days[0];
if (d.date !== '2026-11-13') return { list: [], name: d.label, line: d.label + ': the report points for this day are not on the map, so no building is selected.' };
return { list: this.pgStorm(st.pgKm), name: 'Near the Nov 13 reports, ' + st.pgKm + ' km' };
}
const g = this.kitMapGeo(st); if (!g.V.z) return { list: [], name: 'This map view', line: 'Zoom in to select the buildings in view.' };
return { list: BUILDINGS.filter((b) => b.x >= g.x0 && b.x <= g.x0 + g.uw && b.y >= g.y0 && b.y <= g.y0 + g.uh), name: 'This map view' };
}
// Peddler licences (6.2): Gabe and Eli on file through Dec 31, 2026, Carson and Allen not on file until a number is typed (D112.6); a licence saved here (story licence.<person>) wins.
// The kit's licOf reads it (story first, then the roster); false is no saved fact (the roster stands), never a withdrawal.
pgLicWords(r) { return r.status === 'on' ? 'on file through ' + r.last : r.status === 'ended' ? 'ended ' + String(r.last).replace(/, \d{4}$/, '') : r.status === 'withdrawn' ? 'withdrawn' : 'not on file'; }
pgDayParse(s) {
s = String(s || '').trim(); if (!/\b\d{4}\b/.test(s)) return null;
const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s); let d = iso ? new Date(+iso[1], iso[2] - 1, +iso[3]) : new Date(Date.parse(s));
return isNaN(d) || d.getFullYear() < 2000 || d.getFullYear() > 2100 ? null : d;
}
pgLicSet(p, rec, text) {
const prev = story()['licence.' + p];
story('licence.' + p, rec);
const F = Object.assign({}, (this.state || {}).pgLicF); delete F[p + '.n']; delete F[p + '.d'];
this.setState({ pgLicF: F, pgLicE: Object.assign({}, (this.state || {}).pgLicE, { [p]: '' }), shStory: story() });
this.shToast(text, this.pgUndo(() => { story('licence.' + p, prev && typeof prev === 'object' ? prev : false); this.setState({ shStory: story() }); }));
}
// CANVAS-DELTA 2026-11-16 3.2: the General contractor reads Canvass (ACCESS canvass 'read').
pgRo(who) { return may(who, 'canvass') === 'read'; }
pgMapCfg() { return { title: '', card: false, pins: [], leads: false, buildings: true, index: true, hail: true, office: true, source: 'Canvass', marks: [], tools: [] }; }
pageVals() {
const st = this.state || {}, S = () => this.state || {}, pn = this.shPanel(), who = st.shWho, me = person(who), owner = role(who) === 'owner', off = this.shOffline(), ro = this.pgRo(who);
const f = story(), doors = st.kitDoors || {}, fmt = (n) => Number(n).toLocaleString('en-US'), nm = (p) => (p && PEOPLE[p] ? PEOPLE[p].name : 'nobody');
const ov = (b) => { const d = doors[b.id] || f['door.' + b.id]; return d && typeof d === 'object' ? d : null; };
// D68: a result still on a phone has not arrived, so the page counts what was there before it (was); a held result keeps the earlier status and is not counted.
const eff = (b) => { const d = ov(b); return d && d.sync === 'phone' ? d.was || b : d && d.status ? d : b; };
const statusOf = (b) => eff(b).status;
const asgOf = (b) => { const a = f['assign.' + b.id]; return a !== undefined ? a || null : BUILDING_ASSIGNED[b.set]; };
const ters = this.pgTers(f), sel = this.pgSelOf(st), list = pn.first ? [] : sel.list, n = list.length; // first use: nothing selected yet (K2, 6.13)
const line = st.pgBusy ? 'Selecting…' : sel.line || (sel.name + ': ' + (n ? fmt(n) + (n === 1 ? ' residential building' : ' residential buildings') + (!pn.ready ? '.' : n > 100 ? ', the first 100 listed.' : ', all listed.') : 'no residential buildings.'));
// Status tiles: counts of the whole selection; any tile on filters the list and the dots.
const F0 = st.pgF || {}, F = {}; BUILDING_STATUSES.forEach((s) => { if (F0[s] && doorSeen(s, me)) F[s] = true; }); // D113.2: a filter the viewer cannot see does not filter
const fOn = BUILDING_STATUSES.some((s) => F[s]), cnt = {}; BUILDING_STATUSES.forEach((s) => { cnt[s] = 0; });
list.forEach((b) => { cnt[statusOf(b)]++; });
const tiles = BUILDING_STATUSES.map((s, i) => ({ label: s, dot: 'kit-dot kit-s' + i, on: F[s] ? 'true' : 'false', n: pn.ready ? fmt(cnt[s]) : pn.first ? '0' : pn.loading ? '…' : 'unknown', cls: (pn.ready || pn.first) && !cnt[s] ? ' is-zero' : '',
go: () => this.setState({ pgF: Object.assign({}, S().pgF, { [s]: !(S().pgF || {})[s] }) }) }));
const fl = fOn ? list.filter((b) => F[statusOf(b)]) : list;
const rows = pn.ready ? fl.slice(0, 100).map((b) => { const d = ov(b), st0 = statusOf(b), nn = ((d && d.log) || []).filter((x) => /^Note:/.test(x.t)).length, a = asgOf(b);
const late = d && d.sync !== 'phone' && d.at && d.arrived ? 'Recorded ' + d.at + ' · arrived ' + d.arrived : '', held = owner && d && d.held ? 'Held: ' + d.held.why + ' · ' + d.held.result + ' · ' + nm(d.held.by) + ' · not counted' : '';
return { id: b.id, bid: 'pg-row-' + b.id, label: 'Building near ' + b.street + ' and ' + b.cross, status: doorSeen(st0, me), extra: [late, held].filter(Boolean).join(' · '), dot: doorDot(st0, me), foot: fmt(b.footprint),
notes: nn ? nn + (nn === 1 ? ' note' : ' notes') : 'no notes', who: a ? 'assigned to ' + nm(a) : 'not assigned', cls: st.shPop === 'P-101' && st.kitBld === b.id ? ' is-cur' : '',
go: (e) => { const keep = S().pgMode === 'view'; this.kitBldOpen(b.id, e, keep); if (keep) this.kitMapSet({ cur: b.id }); } }; }) : [];
const listH = !pn.ready && !pn.first ? 'Buildings' : 'Buildings · ' + (fOn ? fmt(fl.length) + ' of ' + fmt(n) : fmt(n)) + (fl.length > 100 ? ', first 100 listed' : '');
const doers = Object.keys(VIEWERS).filter((k) => may(k, 'canvass') === 'do' && !gone(VIEWERS[k])).map((k) => person(k).name.split(' ')[0]);
const roLine = doers.length ? 'Read only. ' + (doers.length > 1 ? doers.slice(0, -1).join(', ') + ' and ' : '') + doers[doers.length - 1] + (doers.length > 1 ? ' record' : ' records') + ' door results and notes.' : 'Nobody records door results right now.';
// Licences
const lics = ['gabe', 'eli', 'allen', 'carson'].filter((p) => !gone(p)).map((p) => ({ p, r: licOf(p) })), without = lics.filter((x) => x.r.status !== 'on').length, myRec = ['gabe', 'eli', 'allen', 'carson'].indexOf(me.id) >= 0 ? licOf(me.id) : null;
const LF = st.pgLicF || {}, LE = st.pgLicE || {}, val = (k, d) => (LF[k] !== undefined ? LF[k] : d);
const licRows = lics.map((x) => { const p = x.p, r = x.r, e = LE[p] || '';
return { name: PEOPLE[p].name, status: this.pgLicWords(r), cls: r.status === 'ended' ? 'pg-bad' : '', nid: 'pg-lic-' + p + '-n', did: 'pg-lic-' + p + '-d', n: val(p + '.n', r.number || ''), d: val(p + '.d', r.last || ''), err: e,
badN: /number/.test(e) ? 'true' : 'false', badD: /last day/.test(e) ? 'true' : 'false', canWd: r.status === 'on' || r.status === 'ended',
nIn: (ev) => this.setState({ pgLicF: Object.assign({}, S().pgLicF, { [p + '.n']: ev && ev.target ? ev.target.value : '' }) }),
dIn: (ev) => this.setState({ pgLicF: Object.assign({}, S().pgLicF, { [p + '.d']: ev && ev.target ? ev.target.value : '' }) }),
save: () => this.pgOnce(() => { if (!owner || this.shOffline()) return; const lf = S().pgLicF || {}, dom = (k, d) => { try { const el = document.getElementById('pg-lic-' + p + '-' + k); if (el) return el.value; } catch (x) {} return lf[p + '.' + k] !== undefined ? lf[p + '.' + k] : d; }; // the field as typed, even when its change event has not landed yet
const num = String(dom('n', r.number || '')).trim(), dt = this.pgDayParse(dom('d', r.last));
const bad = !num ? 'Enter the license number.' : !dt ? 'Enter the last day, like Dec 31, 2026.' : '';
if (bad) { this._pgOnce = false; this.setState({ pgLicE: Object.assign({}, S().pgLicE, { [p]: bad }) }); setTimeout(() => { try { const el = document.getElementById(!num ? 'pg-lic-' + p + '-n' : 'pg-lic-' + p + '-d'); if (el) el.focus(); } catch (x) {} }, 0); return; }
const last = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }), rec = { status: dt < new Date(2026, 10, 14) ? 'ended' : 'on', last, number: num };
this.pgLicSet(p, rec, 'License saved for ' + PEOPLE[p].name + ': ' + this.pgLicWords(rec) + '.' + (rec.status === 'ended' ? ' Door results are refused until a current one is on file.' : '')); }),
wd: (e) => this.shOpen('PG-WD', e.currentTarget, { pgWd: p }) }; });
const wdP = st.pgWd && PEOPLE[st.pgWd] ? st.pgWd : null;
// Owner tools
const selOff = !n || off, ter = sel.ter || null;
const whoOpts = [['eli', 'Eli'], ['gabe', 'Gabe'], ['allen', 'Allen'], ['carson', OWNER], ['', 'Nobody']].filter((o) => !o[0] || !gone(o[0])).map((o) => ({ v: o[0], label: o[1] }));
const asg = st.pgAsg && gone(st.pgAsg) ? whoOpts[0].v : st.pgAsg || '', asgName = asg ? nm(asg) : null;
const drawer = st.shPop === 'P-101' && !st.shNarrow;
// D48: door counts per person, counts only, roster order, no ranking. The Owner (and an Admin) and the Project manager read everyone's; Sales their own.
const R = role(who), dcWho = owner || R === 'pm' ? ['carson', 'allen', 'gabe', 'eli'] : R === 'sales' ? [me.id] : [];
const v = (x) => (pn.ready ? fmt(x) : pn.first ? '0' : pn.loading ? '…' : 'unknown'), done = list.filter((b) => statusOf(b) !== 'Not visited');
const dc = dcWho.map((p) => { const m = done.filter((b) => eff(b).by === p); return { name: nm(p), n: v(m.length), i: v(m.filter((b) => statusOf(b) === 'Interested').length), b: v(m.filter((b) => statusOf(b) === 'Inspection booked').length) }; });
const noBy = done.filter((b) => !eff(b).by).length;
const dcNote = (R === 'sales' ? 'Your own doors in this selection only.' : 'In this selection only.') + ' Reports counts every door recorded in its period.' + (R !== 'sales' && pn.ready && noBy ? ' ' + fmt(noBy) + (noBy === 1 ? ' door result does not name who recorded it.' : ' door results do not name who recorded them.') : '');
return { pgDateLine: NOW.line, pgAsOfText: NOW.asOf, pgLicHint: 'Type the last day like Dec 31, 2026. A license counts through its last day, Central time.', pgIndexLine: '90,313 residential buildings in the index, May 2025 release, incomplete and without addresses.', pgCsvResult: 'Door result', pgCsvNotes: 'How many notes it has', pgCsvCredit: 'A last line naming the public building index, May 2025 release', pgCsvNever: 'No names, phones or emails', kitMapShow: true, pgDcOn: dcWho.length > 0, pgDc: dc, pgDcNote: dcNote, pgWrapCls: (drawer ? ' is-drawer' : '') + (fOn ? ' pg-f' + BUILDING_STATUSES.map((s, i) => (F[s] ? ' pg-f' + i : '')).join('') : ''),
pgModes: [['view', 'This map view'], ['territory', 'A territory'], ['storm', 'Near a storm day']].map((m) => ({ label: m[1], on: st.pgMode === m[0] ? 'true' : 'false', go: () => { if (S().pgMode !== m[0]) this.pgPick({ pgMode: m[0] }); } })),
pgIsTer: st.pgMode === 'territory' && ters.length > 0, pgTer: ter ? ter.id : '', pgTerOpts: ters.map((t) => ({ v: t.id, label: t.name + ' · ' + fmt(t.n) + ' · ' + (t.who ? nm(t.who) : 'Nobody') })),
pgTerIn: (e) => { const v = e && e.target ? e.target.value : ''; if (v && v !== S().pgTer) this.pgPick({ pgTer: v }); },
pgIsStorm: st.pgMode === 'storm', pgDay: st.pgDay, pgDayOpts: STORMS.days.map((d) => ({ v: d.date, label: d.label })),
pgDayIn: (e) => { const v = e && e.target ? e.target.value : ''; if (v && v !== S().pgDay) this.pgPick({ pgDay: v }); },
pgKms: ['0.5', '1', '3'].map((k) => ({ label: k + ' km', on: st.pgKm === k ? 'true' : 'false', go: () => { if (S().pgKm !== k) this.pgPick({ pgKm: k }); } })),
pgLine: line,
pgMyLic: ro ? roLine : myRec ? 'Your peddler license: ' + this.pgLicWords(myRec) + '.' + (myRec.status === 'on' ? '' : ' A door result needs your peddler license on file.') : '',
pgTiles: tiles.filter((t) => doorSeen(t.label, me)), pgFOn: fOn, pgFAll: () => this.setState({ pgF: {} }),
pgListH: listH, pgAsOf: pn.offline, pgRows: rows, pgListOn: pn.ready && fl.length > 0, pgListNone: (pn.ready && !fl.length) || pn.first,
pgNoneText: pn.ready && fOn && n ? 'No building in this selection has that door result.' : 'No residential buildings in this selection.',
pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgRetry: pn.retry,
pgOwner: owner, pgOff: off, pgSelNone: !n, pgSelOff: selOff, pgWhoOpts: whoOpts, pgAsg: asg, pgAsgLab: 'Assign the ' + fmt(n) + ' selected to',
pgAsgIn: (e) => this.setState({ pgAsg: e && e.target ? e.target.value : '' }),
pgAsgGo: (e) => { if (!owner || selOff) return; this.shOpen('PG-ASSIGN', e.currentTarget); },
pgAsgQ: asgName ? 'Assign ' + fmt(n) + (n === 1 ? ' building' : ' buildings') + ' to ' + asgName + '?' : 'Clear who is assigned on ' + fmt(n) + (n === 1 ? ' building?' : ' buildings?'),
pgAsgCap: n > 500 ? 'Assigning covers the first 500 of ' + fmt(n) + '.' : '',
pgAsgDo: () => this.pgOnce(() => { if (!owner || this.shOffline() || !n) return; const v = asg, part = list.slice(0, 500), prev = part.map((b) => [b.id, f['assign.' + b.id]]);
part.forEach((b) => story('assign.' + b.id, v)); this.setState({ shStory: story() }); this.shClose(true);
const k = fmt(part.length) + (part.length === 1 ? ' building' : ' buildings');
this.shToast(v ? k + ' assigned to ' + nm(v) + '.' : k + ' now assigned to nobody.', this.pgUndo(() => { prev.forEach((x) => story('assign.' + x[0], x[1] === undefined ? (BUILDING_ASSIGNED[x[0].slice(2, 4)] || '') : x[1])); this.setState({ shStory: story() }); })); }),
pgTerOpen: (e) => { if (!owner || selOff) return; this.shOpen('PG-TERR', e.currentTarget, { pgTerF: { name: '', who: asg }, pgTerE: '' }); },
pgTerWhat: sel.name + ': ' + fmt(n) + (n === 1 ? ' building' : ' buildings') + ' become the territory.', pgTerF: st.pgTerF || { name: '', who: asg }, pgTerE: st.pgTerE || '', pgTerBad: st.pgTerE ? 'true' : 'false',
pgTerName: (e) => this.setState({ pgTerF: Object.assign({}, S().pgTerF, { name: e && e.target ? e.target.value : '' }), pgTerE: '', shDirty: true }),
pgTerWho: (e) => this.setState({ pgTerF: Object.assign({}, S().pgTerF, { who: e && e.target ? e.target.value : '' }), shDirty: true }),
pgTerSave: () => this.pgOnce(() => { if (!owner || this.shOffline() || !n) return; const tf = S().pgTerF || {}, ne = document.getElementById('pg-terr-name'), name = String(ne ? ne.value : tf.name || '').trim().slice(0, 80);
const bad = !name ? 'Name the territory.' : ters.some((t) => t.name.toLowerCase() === name.toLowerCase()) ? 'A territory with this name exists.' : '';
if (bad) { this._pgOnce = false; this.setState({ pgTerE: bad }); setTimeout(() => { try { document.getElementById('pg-terr-name').focus(); } catch (x) {} }, 0); return; }
const all = Object.keys(f).filter((k) => /^territory\./.test(k)).map((k) => k.slice(10)).concat(STORMS.territories.map((t) => t.id)), base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'territory';
let id = base, i = 2; while (all.indexOf(id) >= 0) id = base + '-' + i++;
const back = { pgMode: S().pgMode, pgTer: S().pgTer };
story('territory.' + id, Object.assign({ name, who: tf.who || '', n, ids: list.map((b) => b.id) }, S().pgMode === 'storm' ? { stormDay: (STORMS.days.find((d) => d.date === S().pgDay) || {}).label || S().pgDay } : {}));
this.setState({ pgMode: 'territory', pgTer: id, shDirty: false, shStory: story() }, () => { this.shClose(true); this.pgFly(); });
this.shToast('Territory ' + name + ' saved: ' + fmt(n) + (n === 1 ? ' building' : ' buildings') + ', assigned to ' + nm(tf.who) + '.', this.pgUndo(() => { story('territory.' + id, false); this.setState(Object.assign({ shStory: story() }, S().pgTer === id ? back : {})); })); }),
pgCanRetire: !!ter, pgRetQ: ter ? 'Retire ' + ter.name + '? It stays in the records but leaves the list.' : '',
pgRetOpen: (e) => { if (!owner || !ter) return; this.shOpen('PG-RETIRE', e.currentTarget); },
pgRetDo: () => this.pgOnce(() => { if (!owner || !ter || this.shOffline()) return; story('territoryRetired.' + ter.id, true); const next = this.pgTers()[0];
this.setState({ pgTer: next ? next.id : null, shStory: story() }, () => { this.shClose(true); this.pgFly(); setTimeout(() => { try { const el = document.getElementById(next ? 'pg-ter' : 'pg-h1'); if (el) el.focus(); } catch (x) {} }, 30); });
this.shToast(ter.name + ' retired. It stays in the records.', this.pgUndo(() => { story('territoryRetired.' + ter.id, false); this.setState({ pgTer: ter.id, shStory: story() }, () => this.pgFly()); })); }),
pgLicX: st.pgLicOpen ? 'true' : 'false', pgLicOpen: !!st.pgLicOpen, pgLicTog: () => this.setState({ pgLicOpen: !S().pgLicOpen }), pgLicSum: without ? without + ' without one' : 'all on file', pgLics: licRows,
pgWdQ: wdP ? 'Withdraw ' + PEOPLE[wdP].name + '’s peddler license? Door results stop for ' + PEOPLE[wdP].name + ' until a new one is saved.' : '',
pgWdDo: () => this.pgOnce(() => { if (!owner || !wdP || this.shOffline()) return; this.shClose(true); this.pgLicSet(wdP, { status: 'withdrawn', last: '', number: '' }, PEOPLE[wdP].name + '’s peddler license withdrawn.'); }),
pgCsvOpen: (e) => { if (!owner) return; this.shOpen('PG-CSV', e.currentTarget); },
pgCsvWhat: sel.name ? sel.name + ': ' + fmt(n) + (n === 1 ? ' row' : ' rows') + ', one per building.' : 'No territory is active, so the file has no rows.',
pgCsvOff: off || !n, pgCsvLabel: 'Download',
pgCsvDo: () => this.pgOnce(() => { if (!owner || this.shOffline() || !n) return;
const q = (v) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
const text = [['building', 'x', 'y', 'status', 'assigned_to', 'notes']].concat(list.map((b) => { const d = ov(b), a = asgOf(b); return [b.id, b.x, b.y, statusOf(b), a ? nm(a) : '', ((d && d.log) || []).filter((x) => /^Note:/.test(x.t)).length]; }))
.map((r) => r.map(q).join(',')).join('\n') + '\n' + q('Building positions: public building index, May 2025 release') + '\n';
try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = 'canvass-' + (sel.name || 'selection').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.csv'; document.body.appendChild(a); a.click(); setTimeout(() => { try { URL.revokeObjectURL(a.href); a.remove(); } catch (x) {} }, 0); } catch (x) {}
story('export.canvass', { rows: n, at: NOW.time }); this.setState({ shStory: story() }); this.shClose(true);
this.shToast('Canvass CSV downloaded: ' + fmt(n) + (n === 1 ? ' row' : ' rows') + '. Added to Activity.', null, true); }),
};
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
