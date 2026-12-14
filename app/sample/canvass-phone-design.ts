// The sample build's Canvass phone board (logic move, 2026-12-14). The design's own logic for the pinned Canvass-Phone.dc.html, relocated here from
// app/ui/legacy/Canvass-Phone.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. Like ./settings-client.ts it does not import the
// design's shared shell logic: screen.tsx loads that module from its own glob and passes it in, so no scanned app file reaches the generated shell logic.
// @ts-nocheck
import {
  PHONE_DOORS, licOf, PEOPLE, may, building, story, NOW, person,
  BUILDINGS, BUILDING_STATUSES, ELI_DOORS_TODAY, VIEWERS, gone,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Canvass-Phone.dc.html', title: 'Canvass phone', nav: null, frame: null, tab: null, defaultJob: null, area: 'canvass' };
// PAGE end

export function sampleCanvassPhone(shell: ShellModule) {
const { ShellLogic, setPage } = shell;
setPage(PAGE);

class Component extends ShellLogic {
// PAGE:LOGIC begin
// The canvass phone (B22): one walk along E 26th St on the east side (6.6a PHONE_DOORS), the door list in street order and one
// door sheet. Results go through the kit (kitDoorSet: story key door.<id>), so Canvass, Maps and the Dashboard agree afterwards.
// D68: with no signal a result is saved on this phone at once (door.<id>.sync 'phone', with the time and the record it replaced)
// and sent when Try again brings the phone back online ('sent', or 'held' when the licence check on arrival refuses it).
// Try again on the offline pill puts this phone back online for the rest of the visit (the connection tweak stays the start).
pgOffRaw() { return this.shOffline(); }
pageState() { return { pgSel: PHONE_DOORS.next, pgNotes: {}, pgNoteErr: '', pgBack: {}, pgBackErr: '', pgSyncX: false, pgSending: false, pgAsk: null }; }
pgMount() { this._pgHash = () => this.pgHashGo(); try { window.addEventListener('hashchange', this._pgHash); } catch (e) {} this.pgHashGo(); }
pgUnmount() { try { window.removeEventListener('hashchange', this._pgHash); } catch (e) {} clearTimeout(this._pgFocusT); clearTimeout(this._pgSendT); clearTimeout(this._pgBackT); }
pgUpdate(ps, pp) { if (pp && (this.props || {}).connection !== pp.connection && (this.state || {}).shOnline) { clearTimeout(this._pgSendT); this.setState({ pgSyncX: false, pgSending: false }); } }
pgHashGo() { let id = ''; try { const m = /(?:^#|&)door=([a-z0-9-]+)/.exec(window.location.hash || ''); id = m ? m[1] : ''; } catch (e) {} if (PHONE_DOORS.list.indexOf(id) >= 0) this.setState({ pgSel: id, pgNoteErr: '', pgBackErr: '' }); }
// Peddler license. Live: the kit's licOf (story licence.<person>, written by Canvass and Team Hub People, over the roster). The phone checks the
// copy it last received: a license on file lets it save offline for everyone (D112.6); one withdrawn while offline reads as the roster's
// and is held on arrival. The arrival check is always the live one.
pgLicPhone(pid) { const l = licOf(pid); if (!this.pgOffRaw() || l.on) return l; const m = /^On file through (.+)$/.exec(String((PEOPLE[pid] || {}).licence || '')); return { on: !!m, last: m ? m[1] : '' }; }
pgWrite() { return may((this.state || {}).shWho, 'canvass') === 'do'; }
// The next door after id in street order that can still take a result (a Do not knock door is skipped).
pgAfter(id) { const L = PHONE_DOORS.list, st = this.state || {}; for (let i = L.indexOf(id) + 1; i < L.length; i++) { if (building(L[i], st.kitDoors).status !== 'Do not knock') return L[i]; } return null; }
pgPick(id, focus) {
if (!id) return;
const st0 = this.state || {}, moved = id !== (PHONE_DOORS.list.indexOf(st0.pgSel) >= 0 ? st0.pgSel : PHONE_DOORS.next);
if (moved) clearTimeout(this._pgBackT); // a new door opens from the top of the sheet: id line and tiles first
this.setState({ pgSel: id, pgNoteErr: '', pgBackErr: '' }, () => { if (!moved) return; try { const sh = document.getElementById('pg-sheet'); if (sh) sh.scrollTop = 0; } catch (e) {} });
if (focus) { clearTimeout(this._pgFocusT); this._pgFocusT = setTimeout(() => { try { const h = document.getElementById('pg-door-h'); if (h) h.focus({ preventScroll: true }); } catch (e) {} }, 80); }
}
// A refused field takes focus (its error is linked by aria-describedby).
pgFocusId(fid) { clearTimeout(this._pgFocusT); this._pgFocusT = setTimeout(() => { try { const el = document.getElementById(fid); if (el) el.focus(); } catch (e) {} }, 40); }
// After Come back, scroll the sheet so the date row sits clear of the sheet head and the toast. Focus stays put: the date is optional.
pgShowBack() { clearTimeout(this._pgBackT); this._pgBackT = setTimeout(() => { try {
const inp = document.getElementById('pg-back'), sh = inp && inp.closest('.pg-sheet'); if (!sh) return;
const row = inp.closest('.pg-nrow').getBoundingClientRect(), s = sh.getBoundingClientRect(), hd = sh.querySelector('.pg-shh'), t = document.querySelector('.sh-toast');
const top = Math.max(s.top, 0) + (hd ? hd.offsetHeight : 0) + 8, bot = Math.min(s.bottom, window.innerHeight, t ? t.getBoundingClientRect().top : Infinity) - 8;
if (row.bottom > bot) sh.scrollTop += Math.min(row.bottom - bot, row.top - top); else if (row.top < top) sh.scrollTop -= top - row.top;
} catch (e) {} }, 120); }
pgPut(id, rec) { story('door.' + id, rec); this.setState({ kitDoors: Object.assign({}, (this.state || {}).kitDoors, { [id]: rec }), shStory: story() }); }
// A lead filed from a door rides on its door record (door.<id>.lead): two doors near the same avenue share one label, so the pin text cannot tell them apart.
pgLeadOf(b) { const f = story(), p = b && b.lead; return p && f['lead.' + p] ? p : null; }
pgSetLead(id, pid) { const prev = this.kitDoorOf(id) || {}; this.pgPut(id, Object.assign({}, prev, { lead: pid || null, leadLater: false })); }
// Marks the result just written by the kit with where it is: on this phone (offline) or sent.
pgTag(id, was) { const rec = story()['door.' + id]; if (!rec || typeof rec !== 'object') return;
const w = was ? Object.assign({}, was) : null; if (w) { delete w.was; delete w.sync; }
this.pgPut(id, Object.assign({}, rec, this.pgOffRaw() ? { sync: 'phone', at: NOW.time, was: w, leadLater: rec.status === 'Inspection booked' } : { sync: 'sent', leadLater: false })); }
pgRecord(id, s, e) {
const st = this.state || {}, me = person(st.shWho), b = building(id, st.kitDoors);
if (!b || b.status === s || b.status === 'Do not knock' || !this.pgWrite() || this._pgBusy) return;
if (s === 'Do not knock') { this.kitOpen('P-100', e, {}, { kitDnk: id }); this._shFocusSel = '#kit-dnk-cancel'; return; }
if (s === 'Not visited' || !this.pgLicPhone(me.id).on) return;
this._pgBusy = true; setTimeout(() => { this._pgBusy = false; }, 400); // one result per tap (K5)
const t = e && e.currentTarget, was = this.kitDoorOf(id), off = this.pgOffRaw();
this.kitDoorSet(id, s, me, true);
this.pgTag(id, was);
const u = this._shUndo; // the kit's Undo, widened to put the sheet back on this door
this._shUndo = () => { if (u) u(); if ((this.state || {}).shPop === 'PG-ASK') this.shClose(true); this.pgPick(id, true); };
this.setState({}, () => { const ts = (this.state || {}).shToast; if (ts && ts.undo) this.shToast(off ? id + ': ' + s + ' saved on this phone.' : ts.text, this._shUndo, false, null, 4000); });
if (s === 'Inspection booked' && !off) { this.setState({ pgAsk: id }); this.shOpen('PG-ASK', t); this._shFocusSel = '#pg-ask-no'; return; }
if (s === 'Come back') { this.pgShowBack(); return; } // stays on this door so the optional day can be typed
this.pgPick(this.pgAfter(id) || id, false);
}
pgDoor(id, status) { if (status !== 'Do not knock') return; this.pgTag(id, null);
if (id === (this.state || {}).pgSel) { clearTimeout(this._pgFocusT); this._pgFocusT = setTimeout(() => { try { const h = document.getElementById('pg-door-h'); if (h) h.focus({ preventScroll: true }); } catch (e) {} }, 120); } }
// Back online: every result saved on this phone is sent. The licence is checked again on arrival; a refused result is held and not counted.
pgSend() {
const KN = ['No answer', 'Not interested', 'Interested', 'Inspection booked', 'Come back'], f = story();
let sent = 0, held = 0; const ask = [];
PHONE_DOORS.list.forEach((id) => { const r = f['door.' + id]; if (!r || typeof r !== 'object' || r.sync !== 'phone') return;
if (KN.indexOf(r.status) >= 0 && !licOf(r.by).on) {
const b0 = BUILDINGS.find((x) => x.id === id) || {}, base = r.was || { status: b0.status, by: b0.by, on: b0.on }, nm = (PEOPLE[r.by] || {}).name || r.by;
const why = 'no peddler license on file when it arrived', line = { t: 'Held: ' + r.status + ' · ' + nm + ' · Recorded ' + r.at + ' · arrived ' + NOW.time + '. Not counted.' };
this.pgPut(id, Object.assign({}, base, { sync: 'held', held: { result: r.status, by: r.by, at: r.at, arrived: NOW.time, why }, log: (r.log || []).slice(1), leadLater: false }));
held++; return; }
const n = Object.assign({}, r, { sync: 'sent', arrived: NOW.time }); delete n.was; this.pgPut(id, n); sent++;
if (n.status === 'Inspection booked' && n.leadLater && !this.pgLeadOf(n)) ask.push(id); });
this.setState({ pgSending: false });
const n = (k, one, many) => k + (k === 1 ? one : many), said = 'Back online. ' + (sent || held ? [sent ? n(sent, ' door result sent', ' door results sent') : '', held ? n(held, ' door result held', ' door results held') : ''].filter(Boolean).join(', ') + '.' : 'Up to date.');
this.shToast(said);
if (ask.length) { const id = ask[0], h = document.getElementById('pg-h1'); this.setState({ pgSel: id, pgAsk: id }); this.shOpen('PG-ASK', h); this._shFocusSel = '#pg-ask-no'; }
}
pgLeadOpen(id, e) { const ab = building(id, (this.state || {}).kitDoors); this._shUndo = null; clearTimeout(this._shToastT); this.setState({ shToast: null, pgAsk: id }); // the toast would cover the form's Create button
this.kitOpen('P-15', e, {}, { kitLeadPrefill: { pin: true, pinText: 'Pin at ' + ab.label, source: 'Canvass' } }); }
pgLeadFiled(pid) { const id = (this.state || {}).pgAsk; if (!id) return; this.pgSetLead(id, pid);
setTimeout(() => { const ts = (this.state || {}).shToast, u = this._shUndo; if (!ts || !ts.text || ts.text.indexOf(pid) !== 0) return;
if (u) this._shUndo = () => { u(); this.pgSetLead(id, null); };
this.setState({ shToast: Object.assign({}, ts, { text: 'Filed as ' + pid + ' · Leads' }) }); }, 40); }
pageVals() {
const st = this.state || {}, S = () => this.state || {}, who = st.shWho, me = person(who), off = this.pgOffRaw(), write = this.pgWrite();
const L = PHONE_DOORS.list, sel = L.indexOf(st.pgSel) >= 0 ? st.pgSel : PHONE_DOORS.next, bs = L.map((id) => building(id, st.kitDoors));
const li = this.pgLicPhone(me.id), lic = li.on, licLine = lic ? 'License on file through ' + String(li.last).replace(/, \d{4}$/, '') : 'No peddler license on file';
const sidx = BUILDING_STATUSES.reduce((o, s, i) => Object.assign(o, { [s]: i }), {});
const syncW = (x) => (x.sync === 'phone' ? (st.pgSending ? 'Sending' : 'On this phone') : x.sync === 'sent' ? 'Sent' : x.sync === 'held' ? 'Held' : '');
const next = bs.find((b) => b.status === 'Not visited');
// Counters: every door on Eli's walk today (6.6: 14, 3 interested, 1 inspection booked), with results recorded here laid over.
const today = ELI_DOORS_TODAY.concat(L.filter((id) => ELI_DOORS_TODAY.indexOf(id) < 0)).map((id) => building(id, st.kitDoors)).filter((b) => b.on === 'today');
const cnt = { doors: today.length, int: today.filter((b) => b.status === 'Interested').length, insp: today.filter((b) => b.status === 'Inspection booked').length };
// Map strip: E 24th St to E 28th St, x 640 to 780 in map units; E 26th St sits in the middle (registry positions only).
const X = (x) => ((x - 640) / 140 * 100).toFixed(2) + '%', Y = (y) => (50 + (y - 497) * 1.28).toFixed(2) + '%';
const yOf = (n) => 425 + (n - 18) * 9;
const b = bs[L.indexOf(sel)], dnk = b.status === 'Do not knock', lead = this.pgLeadOf(b), sw = syncW(b);
const note = (st.pgNotes || {})[sel] !== undefined ? st.pgNotes[sel] : story()['doorNote.' + sel] || '';
const backV = (st.pgBack || {})[sel] !== undefined ? st.pgBack[sel] : b.back || '';
const hist = (b.log || []).slice(); if (b.held) hist.unshift({ t: 'Held: ' + b.held.result + ' · ' + ((PEOPLE[b.held.by] || {}).name || b.held.by) + ' · Recorded ' + b.held.at + ' · arrived ' + b.held.arrived + '. Not counted.' }); if (!b.log && b.status !== 'Not visited') hist.push({ t: b.by ? b.status + ' · ' + PEOPLE[b.by].name + ' · ' + b.on : b.status + ' · who recorded it and when are not on file' });
const why = [];
if (write && !dnk && !lic) why.push({ t: 'A door result needs your peddler license on file.' });
if (write && !dnk && off) why.push({ t: 'No signal. A result you tap is saved on this phone and sent when you are back online.' });
if (write && !dnk && b.status !== 'Not visited') why.push({ t: 'Not visited cannot be chosen once a door is recorded.' });
if (write && b.status === 'Inspection booked' && b.leadLater && !lead && off) why.push({ t: 'Start a lead for this door once you are back online.' });
const tiles = BUILDING_STATUSES.map((s, i) => { const isDnk = s === 'Do not knock', dis = s === 'Not visited' ? b.status !== 'Not visited' : !isDnk && !lic;
return { id: isDnk ? 'kit-dnk-b' : 'pg-tile-' + i, label: s, dot: 'kit-dot kit-s' + i, pressed: b.status === s ? 'true' : 'false', popup: isDnk ? 'dialog' : 'false', off: b.status === s ? false : dis, go: (e) => this.pgRecord(sel, s, e) }; });
const doers = Object.keys(VIEWERS).filter((k) => may(k, 'canvass') === 'do' && !gone(VIEWERS[k])).map((k) => person(k).name.split(' ')[0]);
const roLine = doers.length ? 'Read only. ' + (doers.length > 1 ? doers.slice(0, -1).join(', ') + ' and ' : '') + doers[doers.length - 1] + (doers.length > 1 ? ' record' : ' records') + ' door results and notes.' : 'Nobody records door results right now.';
const k = L.indexOf(sel), dev = (me.devices || []).map((d) => /^Phone · (.+)$/.exec(d)).filter(Boolean)[0];
return {
pgHeading: 'East side', pgMapStreetLabel: 'S Sycamore Ave', pgOrderHint: '12 doors in street order. A struck door is Do not knock.', pgTimesHint: 'Times are Central.',
pgWho: me.name + ' · ' + me.roleName, pgMeAria: me.name + ', profile menu', pgInit: me.init, pgAvStyle: me.avatar,
pgLic: licLine, pgLicCls: lic ? 'pg-lic' : 'pg-lic is-none', pgOn: !off, pgOff: off, pgBan: off && !!st.pgSyncX, pgSyncX: st.pgSyncX ? 'true' : 'false',
pgDnkAge: dev ? 'Do-not-knock list last updated ' + dev[1] + '.' : 'Do-not-knock list last updated: unknown.',
pgSyncTog: () => this.setState({ pgSyncX: !S().pgSyncX }),
pgTryAgain: () => { clearTimeout(this._pgSendT); this.shTryOnline(); this.setState({ pgSyncX: false, pgSending: true }, () => { try { const h = document.getElementById('pg-h1'); if (h) h.focus(); } catch (e) {} this._pgSendT = setTimeout(() => this.pgSend(), 900); }); },
pgProf: (e) => this.shToggle('PG-PROF', e), pgHelpOpen: (e) => this.shOpen('PG-HELP', e.currentTarget),
pgHelpRows: [['Door results', 'Saved on this phone at once and sent when you are back online. Each shows On this phone, Sending, Sent or Held.'],
['Do not knock', 'Saved the same way, with its reason. A door on the do-not-knock list stays struck and takes no result.'],
['Your peddler license', 'Checked on this phone before a result is saved, and again when it arrives. A result refused on arrival is Held and not counted.'],
['Inspection booked', 'The result is saved. The New lead sheet is offered when you are back online.'], ['A note you type', 'Stays here until you can save it'],
['The door list, the map strip and history', 'Show what this phone last received'], ['Directions', 'Open in your maps app at the building’s position']].map((r) => ({ what: r[0], how: r[1] })),
pgMapAria: 'Map of ' + PHONE_DOORS.street + ': 12 doors in street order, ' + sel + ' ringed.',
pgMapSt: [24, 25, 26, 27, 28].map((n) => ({ cls: n === 26 ? 'pg-st is-walk' : 'pg-st', pos: 'top:' + Y(yOf(n)) })),
pgMapAv: [0, 1, 2, 3, 4, 5, 6].map((j) => ({ pos: 'left:' + X(650 + j * 20) })),
pgMapStL: [[25, 'E 25th St'], [26, 'E 26th St'], [27, 'E 27th St']].map((x) => ({ cls: x[0] === 26 ? 'pg-stl is-walk' : 'pg-stl', t: x[1], pos: 'top:' + Y(yOf(x[0])) })),
pgMapFp: BUILDINGS.filter((x) => x.set === 'es' && (x.street === 'E 25th St' || x.street === 'E 26th St' || x.street === 'E 27th St') && x.x >= 645 && x.x <= 775)
.map((x) => { const bb = building(x.id, st.kitDoors), on26 = L.indexOf(x.id) >= 0; return { cls: 'pg-fp pg-c' + sidx[bb.status] + (on26 ? '' : ' is-small'), pos: 'left:' + X(bb.x) + ';top:' + Y(bb.y) }; }),
pgRingPos: 'left:' + X(b.x) + ';top:' + Y(b.y), pgMapCap: 'E 26th St · ringed: ' + sel + (next ? ' · next door ' + next.id : ''),
pgCnt: cnt, pgStreet: PHONE_DOORS.street,
pgRows: bs.map((x) => { const isD = x.status === 'Do not knock', ld = this.pgLeadOf(x), w = syncW(x);
return { id: x.id, label: x.label, sub: x.id + ' · ' + (x.status === 'Come back' && x.back ? 'Come back ' + x.back : x.status) + (w ? ' · ' + w : ''), dot: 'kit-dot kit-s' + sidx[x.status], cls: 'pg-row sv-f' + (isD ? ' is-dnk' : ''), cur: x.id === sel ? 'true' : null, next: !!next && next.id === x.id, lead: ld ? ld : '',
pick: () => { if (x.id !== S().pgSel) this.pgPick(x.id, false); } }; }),
pgD: { id: sel, label: b.label, line: sel + ' · door ' + (k + 1) + ' of 12 · ' + (b.status === 'Come back' && b.back ? 'Come back ' + b.back : b.status) + (sw ? ' · ' + sw : ''), dnk, dnkWhy: 'Reason: ' + (b.dnkWhy || 'not recorded') + '.', tilesOn: !dnk && write, ro: !write, roLine, write, tiles, why, first: k === 0, last: k === L.length - 1,
held: b.sync === 'held' && !!b.held, heldLine: b.held ? 'Held: ' + b.held.why + '. ' + b.held.result + ' was not counted.' : '',
back: write && lic && b.status === 'Come back', backV, backErr: st.pgBackErr || '', backBad: st.pgBackErr ? 'true' : 'false', backDesc: st.pgBackErr ? 'pg-back-err' : null,
leadNow: write && !off && b.status === 'Inspection booked' && !!b.leadLater && !lead,
lead: lead || '', leadHref: lead ? 'Project-Lead.dc.html#job=' + lead : 'Pipeline.dc.html',
note, noteLen: note.length.toLocaleString('en-US'), noteErr: st.pgNoteErr || '', noteBad: st.pgNoteErr ? 'true' : 'false', noteDesc: st.pgNoteErr ? 'pg-note-h pg-note-err' : 'pg-note-h', hist: hist.slice(0, 10), histNone: !hist.length },
pgPrev: () => { if (k > 0) this.pgPick(L[k - 1], k === 1); }, pgNext: () => { if (k < L.length - 1) this.pgPick(L[k + 1], k === L.length - 2); }, // at an end the arrow turns off, so focus goes to the door heading
pgBackIn: (e) => this.setState({ pgBack: Object.assign({}, S().pgBack, { [sel]: String(e.target.value || '') }), pgBackErr: '' }),
pgBackSave: () => { const bb = building(sel, S().kitDoors); if (!this.pgWrite() || bb.status !== 'Come back') return;
const v = String((S().pgBack || {})[sel] !== undefined ? S().pgBack[sel] : bb.back || '').trim(), d = v ? this.kitDay(v) : null;
if (v && !d) { this.setState({ pgBackErr: 'Enter a date like Mon Nov 16, or leave it empty.' }, () => this.pgFocusId('pg-back')); return; }
const prev = this.kitDoorOf(sel), day = d ? this.kitDayText(d) : '';
this.pgPut(sel, Object.assign({ status: bb.status, by: bb.by, on: bb.on }, prev || {}, { back: day }));
const pb = Object.assign({}, S().pgBack); delete pb[sel]; this.setState({ pgBack: pb, pgBackErr: '' });
this.shToast(day ? 'Come back on ' + day + ' saved on ' + sel + (this.pgOffRaw() ? ', on this phone.' : '.') : (bb.back ? 'Come back date cleared on ' + sel + (this.pgOffRaw() ? ', on this phone.' : '.') : 'No date set on ' + sel + '.'));
this.pgPick(this.pgAfter(sel) || sel, true); }, // the date step ends, so the walk moves on as after Not now
pgLeadNow: (e) => this.pgLeadOpen(sel, e),
pgNoteIn: (e) => { const v = String(e.target.value || '').slice(0, 1000); story('doorNote.' + sel, v || false); this.setState({ pgNotes: Object.assign({}, S().pgNotes, { [sel]: v }), pgNoteErr: '' }); },
pgNoteSave: () => { if (this.pgOffRaw() || !this.pgWrite() || this._pgNoteBusy) return;
const n = String((S().pgNotes || {})[sel] !== undefined ? S().pgNotes[sel] : story()['doorNote.' + sel] || '').trim();
if (!n) { this.setState({ pgNoteErr: 'Write the note first.' }, () => this.pgFocusId('pg-note')); return; }
if (/@|\d{3}[\s.-]?\d{4}/.test(n)) { this.setState({ pgNoteErr: 'Take out the phone or email. Notes hold what you saw, not who lives there.' }, () => this.pgFocusId('pg-note')); return; }
this._pgNoteBusy = true; setTimeout(() => { this._pgNoteBusy = false; }, 400);
const prev = this.kitDoorOf(sel), rec = Object.assign({ status: b.status, by: b.by, on: b.on }, prev || {}, { log: [{ t: 'Note: ' + n + ' · ' + me.name + ' · today ' + NOW.time }].concat(b.held ? hist.slice(1) : hist).slice(0, 10) }); // D6: the Held line is shown from b.held, never copied into the shared door log
story('door.' + sel, rec); story('doorNote.' + sel, false);
this.setState({ kitDoors: Object.assign({}, S().kitDoors, { [sel]: rec }), pgNotes: Object.assign({}, S().pgNotes, { [sel]: '' }), pgNoteErr: '', shStory: story() });
this.shToast('Note saved on ' + sel, () => { story('door.' + sel, prev || false); story('doorNote.' + sel, n); const m = Object.assign({}, S().kitDoors); if (prev) m[sel] = prev; else delete m[sel]; this.setState({ kitDoors: m, pgNotes: Object.assign({}, S().pgNotes, { [sel]: n }), shStory: story() }); }); },
pgDir: () => this.shToast('Directions open in your maps app at this building’s position. No name or address is sent.'),
pgAskText: (st.pgAsk || sel) + ' is recorded as Inspection booked. A new lead gets the pin at this building and the source Canvass.',
pgAskNo: () => { const id = S().pgAsk || sel, r = this.kitDoorOf(id); if (r && r.leadLater) this.pgPut(id, Object.assign({}, r, { leadLater: false })); this.shClose(true); this.pgPick(this.pgAfter(id) || id, true); },
pgAskYes: (e) => this.pgLeadOpen(S().pgAsk || sel, e) // Yes keeps the result
};
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
