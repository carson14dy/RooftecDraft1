/* Rooftec design draft #1: the synthetic data every mock screen renders from.
   All of it is invented for the draft: no real customer, address, phone number or price list.
   Street names use "Example" so no row can be mistaken for a real address; phone numbers use 605-555-01xx,
   the range reserved for fiction. Money is integer cents and squares are hundredths, as in packages/domain.
   Constants are copied from docs/spec/constants.md v0.2; null means unset, and the screens show "unknown".
   Totals are computed from the rows below, and the console.assert lines at the end check that they agree. */
(function () {
  'use strict';
  const TZ = 'America/Chicago';                       // CLK-1
  const at = (s) => Date.parse(s);                    // ISO strings carry their -06:00 (CST) offset
  const NOW = at('2026-11-06T10:15:00-06:00');        // the mock's "now": Friday, November 6, 2026
  const HOUR = 3600e3;

  // Constants v0.2 (docs/spec/constants.md). Money in cents; null = unset.
  const K = {
    version: '0.2',
    'LAB-1': 10000, 'LAB-2': 7.00, 'LAB-3': 2000, 'LAB-4': null,
    'PRC-1': 37000, 'PRC-2': 42000, 'PRC-3': null,
    'QTY-3': null, 'QTY-6': null, 'MAT-2': 32.8,
    'CLK-6': null, 'MNY-7': null,
  };

  // CLK-5: federal holidays, entered as rules-pack data. How observed dates count is for counsel.
  const HOLIDAYS = ['2026-01-01', '2026-01-19', '2026-02-16', '2026-05-25', '2026-06-19', '2026-07-03', '2026-07-04',
    '2026-09-07', '2026-10-12', '2026-11-11', '2026-11-26', '2026-12-25'];

  // ---------- time in the company zone ----------
  const partsFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  function parts(t) {
    const o = {};
    for (const p of partsFmt.formatToParts(new Date(t))) o[p.type] = p.value;
    return { y: +o.year, m: +o.month, d: +o.day, hh: +o.hour, mm: +o.minute, wd: o.weekday };
  }
  function zoned(y, m, d, hh = 0, mm = 0) {          // wall time in TZ -> epoch ms
    const want = Date.UTC(y, m - 1, d, hh, mm);
    const offset = (t) => { const p = parts(t); return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) - t; };
    let t = want - offset(want);
    t = want - offset(t);
    return t;
  }
  const isoDay = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;  // taste-skill-ignore: a date or clock time
  function addDays(y, m, d, n) { const t = new Date(Date.UTC(y, m - 1, d + n)); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; }

  // CLK-3: 72 elapsed hours from executed_at.
  const sdEnd = (executedAt) => executedAt + 72 * HOUR;
  // CLK-4: midnight at the end of the third business day after the transaction. Saturday counts;
  // Sundays and federal holidays do not.
  function ftcEnd(executedAt) {
    const p = parts(executedAt);
    let [y, m, d] = [p.y, p.m, p.d], counted = 0;
    const days = [];
    while (counted < 3) {
      [y, m, d] = addDays(y, m, d, 1);
      const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      const business = wd !== 0 && !HOLIDAYS.includes(isoDay(y, m, d));
      if (business) counted += 1;
      days.push({ day: isoDay(y, m, d), business, n: business ? counted : null });
    }
    const [ny, nm, nd] = addDays(y, m, d, 1);
    return { end: zoned(ny, nm, nd, 0, 0), days };
  }

  // ---------- Project: 1420 Example Ave (overview and roof history) ----------
  const executedAt = at('2026-11-05T16:20:00-06:00');
  const ftc = ftcEnd(executedAt);
  const dayName = (t) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(t)).replace(',', '');
  const windowsText = `midnight, ${dayName(ftc.end - 1)}`;   // the one place the window end is written in words
  const sections1420 = [
    { id: 'A', name: 'Main house, rear', structure: 'House', pitch: 6.00, sq: 940 },
    { id: 'B', name: 'Main house, front', structure: 'House', pitch: 6.00, sq: 810 },
    { id: 'C', name: 'Porch', structure: 'House', pitch: 4.00, sq: 250 },
    { id: 'D', name: 'Garage', structure: 'Detached garage', pitch: 4.00, sq: 500 },
  ];
  const billable1420 = sections1420.reduce((s, x) => s + x.sq, 0);
  const contract1420 = sections1420.reduce((s, x) => s + (x.sq * K['PRC-1']) / 100, 0);  // all below 7/12: no add-on
  const ledger1420 = { invoiced: 0, collected: 0 };

  const project = {
    address: '1420 Example Ave', city: 'Sioux Falls, SD 57105',
    customer: { name: 'Dana Lindqvist', initials: 'DL', phone: '605-555-0143', roles: 'Owner, signer and payer',
      consent: { call: true, text: true, email: true } },
    work: 'Full replacement, asphalt shingle', product: 'Owens Corning TruDefinition Duration, Driftwood', funding: 'Cash',
    accountable: 'Carson DeYoung',
    next: { text: 'Order materials when the hold releases', due: at('2026-11-10T09:00:00-06:00') },
    stages: [
      { name: 'Lead', state: 'done', note: 'Oct 21, referral' },
      { name: 'Inspection', state: 'done', note: 'Oct 27, Carson' },
      { name: 'Quote', state: 'done', note: 'v2 accepted Nov 5' },
      { name: 'Agreement', state: 'done', note: 'Executed Nov 5' },
      { name: 'Materials', state: 'held', note: 'Held by the clock' },
      { name: 'Install', state: 'todo', note: 'Tentative Nov 12' },
      { name: 'Closeout', state: 'todo', note: 'Not started' },
      { name: 'Paid', state: 'todo', note: '$0.00 so far' },
    ],
    sections: sections1420, billable: billable1420,
    quote: { version: 2, mode: 'Direct rate', rateLabel: 'PRC-1 cash base', rate: K['PRC-1'], contract: contract1420, constants: K.version },
    agreement: { executedAt, signer: 'Dana Lindqvist', paper: 'PDF sign-and-return',
      oralNoticeAt: at('2026-11-05T16:12:00-06:00'), oralNoticeBy: 'Carson DeYoung', ackAt: at('2026-11-05T16:18:00-06:00') },
    clocks: {
      rulesPack: 'v0.1', counsel: 'pending counsel',
      sd: { label: 'SD storm-contract cancellation', rule: '72 hours from signing (CLK-3)', start: executedAt, end: sdEnd(executedAt) },
      ftc: { label: 'FTC cooling-off', rule: '3 business days; Sundays and holidays skipped (CLK-4, CLK-5)', start: executedAt, end: ftc.end, days: ftc.days },
      denial: { label: 'SD insurer-denial trigger', state: 'Not applicable: cash job, no insurer' },
      hold: { label: 'Order and dispatch hold', rule: 'Last window end plus mail grace (CLK-7)', start: executedAt, graceSet: K['CLK-6'] !== null },
    },
    money: { contract: contract1420, invoiced: ledger1420.invoiced, collected: ledger1420.collected,
      receivable: ledger1420.invoiced - ledger1420.collected, remaining: contract1420 - ledger1420.invoiced },
    readiness: [
      { name: 'Agreement', state: 'wait', text: `Executed v2. Cancellation windows open until ${windowsText}.`, who: 'Dana Lindqvist', when: 'Nov 5, 4:20 p.m.' },
      { name: 'Pre-start payment', state: 'unk', text: 'Deposit amount not set (MNY-7), so there is nothing to invoice yet.', who: null, when: null },
      { name: 'Materials and delivery', state: 'wait', text: 'Draft order from quote v2. Purchase is blocked by the hold.', who: 'Carson DeYoung', when: 'Nov 5, 4:21 p.m.' },
      { name: 'Permits and holds', state: 'wait', text: 'City reroof permit drafted, not applied.', who: 'Carson DeYoung', when: 'Nov 5, 4:40 p.m.' },
      { name: 'Crew and schedule', state: 'wait', text: 'Mateo Ruiz, tentative Thu Nov 12. Work order not sent.', who: 'Carson DeYoung', when: 'Nov 5, 4:45 p.m.' },
      { name: 'Site, weather and safety', state: 'todo', text: 'Reviewed the day before install.', who: null, when: null },
    ],
    events: [
      { at: executedAt, title: 'Agreement v2 executed', text: 'Dana Lindqvist signed on paper (PDF sign-and-return). Executed copy emailed to her.' },
      { at: at('2026-11-05T16:18:00-06:00'), title: 'Cancellation notice acknowledged', text: 'Dana Lindqvist, on the duplicate detachable notice.' },
      { at: at('2026-11-05T16:12:00-06:00'), title: 'FTC oral notice given', text: 'Carson DeYoung, before signing.' },
      { at: at('2026-11-04T20:11:00-06:00'), title: 'Quote v2 sent', text: "Email from Carson's mailbox; recipient, time and file hash recorded." },
      { at: at('2026-11-04T20:05:00-06:00'), title: 'Quote v2 approved', text: 'Carson DeYoung, Owner/Admin. Constants v0.2.' },
      { at: at('2026-10-29T19:40:00-06:00'), title: 'Quote v1 sent', text: '' },
      { at: at('2026-10-29T19:31:00-06:00'), title: 'Quote v1 approved', text: '' },
      { at: at('2026-10-27T09:00:00-06:00'), title: 'Inspection checklist completed', text: '' },
      { at: at('2026-10-21T14:05:00-06:00'), title: 'Inquiry received', text: '' },
    ],
    photos: { stage: 'Inspection', count: 14, durable: 14 },
    history: [
      { year: '2026', date: 'Oct 27, 2026', work: 'Inspection', detail: 'Core cut at the chimney cricket shows two layers on section A. About 3 sheets of soft decking near the chimney.',
        sources: [{ kind: 'Rooftec inspection checklist', by: 'Carson DeYoung', evidence: '6 photos' }] },
      { year: '2014', date: '2014, month not known', work: 'Hail repair, front slope', detail: 'Insurance-paid repair of the front slope. Contractor not known.',
        sources: [{ kind: 'Homeowner statement', by: 'Dana Lindqvist, phone call Oct 21', evidence: 'No paperwork' }] },
      { year: '2009', date: '2009', work: 'Reroof', conflict: true,
        sources: [
          { kind: 'Homeowner statement', by: 'Dana Lindqvist, phone call Oct 21', claim: 'Full tear-off, one layer everywhere.', evidence: 'No paperwork' },
          { kind: 'Rooftec inspection', by: 'Carson DeYoung, Oct 27', claim: 'Two layers on section A (rear); one layer elsewhere.', evidence: 'Core cut, 2 photos' },
        ],
        selection: { pick: 1, by: 'Carson DeYoung', when: 'Oct 28, 2026', why: 'The core cut shows two layers at the rear. The owner may not know of an overlay there. Both sources stay on file.' } },
      { year: '1994', date: '1994', work: 'Original roof, house built', detail: 'Year the house was built, as the owner gave it.',
        sources: [{ kind: 'Homeowner statement', by: 'Dana Lindqvist, phone call Oct 21', evidence: 'No paperwork' }] },
    ],
  };
  project.clocks.lastWindowEnd = Math.max(project.clocks.sd.end, project.clocks.ftc.end);

  // ---------- Project: 2207 Example Ave (measurements, quote v1 in draft) ----------
  const slope = (pitch) => Math.sqrt(1 + (pitch / 12) ** 2);
  const m2207 = [
    { id: 'A', name: 'Main house, rear', structure: 'House', pitch: 5.00, method: 'Sloped area on the roof', draft: 1180, measured: 1240, footprintSqFt: 1136 },
    { id: 'B', name: 'Main house, front', structure: 'House', pitch: 5.00, method: 'Sloped area on the roof', draft: 960, measured: 910 },
    { id: 'C', name: 'Front gable', structure: 'House', pitch: 8.00, method: 'Footprint times slope factor', draft: 310, measured: 285, footprintSqFt: 237.2 },
    { id: 'D', name: 'Garage', structure: 'Detached garage', pitch: 4.00, method: 'Footprint times slope factor', draft: 440, measured: 465, footprintSqFt: 441.2 },
  ];
  for (const s of m2207) {
    const steep = s.pitch > K['LAB-2'];                                // above 7.00/12: LAB-4 unset, LAB-6 applies
    const atOrAbove = s.pitch >= K['LAB-2'];                           // PRC-3 add-ons start at 7/12
    s.labor = steep ? null : (s.measured * (s.pitch >= K['LAB-2'] ? K['LAB-1'] + K['LAB-3'] : K['LAB-1'])) / 100;
    s.price = atOrAbove && K['PRC-3'] === null ? null : (s.measured * K['PRC-1']) / 100;
    s.diff = s.measured - s.draft;
    s.fromFootprint = s.footprintSqFt ? Math.round(s.footprintSqFt * slope(s.pitch)) / 100 : null;  // squares
  }
  const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
  const measurements = {
    address: '2207 Example Ave', city: 'Sioux Falls, SD 57106', customer: 'Ray Vander Pol', stage: 'Quote v1, draft',
    measuredBy: 'Nate Sorensen', measuredAt: at('2026-11-05T14:10:00-06:00'), draftSource: 'Open-source roof draft (lidar), internal only',
    sections: m2207,
    totals: {
      draft: sum(m2207, (s) => s.draft), measured: sum(m2207, (s) => s.measured), diff: sum(m2207, (s) => s.diff),
      laborKnown: sum(m2207.filter((s) => s.labor !== null), (s) => s.labor), laborUnknown: m2207.filter((s) => s.labor === null).length,
      priceKnown: sum(m2207.filter((s) => s.price !== null), (s) => s.price), priceUnknown: m2207.filter((s) => s.price === null).length,
    },
  };
  measurements.totals.netBundles = Math.ceil(measurements.totals.measured / K['MAT-2']);  // hundredths of a square = sq ft
  measurements.twoMode = { section: 'A', sloped: 1240, footprint: Math.round(1136 * slope(5)), tolerance: K['QTY-6'] };

  // ---------- Leads: stage-1 Projects ----------
  const d = (s) => at(`${s}T17:00:00-06:00`);
  const leads = [
    { person: 'Luis Ortega', phone: '605-555-0118', address: '4815 Example Pl', source: 'Phone call', next: 'Call back with an inspection time', due: d('2026-11-04'), who: 'Carson DeYoung', last: 'No answer, Nov 4, 5:10 p.m.', status: 'Active' },
    { person: 'Priya Raman', phone: '605-555-0161', address: '610 Example Ct', source: 'Website form', next: 'First contact', due: at('2026-11-06T11:00:00-06:00'), who: 'Nate Sorensen', last: 'Form sent Nov 5, 9:42 p.m.', status: 'Unverified' },
    { person: 'Tom Haugen', phone: '605-555-0125', address: '1133 Example Ln', source: 'Referral', next: "Confirm Saturday's inspection", due: d('2026-11-06'), who: 'Carson DeYoung', last: 'Booked Sat Nov 7, 9:00 a.m.', status: 'Verified' },
    { person: 'Megan Kruse', phone: '605-555-0189', address: '2950 Example Ave', source: 'Neighbor of a Rooftec job', next: 'Schedule an inspection', due: d('2026-11-06'), who: 'Carson DeYoung', last: 'Called in Nov 5, 3:20 p.m.', status: 'Active' },
    { person: null, phone: null, address: '3308 Example Ave', source: 'City permit record', next: 'Decide: visit or skip', due: d('2026-11-09'), who: 'Carson DeYoung', last: 'Permit record entered Nov 3', status: 'Unverified' },
    { person: 'Kevin Brandt', phone: '605-555-0134', address: '418 Example St', source: 'Website form', next: 'Second call attempt', due: d('2026-11-09'), who: 'Nate Sorensen', last: 'No answer, Nov 5, 4:05 p.m.', status: 'Unverified' },
    { person: 'Sam Whitehorse', phone: '605-555-0152', address: '905 Example Dr', source: 'Yard sign', next: 'Inspect the roof', due: at('2026-11-10T10:00:00-06:00'), who: 'Nate Sorensen', last: 'Inspection booked Tue 10:00 a.m.', status: 'Verified' },
    { person: 'Ana Fernández', phone: '605-555-0176', address: '1702 Example Ave', source: 'Phone call', next: "Call after the insurer's adjuster visit", due: d('2026-11-11'), who: 'Carson DeYoung', last: 'Adjuster visit on Nov 10', status: 'Active' },
    { person: 'Joan Mikkelsen', phone: '605-555-0140', address: '2245 Example Ln', source: 'Referral', next: 'Send inspection notes and photos', due: d('2026-11-12'), who: 'Carson DeYoung', last: 'Inspected Nov 5', status: 'Verified' },
  ];
  const today = parts(NOW);
  const dayKey = (t) => { const p = parts(t); return p.y * 10000 + p.m * 100 + p.d; };
  const todayKey = today.y * 10000 + today.m * 100 + today.d;
  for (const l of leads) l.group = dayKey(l.due) < todayKey ? 'overdue' : dayKey(l.due) === todayKey ? 'today' : 'later';
  const leadCounts = {
    open: leads.length,
    overdue: leads.filter((l) => l.group === 'overdue').length,
    today: leads.filter((l) => l.group === 'today').length,
    later: leads.filter((l) => l.group === 'later').length,
    dead: 2,
  };

  // ---------- Crew: today's job (no prices anywhere in this object) ----------
  const crewJob = {
    address: '1907 Example Ave', city: 'Sioux Falls, SD 57103', day: 'Install day 1 of 1', arrive: '7:30 a.m.',
    contact: { name: 'Arne Solberg', phone: '605-555-0177' },
    workOrder: { version: 2, acceptedBy: 'Mateo Ruiz', acceptedAt: at('2026-11-05T18:40:00-06:00') },
    scope: ['Tear off 1 layer', 'Owens Corning TruDefinition Duration, Estate Gray: 26.10 squares', 'Ice and water shield at eaves and valleys',
      'Drip edge, white', 'Ridge vent, 34 feet', 'Pipe boots: 3', 'Dump trailer on the driveway apron'],
    notes: ['Dog in the back yard. Keep the gate latched.', 'Park on the street. The driveway is new.'],
    savedOffline: at('2026-11-06T06:12:00-06:00'),
    connection: 'Weak signal',
    stages: [
      { name: 'Before work', photos: [
        ...Array.from({ length: 8 }, (_, i) => ({ state: 'synced', label: ['Front', 'Rear', 'Left side', 'Right side', 'Chimney', 'Gutters', 'Driveway', 'Garage'][i], time: `7:${String(34 + i).padStart(2, '0')} a.m.` })) ] },  // taste-skill-ignore: a date or clock time
      { name: 'Exposed decking and repairs', photos: [
        { state: 'synced', label: 'Rear decking', time: '9:31 a.m.' }, { state: 'synced', label: 'Soft sheet 1', time: '9:36 a.m.' },
        { state: 'synced', label: 'Soft sheet 2', time: '9:37 a.m.' }, { state: 'uploading', label: 'Sheets replaced', time: '9:52 a.m.', progress: 64 },
        { state: 'queued', label: 'Front decking', time: '10:04 a.m.' }, { state: 'queued', label: 'Chimney base', time: '10:06 a.m.' } ] },
      { name: 'Underlayment and flashing before they are covered', photos: [
        { state: 'failed', label: 'Ice and water, eaves', time: '10:09 a.m.' }, { state: 'queued', label: 'Valley, left', time: '10:12 a.m.' } ] },
      { name: 'Finished roof and cleanup', photos: [] },
    ],
    checklist: [
      { text: 'Decking replaced', value: '3 sheets', when: '9:52 a.m.', done: true },
      { text: 'Ice and water at eaves', value: 'Done', when: '10:08 a.m.', done: true },
      { text: 'Chimney flashing', value: null, when: null, done: false },
      { text: 'Magnet sweep of the yard', value: null, when: null, done: false },
    ],
  };
  const photoCounts = { synced: 0, uploading: 0, queued: 0, failed: 0, total: 0 };
  for (const s of crewJob.stages) for (const p of s.photos) { photoCounts[p.state] += 1; photoCounts.total += 1; }

  // ---------- checks: the figures that must agree ----------
  const A = (cond, msg) => console.assert(cond, msg);
  A(billable1420 === 2500, '1420: sections sum to 25.00 sq');
  A(contract1420 === 925000, '1420: contract = 25.00 sq x $370.00 = $9,250.00');
  A(project.money.receivable === project.money.invoiced - project.money.collected, '1420: receivable = invoiced - collected');
  A(project.money.remaining === project.money.contract - project.money.invoiced, '1420: remaining = contract - invoiced');
  A(project.clocks.sd.end === at('2026-11-08T16:20:00-06:00'), '1420: SD window ends Sun Nov 8, 4:20 p.m.');
  A(project.clocks.ftc.end === at('2026-11-10T00:00:00-06:00'), '1420: FTC window ends at midnight ending Mon Nov 9');
  A(ftc.days.map((x) => x.n).join() === '1,2,,3', '1420: Fri and Sat count, Sun does not, Mon is day 3');
  A(windowsText === 'midnight, Mon Nov 9', '1420: the window end in words comes from the clock');
  A(project.agreement.oralNoticeAt < project.agreement.ackAt && project.agreement.ackAt < executedAt, '1420: oral notice and acknowledgment come before signing');
  A(measurements.totals.measured === 2900, '2207: measured sections sum to 29.00 sq');
  A(measurements.totals.draft === 2890, '2207: draft sums to 28.90 sq');
  A(measurements.totals.diff === measurements.totals.measured - measurements.totals.draft, '2207: differences sum to measured - draft');
  A(measurements.totals.laborKnown === 261500, '2207: known labor = $2,615.00');
  A(measurements.totals.priceKnown === 967550, '2207: known price = $9,675.50');
  A(measurements.totals.netBundles === 89, '2207: 2,900 sq ft / 32.8 = 88.4, so 89 bundles before waste');
  A(m2207.find((s) => s.id === 'C').fromFootprint === 2.85, '2207: C footprint 237.2 sq ft x 1.2019 = 2.85 sq');
  A(m2207.find((s) => s.id === 'D').fromFootprint === 4.65, '2207: D footprint 441.2 sq ft x 1.0541 = 4.65 sq');
  A(measurements.twoMode.footprint === 1231, '2207: A footprint 1,136 sq ft x 1.0833 = 12.31 sq');
  A(leadCounts.open === 9 && leadCounts.overdue === 1 && leadCounts.today === 3 && leadCounts.later === 5, 'Leads: 9 open = 1 overdue + 3 today + 5 later');
  A(photoCounts.total === 16 && photoCounts.synced === 11 && photoCounts.uploading === 1 && photoCounts.queued === 3 && photoCounts.failed === 1, 'Crew: 16 photos = 11 + 1 + 3 + 1');
  A(!/\$|price|cost|amount|total/i.test(JSON.stringify(crewJob)), 'Crew: no prices in the crew job (FX02)');

  window.RT = { TZ, NOW, K, HOLIDAYS, parts, zoned, project, measurements, leads, leadCounts, crewJob, photoCounts, slope };
})();
