// The sample build's Customer link board (logic move, 2026-12-14). The design's own logic for the pinned Customer-Link.dc.html, relocated here from
// app/ui/legacy/Customer-Link.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own values (tools/port REWRITTEN: the port
// writes no legacy file for this board any more). It is hand-owned from here: the live page shares nothing with it and never imported it, and the sample
// frame (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. It imports neither the design's shared shell logic nor its
// document logic: screen.tsx loads both modules from its own glob and passes them in, so no scanned app file reaches the generated logic.
// @ts-nocheck
import {
  moneyDocs, story, role, own, JOBS, STORY_TIMES, storeGet, VALID_UNTIL_1041,
  ledgerRows, payGate, usd, COMPANY, PEOPLE, person,
} from "../../fixtures/canvas/registry";
import type { ShellModule } from "./settings-client";
import type { DocsModule } from "./document-design";

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Customer-Link.dc.html', title: 'Customer link page', nav: null, frame: null, tab: null, defaultJob: null, area: null };
// PAGE end

export function sampleCustomerLink(shell: ShellModule, docs: DocsModule) {
const { setPage } = shell;
const { DocsLogic } = docs;
setPage(PAGE);

class Component extends DocsLogic {
// PAGE:LOGIC begin
// Customer link page (B17): what the homeowner sees from the private link in a text or email. #link=<kind>, &state=expired | withdrawn | notcurrent
// for a link kind in a failure state, or #link=expired | withdrawn | notcurrent | bad alone. The Owner view is the homeowner's page; staff through
// View as open the papers Document gives them and read payment amounts as words (D113.8, D113.11, delta 3.2 to 3.6).
// The paper bodies come from pgDoc(id) in PAGE:DOCS below (copied whole from Document.dc.html). Only stored documents are listed.
// Two facts go to the story store: <n>.erecords (the consent, once) and <n>.payPage ({ <installment>: { how, amount, at, state: 'Pending' } }).
pageState() { return { pgReady: false, pgEr: {}, pgPays: {}, pgOpen: '', pgPayInst: '', pgPayHow: 'bank', pgPayStep: 1, pgPayBusy: false }; }
pgMount() { this._pgT = setTimeout(() => this.setState({ pgReady: true }), 250); }
pgUnmount() { clearTimeout(this._pgT); }
pgHash() {
const o = {}; String(((this.state || {}).kitHash || {}).raw || '').split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) { try { o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
return { link: o.link === undefined ? 'review-1041' : o.link, state: o.state || '' };
}
// The link kinds: which job, the heading, the documents in the order the link lists them, and the cards it adds.
pgKinds() {
const made = (k) => moneyDocs('P-1032').filter((x) => !x.reg && x.kind === k).map((x) => x.id); // made in the walk (story moneyDoc.<id>, C2)
return { 'review-1041': { job: 'P-1041', h: 'Your quote', docs: ['quote-1041-v2', 'quote-1041-v1'], first: true, accept: true },
  'agreement-1041': { job: 'P-1041', h: 'Your agreement', docs: ['contract-1041', 'notice-1041'], accept: true, sign: true },
  'executed-1039': { job: 'P-1039', h: 'Your signed agreement', docs: ['contract-1039', 'notice-1039', 'execrec-1039'] },
  'changeorder-1036': { job: 'P-1036', h: 'Your change order', docs: ['changeorder-1036-v3'], sign: true },
  'closeout-1032': { job: 'P-1032', h: 'Your completion papers', docs: ['certificate-1032', 'warranty-1032'] },
  'invoice-1032': { job: 'P-1032', h: 'Your invoice', docs: ['invoice-1032-progress'].concat(made('Invoice')), pay: true },
  'receipt-1032': { job: 'P-1032', h: 'Your receipt', docs: ['receipt-1032-deposit'].concat(made('Receipt')) },
  'creditmemo-1032': { job: 'P-1032', h: 'Your credit memo', docs: ['creditmemo-1032-progress'].concat(made('Credit memo')) } };
}
pgFails() {
return { expired: ['This link has expired.', 'Ask your contractor for a new one.'], withdrawn: ['This link was withdrawn by your contractor.', ''],
  notcurrent: ['This link is no longer current.', 'Ask your contractor for your current documents.'], bad: ['This page opens from the link in your contractor’s message.', 'Open that link again.'] };
}
pgFacts() { return Object.assign({}, story(), (this.state || {}).shStory || {}); }
// The viewer (View as): the same paper rule as Document's pgCur. The General contractor opens only the pick list, the work order, the inspection
// report, certificates and warranties; Sales and the Project manager open no Owner-only paper, and Sales no paper with amounts on a job not theirs.
pgCur() {
const h = this.pgHash(), F = this.pgFails(), K = this.pgKinds()[h.link], who = (this.state || {}).shWho, R = role(who);
const denyOf = (d) => (R === 'gc' ? (/^(Pick list|Work order|Inspection report|Completion certificate|Warranty)$/.test(d.kind) ? '' : 'gc') : R === 'sales' || R === 'pm' ? (d.ownerOnly ? 'owner' : d.money && !own(d.job, who) ? 'own' : '') : '');
const fail = F[h.link] ? h.link : !K ? 'bad' : F[h.state] && h.state !== 'bad' ? h.state : '';
if (fail) return { fail, F: F[fail], who, R, denyOf };
// A customer never sees a preview: a document shows once it is stored; the quote link shows the newest stored version only.
let docs = K.docs.map((id) => this.pgDoc(id)).filter((d) => d && d.state !== 'preview');
if (K.first) docs = docs.slice(0, 1);
return { fail: '', K, docs, n: K.job.replace('P-', ''), J: JOBS[K.job], who, R, denyOf };
}
pgOpenDoc() { const c = this.pgCur(), id = (this.state || {}).pgOpen; return c.fail || !id ? null : c.docs.find((d) => d.id === id && !c.denyOf(d)) || null; }
pgPaper() { const d = this.pgOpenDoc(); return d ? d.papers[this._pgCopy || 0] || null : null; }
// Consent to electronic records: the registry's (Pat agreed by email on Nov 12) or the one given on this page.
pgErText(job, n) {
const c = (JOBS[job] || {}).consent || {}, reg = Object.keys(c).map((k) => c[k] && c[k].erecords).find((x) => typeof x === 'string' && /^agreed /.test(x));
if (reg) return 'You ' + reg + '.';
const v = ((this.state || {}).pgEr || {})[n] || this.pgFacts()[n + '.erecords'];
return v ? (typeof v === 'string' ? v : STORY_TIMES['1041.erecords']) : '';
}
// The last day the link works: from the send record (K8 writes "the link works until the end of <date>"), else the date typed on the version.
pgUntil(c) {
let list = []; try { list = JSON.parse(storeGet('rooftec.story.v1') || '[]'); } catch (e) {}
const ids = c.docs.map((d) => d.id), r = [].concat(list).reverse().find((x) => x && typeof x.v === 'string' && ids.some((id) => x.k === 'sentByApp.' + id || x.k === 'handedOver.' + id) && /works until the end of /.test(x.v));
const m = r ? /works until the end of ([A-Z][a-z]{2} \d{1,2}, \d{4})/.exec(r.v) : null;
const typed = c.K.job === 'P-1041' ? String(this.pgFacts()['1041.validUntil'] || VALID_UNTIL_1041) : ((c.J.versions || []).filter((v) => v.validEntered).slice(-1)[0] || {}).validUntil || '';
const day = m ? m[1] : typed.replace(/^[A-Z][a-z]{2} (?=[A-Z])/, '');
return day ? 'Link works until the end of ' + day + '.' : 'Link end date: not recorded.';
}
// Installments on the invoice link: paid, owed (an invoice on file and not paid), or not invoiced yet. got: the registry's settled amount plus the
// walk's ledger rows (Settled less Refund and Reversal); asks: the amount less got and made credit memos. A pay-page payment is pending until it clears.
// payGate (D112.4, D112.5, D113.8) takes the viewer: a held payment reads its held line, with the amount in the Owner view (the homeowner's) only,
// and offers no Pay now. Staff through View as read the balance as words: payment amounts are the Owner's (delta 3.2 to 3.6).
pgInstRows(c) {
const f = this.pgFacts(), J = c.J, n = c.n, pp = Object.assign({}, f[n + '.payPage'] && typeof f[n + '.payPage'] === 'object' ? f[n + '.payPage'] : {}, ((this.state || {}).pgPays || {})[n] || {});
const see = c.R === 'owner', lc = (x) => String(x || '').toLowerCase(), nn = (x) => typeof x === 'number' && !Number.isNaN(x), walk = ledgerRows(c.K.job), md = moneyDocs(c.K.job);
return (J.schedule || []).map((s) => {
  const low = s.name.toLowerCase(), regL = (J.ledger || []).filter((r) => r.state === 'Settled' && r.inst === low), wSet = walk.some((r) => r.kind === 'Settled' && lc(r.inst) === low);
  const regOn = s.state === 'settled' || regL.length > 0 || (!!f[n + '.' + low + 'Settled'] && !wSet), regAmt = regL.length ? regL.reduce((t, r) => t + (Number(r.amount) || 0), 0) : regOn && nn(s.amount) ? s.amount : 0;
  const mv = (k) => walk.filter((r) => r.kind === k && lc(r.inst) === low).reduce((t, r) => t + (Number(r.amount) || 0), 0), got = regAmt + mv('Settled') - mv('Refund') - mv('Reversal');
  const cred = md.filter((x) => !x.reg && x.kind === 'Credit memo' && lc(x.inst) === low).reduce((t, x) => t + (Number(x.amount) || 0), 0);
  const asks = nn(s.amount) ? Math.round((s.amount - got - cred) * 100) / 100 : null, paid = nn(s.amount) ? got > 0 && asks <= 0.004 : regOn; // a Refund or Reversal row undoes Paid
  const g = payGate(c.K.job, s.name, c.who), iv = md.find((x) => x.kind === 'Invoice' && lc(x.inst) === low) || null, owed = !paid && !g.held && !!iv, pend = pp[s.name] || null;
  // a released hold keeps "nothing to pay now": the payment counts once it clears, as on the Payments tab (released, not yet settled)
  const hl = !g.held ? '' : g.held.released ? 'Released by the mortgage company: nothing to pay now. It counts once it clears' + (see && nn(g.held.amount) ? ' · ' + usd(g.held.amount) : '') : g.held.line;
  const ivAmt = iv && !iv.reg && nn(iv.amount) ? iv.amount : s.amount;
  return { name: s.name + ' payment', amount: s.amount, asks, inst: s.name, paid, owed, pend, payNow: g.payNow, held: !!g.held, released: !!(g.held && g.held.released), invId: iv ? iv.id : '', invAmt: ivAmt,
    line: !see ? (paid ? 'Paid' : g.held ? hl : owed && pend ? 'Payment pending' : owed ? 'Due now' : 'Not invoiced yet')
      : paid ? 'Paid · ' + usd(s.amount) : g.held ? hl : owed && pend ? usd(asks) + ' · payment pending' : owed ? usd(asks) + ' due now' : usd(s.amount) + ' · not invoiced yet' };
});
}
pgUpdate(p) {
if (((p || {}).kitHash || {}).raw === ((this.state || {}).kitHash || {}).raw) return;
if ((this.state || {}).shPop) this.shClose(true);
setTimeout(() => { try { window.scrollTo(0, 0); const el = document.getElementById('pg-h1'); if (el) el.focus({ preventScroll: true }); } catch (e) {} }, 30);
}
pageVals() {
const st = this.state || {}, c = this.pgCur(), co = this.kitCoLines(), busy = !st.pgReady, ok = !busy && !c.fail;
const tel = (ph) => 'tel:+1' + String(ph || '').replace(/\D/g, ''), calling = (ph) => () => this.shToast('Opening your phone to call ' + ph + '.');
const base = { pgCo: co[0], pgFacts: [co[1] + ' · ' + co[2], co[5] + ' · ' + co[6]].map((t) => ({ t })), pgBusy: busy ? 'true' : 'false',
  pgTel: COMPANY.phone, pgTelHref: tel(COMPANY.phone), pgTelGo: calling(COMPANY.phone), pgMailGo: () => this.shToast('Opening your email to write to ' + co[0] + '.'), pgTelAria: 'Call ' + co[0] + ', ' + COMPANY.phone, pgMail: COMPANY.email, pgMailHref: 'mailto:' + COMPANY.email, pgMailAria: 'Email ' + co[0] + ', ' + COMPANY.email,
  pgQText: 'Questions? Message ' + co[0], kitPaperShow: false, pgMore: [], pgOk: ok, pgSave: () => {}, pgDocTitle: '', pgPay: {} };
if (busy) return Object.assign(base, { pgH1: 'Opening your documents.', pgLeadOn: false, pgLead: '', pgUntil: '' });
if (c.fail) return Object.assign(base, { pgH1: c.F[0], pgLeadOn: !!c.F[1], pgLead: c.F[1], pgUntil: '' });
const K = c.K, J = c.J, n = c.n, er = this.pgErText(K.job, n), locked = !er;
const rep = PEOPLE[J.soldBy] || null;
// The paper view: page 1 through the kit's paper sheet, every further page (the notice's copies) through the same values.
const od = this.pgOpenDoc(), more = [];
for (let i = 1; od && i < od.papers.length; i++) { this._pgCopy = i; more.push(Object.assign({ cls: 'kit-paper pg-copy2' + (od.papers[i].form ? ' pg-form' : '') }, this.kitPaperVals(st).kitPaper)); } this._pgCopy = 0;
const denyT = { gc: 'This document is for the office and sales.', owner: 'This document is for the Owner.', own: 'This document is on a job that is not yours. Amounts show on your own jobs only.' };
const docs = c.docs.map((d) => { const p = d.papers[0] || {}, t = p.title || d.label, dn = c.denyOf(d);
  return { title: t, sub: (p.sub || [])[0] || '', subOn: !!(p.sub || [])[0] && !(dn === 'gc' && !own(K.job, c.who)), btnId: 'pg-v-' + d.id, fpLine: 'Fingerprint ' + d.fpShort + ': it matches the copy your contractor keeps.',
    viewOn: !dn, denyOn: !!dn, deny: denyT[dn] || '', aria: 'View ' + t, exp: st.shPop === 'PG-DOC' && st.pgOpen === d.id ? 'true' : 'false',
    view: (e) => { if (locked || dn) return; this.setState({ pgOpen: d.id }); this.shOpen('PG-DOC', e.currentTarget); } }; });
const see = c.R === 'owner', me = person(c.who) || {};
const inst = K.pay ? this.pgInstRows(c) : [], sum = (l) => l.reduce((a, x) => (a === null || x === null || x === undefined ? null : a + x), 0), owedSum = sum(inst.filter((i) => i.owed).map((i) => i.asks));
const pends = inst.filter((i) => i.owed && i.pend), pendSum = sum(pends.map((i) => (typeof i.pend.amount === 'number' ? i.pend.amount : i.asks)));
const pi = see ? inst.find((i) => i.inst === st.pgPayInst) || null : null, how = st.pgPayHow === 'card' ? 'card' : 'bank', howWord = how === 'card' ? 'Card' : 'Bank account';
// the held installment's invoice on file, tied to Amount due now (Item 15): its date from the stored paper; its amount in the Owner view only
const hi = inst.find((i) => i.held && !i.released && i.invId) || null, hiDoc = hi ? this.pgDoc(hi.invId) : null, hiDay = hiDoc ? String(((hiDoc.papers[0] || {}).sub || [])[0] || '').replace(/, \d{4}$/, '') : '';
const heldText = !hi || !hiDay ? '' : 'Your ' + hi.inst.toLowerCase() + ' payment invoice of ' + hiDay + (see ? ' shows ' + usd(hi.invAmt) + '.' : ' is on file.') + (inst.some((i) => i.owed) ? ' The mortgage company is holding that payment, so it is not part of the amount due now.' : ' The mortgage company is holding that payment, so nothing is due from you now.');
const pay = pi ? { title: 'Pay the ' + pi.inst.toLowerCase() + ' payment', for: pi.name + ', ' + J.addr, amount: usd(pi.asks), one: st.pgPayStep !== 2, two: st.pgPayStep === 2, stepText: st.pgPayStep === 2 ? 'Step 2 of 2' : 'Step 1 of 2', howWord, busy: !!st.pgPayBusy,
  hows: [['bank', 'Bank account'], ['card', 'Card']].map((o) => ({ label: o[1], pressed: how === o[0] ? 'true' : 'false', pick: () => this.setState({ pgPayHow: o[0] }) })),
  next: (how === 'card' ? 'The secure pay page opens next and asks for your card there. ' : 'The secure pay page opens next and asks you to sign in to your bank there. ') + co[0] + ' never sees your ' + (how === 'card' ? 'card number.' : 'bank sign-in.') + ' The payment counts once it clears.',
  goLabel: 'Pay ' + usd(pi.asks) + ' by ' + (how === 'card' ? 'card' : 'bank') } : {};
return Object.assign(base, {
  pgH1: K.h, pgLeadOn: true, pgLead: 'For ' + J.addr, pgUntil: this.pgUntil(c),
  pgErNo: locked, pgErYes: !locked, pgErText: er, pgLocked: locked && docs.some((d) => d.viewOn), pgLockId: locked ? 'pg-lock' : '',
  pgAgree: () => { if (this.pgErText(K.job, n)) return; const v = STORY_TIMES['1041.erecords']; story(n + '.erecords', v);
    this.setState({ pgEr: Object.assign({}, st.pgEr, { [n]: v }), shStory: Object.assign({}, st.shStory, story(), { [n + '.erecords']: v }) });
    setTimeout(() => { try { const b = document.querySelector('.pg-row .pg-btn') || document.querySelector('.pg-done'); if (b) b.focus(); } catch (e) {} }, 40); },
  pgDocs: docs, pgNoDocs: !docs.length,
  pgAccept: !!K.accept && docs.length > 0, pgSteps: ['Print and sign, or sign the PDF.', rep ? 'Hand it to ' + rep.name + ' or reply to his message with it.' : 'Reply to the message it came with.', 'You will get a copy of the signed agreement.'].map((t) => ({ t })),
  pgSign: !!K.sign && docs.length > 0, pgRepOn: !!rep && (!!K.accept || !!K.sign), pgRepText: rep ? 'Call ' + rep.name + ': ' + rep.phone : '', pgRepHref: rep ? tel(rep.phone) : tel(COMPANY.phone), pgRepCall: calling(rep ? rep.phone : COMPANY.phone),
  pgPayOn: !!K.pay, pgCheck: 'Or pay by check to ' + co[0] + '.', pgOweOn: see && inst.some((i) => i.owed), pgHeldOn: !!heldText, pgHeldText: heldText,
  pgDueText: see ? 'Amount due now: ' + usd(owedSum) + (pends.length ? '. A payment of ' + usd(pendSum) + ' is pending and counts once it clears.' : '')
    : 'Balance: ' + (inst.length && inst.every((i) => i.paid) ? 'Paid' : !inst.length || inst.some((i) => i.amount == null) ? 'Unknown' : c.R === 'gc' ? 'Not paid' : 'Outstanding'),
  pgStaffOn: !!K.pay && !see, pgStaff: 'Viewing as ' + (me.name || '') + ', ' + (me.roleName || '') + ': payment amounts are left out. The homeowner sees them.',
  pgInst: inst.map((i) => ({ name: i.name, line: i.line, pay: see && i.owed && !i.pend && i.payNow, pendOn: !!i.pend,
    pend: i.pend ? 'Pending · ' + (i.pend.how === 'card' ? 'card' : 'bank') + ' payment sent ' + i.pend.at + '. It counts once it clears, and your receipt comes then.' : '',
    aria: see ? 'Pay now (bank or card), ' + i.name + ', ' + usd(i.asks) : '', exp: st.shPop === 'PG-PAY' && st.pgPayInst === i.inst ? 'true' : 'false',
    go: (e) => { this.setState({ pgPayInst: i.inst, pgPayHow: 'bank', pgPayStep: 1, pgPayBusy: false }); this.shOpen('PG-PAY', e.currentTarget); } })),
  pgPay: pay,
  pgPayNext: () => { this.setState({ pgPayStep: 2 }); setTimeout(() => { try { const h = document.getElementById('pg-pay-dh'); if (h) h.focus(); } catch (e) {} }, 30); },
  pgPayBack: () => this.setState({ pgPayStep: 1 }),
  pgPayGo: () => { const s = this.state || {}; if (!pi || s.pgPayBusy) return; const at = STORY_TIMES.payPage, rec = { how, amount: pi.asks, at, state: 'Pending' };
    const all = Object.assign({}, this.pgFacts()[n + '.payPage'] || {}, (s.pgPays || {})[n] || {}, { [pi.inst]: rec }); story(n + '.payPage', all);
    this.setState({ pgPayBusy: true, pgPays: Object.assign({}, s.pgPays, { [n]: all }), shStory: Object.assign({}, s.shStory, story(), { [n + '.payPage']: all }) });
    this.shClose(true); this.shToast('Payment sent. It counts once it clears.', null, true);
    setTimeout(() => { try { const h = document.getElementById('pg-pay-h'); if (h) h.focus(); } catch (e) {} }, 60); },
  kitPaperShow: !!od && st.shPop === 'PG-DOC', pgMore: od ? more : [], pgDocTitle: od ? ((od.papers[0] || {}).title || od.label) : '',
  pgSave: () => this.shToast('Saved a copy.') });
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
