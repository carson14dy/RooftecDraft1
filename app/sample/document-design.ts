// The sample build's Customer document board (logic rewrite, 2026-12-13). The design's own logic for the pinned Document.dc.html, relocated here from
// app/ui/legacy/Document.logic.ts on A36b's pattern (./production-design.ts) once the live page stood on its own bag (tools/port REWRITTEN: the port writes no legacy
// file for this board any more). It is hand-owned from here: the live viewer (app/pages/document/) shares nothing with it and never imported it, and the sample frame
// (./screen.tsx) mounts it so the board's pictures and canvas checks stay as the design draws them. It imports neither the design's shared shell logic nor its document
// logic: screen.tsx loads both modules from its own glob and passes them in, so no scanned app file reaches the generated logic.
// @ts-nocheck
import {
  role, own, word,
} from "../../fixtures/canvas/registry";
import type { LogicClass } from "../ui/dc";
import type { ShellModule } from "./settings-client";

/** The document logic module (app/ui/legacy/_docs.logic.ts) the sample screen loads and passes in. */
export interface DocsModule {
  DocsLogic: LogicClass;
}

// PAGE begin
// The one page constant: the file, the document title, the current nav item, the project frame and tab, the default job,
// and optionally the access area (2.6) that gates the whole page (defaults to tab, then nav).
const PAGE = { file: 'Document.dc.html', title: 'Customer document', nav: null, frame: null, tab: null, defaultJob: null, area: null };
// PAGE end

export function sampleDocument(shell: ShellModule, docs: DocsModule) {
const { setPage } = shell;
const { DocsLogic } = docs;
setPage(PAGE);

class Component extends DocsLogic {
// PAGE:LOGIC begin
// Customer document viewer (B16, B28g): #doc=<id>, &from=<file> for Back, &preview=1, &lang=es (D99). The slim bar, the role limits, the send buttons and the further printed pages;
// the bodies come from pgDoc(id) in PAGE:DOCS below. The page records nothing. The bar, the banners and the panels print in the viewer's
// language through word() (rows docbar.* in DATA); the paper keeps its own.
pageState() { return {}; }
pgHash() {
const o = {}; String(((this.state || {}).kitHash || {}).raw || '').split('&').forEach((kv) => { const i = kv.indexOf('='); if (i > 0) { try { o[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); } catch (e) {} } });
return { doc: o.doc === undefined ? 'contract-1039' : o.doc, from: /^[A-Za-z0-9-]+\.dc\.html(#[A-Za-z0-9=&._-]*)?$/.test(o.from || '') ? o.from : '', preview: o.preview === '1', lang: o.lang === 'es' ? 'Español' : '' };
}
// The document on screen and whether this viewer may open it (2.6, delta 3.2): the General contractor opens only the pick list, the work order,
// the inspection report, certificates and warranties; Sales and the Project manager open no invoice or receipt (payment amounts are the Owner's),
// and Sales no document with amounts on a job that is not their own. A quote, agreement or contract they open prints its deposit and installments (CY1, CY2).
pgCur() {
const st = this.state || {}, h = this.pgHash(), who = st.shWho, R = role(who), d = this.pgDoc(h.doc, { preview: h.preview, lang: h.lang });
const deny = !d ? '' : R === 'gc' ? (/^(Pick list|Work order|Inspection report|Completion certificate|Warranty)$/.test(d.kind) ? '' : 'gc')
  : R === 'sales' || R === 'pm' ? (d.ownerOnly ? 'owner' : d.money && !own(d.job, who) ? 'own' : '') : '';
return { h, d, deny, R };
}
pgPaper() { const c = this.pgCur(); return c.d && !c.deny ? c.d.papers[this._pgCopy || 0] || null : null; }
pgUpdate(p) {
if (((p || {}).kitHash || {}).raw === ((this.state || {}).kitHash || {}).raw) return;
if ((this.state || {}).shPop) this.shClose(true); // a sheet or popover belongs to the document it was opened on
setTimeout(() => { try { window.scrollTo(0, 0); const el = document.getElementById('pg-h1') || document.querySelector('.kit-perm h1'); if (el) el.focus({ preventScroll: true }); } catch (e) {} }, 30);
}
pageVals() {
const st = this.state || {}, c = this.pgCur(), d = c.d, h = c.h, R = c.R, ok = !!d && !c.deny, w = (x) => (x ? word(x, this.shLang()) : x);
const names = { 'Artboard-brj7': 'the Dashboard', 'Survey2-Project': 'the Overview', 'Survey2-Quote': 'the Quote tab', 'Survey2-Crew': 'the crew phone', 'Field-Sales': 'the sales phone',
  'TeamHub-Customers': 'Team Hub customers', 'CustomerDrawer': 'the customer', 'Project-Lead': 'the Lead tab', 'Project-Measure': 'the Measure tab', 'Project-Agreement': 'the Agreement tab',
  'Project-Payments': 'the Payments tab', 'Project-Materials': 'the Materials tab', 'Project-Production': 'the Production tab', 'Project-Closeout': 'the Closeout tab' };
const fromFile = h.from.replace(/\.dc\.html.*$/, ''), job = d ? d.job : '';
const back = h.from ? (h.from.indexOf('#') > 0 || !job ? h.from : h.from + '#job=' + job) : job ? 'Survey2-Project.dc.html#job=' + job : 'Pipeline.dc.html';
const backTo = h.from ? names[fromFile] || fromFile.replace(/-/g, ' ') : job ? 'the Overview of ' + job : 'the Pipeline';
// Every page after the first (the notice's cover pages and form copies) renders through the same K16 values; a form page prints in bold.
const more = []; for (let i = 1; ok && i < d.papers.length; i++) { this._pgCopy = i; more.push(Object.assign({ cls: 'kit-paper pg-copy2' + (d.papers[i].form ? ' pg-form' : '') }, this.kitPaperVals(st).kitPaper)); } this._pgCopy = 0;
// Send by email or by text (10.2): a quote or an agreement with its notice once stored, for the Owner, the Project manager and Sales on their own
// jobs; an invoice, a receipt, a certificate or a warranty for the Owner; never for the General contractor, and never on a practice copy.
const sendOn = ok && d.state === 'stored' && R !== 'gc' && (/^(Quote|Contract|Notice of cancellation)$/.test(d.kind) || (R === 'owner' && /^(Invoice|Receipt|Credit memo|Completion certificate|Warranty)$/.test(d.kind)));
const pv = ok && d.state === 'preview', fromQ = h.from ? '&from=' + encodeURIComponent(h.from) : '';
const deny = { gc: ['This document is for the office and sales.', 'You open pick lists, work orders, inspection reports, certificates and warranties. Your jobs are in Pipeline.', 'Pipeline.dc.html', 'Open Pipeline'],
  owner: ['This document is for the Owner.', 'Invoices and receipts are for the Owner. The job shows Paid, Outstanding or Unknown.', '', ''],
  own: ['This document is on a job that is not yours.', 'Amounts show on your own jobs only.', '', ''] }[c.deny] || ['', '', '', ''];
const save = () => { if (!pv) this.shToast(w('Saved a copy of the stored file.')); };
const T = { back: 'Back', fp: 'Fingerprint', link: 'See what the customer sees', left: 'Left off this document', email: 'Send by email', text: 'Send by text', dl: 'Download', print: 'Print',
  newer: 'A newer version of this quote exists.', cur: 'Open the current version', noneH: 'This document is not on file.', noneP: 'Use Back to return to where you came from.',
  close: 'Close left off this document', lp: 'These never print on a customer document. Only measured or entered values do.' };
Object.keys(T).forEach((k) => { T[k] = w(T[k]); });
return { pgT: T, kitPaperShow: ok, pgShow: ok, pgNone: !d, pgDeny: !!c.deny, pgDenyH: w(deny[0]), pgDenyP: w(deny[1]), pgDenyLink: !!deny[2], pgDenyHref: deny[2] || 'Pipeline.dc.html', pgDenyLabel: w(deny[3]),
  pgBack: back, pgBackAria: w('Back to ' + backTo), pgTitle: ok ? w(d.label) : '',
  pgChip: !ok ? '' : w(d.state === 'preview' ? 'Preview' : d.state === 'superseded' ? 'Superseded' : 'Stored'), pgChipCls: 'pg-chip' + (!ok ? '' : d.state === 'preview' ? ' is-preview' : d.state === 'superseded' ? ' is-super' : ''),
  pgChipAria: !ok ? '' : w(d.state === 'preview' ? 'Preview, not stored' : d.state === 'superseded' ? 'Superseded, stored, never changes' : 'Stored, never changes'),
  pgFpOn: ok && !!d.fp && R !== 'gc', pgFp: ok ? d.fpShort : '', pgFpAria: ok ? w('Copy the full fingerprint, ' + d.fp) : '',
  pgFpCopy: () => { try { const cw = navigator.clipboard && navigator.clipboard.writeText(d.fp); if (cw && cw.catch) cw.catch(() => {}); } catch (e) {} this.shToast(w('Copied')); },
  pgPreview: pv, pgBanner: pv ? w(d.banner) : '', pgWait: pv, pgWaitText: pv ? w(d.wait) : '', pgNoDl: pv, pgSave: save,
  pgSuper: ok && d.state === 'superseded', pgCurHref: ok && d.current ? '#doc=' + d.current + fromQ : '#doc=contract-1039',
  pgLink: ok && !!d.link && R !== 'gc', pgLinkHref: ok && d.link ? 'Customer-Link.dc.html#link=' + d.link : 'Customer-Link.dc.html',
  pgLeftOn: ok && R !== 'gc', pgLeftExp: st.shPop === 'PG-LEFT' ? 'true' : 'false', pgLeftOpen: (e) => this.shToggle('PG-LEFT', e), pgLeft: ok ? d.left.map((t) => ({ t: w(t) })) : [],
  pgMore: more, pgSendOn: sendOn, pgSent: ok && d.state !== 'preview' ? w(this.kitDocRec(d.id)) : '', pgSendExp: st.shPop === 'P-31' ? 'true' : 'false', pgSend: (e) => this.kitOpen('P-31', e, {}, { kitSend: { doc: d.id } }) };
}
// PAGE:LOGIC end
}

Component.page = PAGE;
return Component;
}
