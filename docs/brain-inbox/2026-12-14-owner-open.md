---
publish: false
type: session
project: Rooftec
date: 2026-12-14
tier: L
status: in review
---
# 2026-12-14 owner-open (the Owner's open items, recommended option)

- Mission: owner-open lane, tier L for the money and legal items, tier M for the rest. Agents: Explore, builder, reviewer x2, fixer. Advisor gates: plan and done. Pull requests: #238 (certificate and warranty as fix kinds, merged), #239 (dated decisions), #243 (quote "out of date" line).
- Decisions (Carson, 2026-12-14: build with the recommended option; he may change it later): fix-log kinds include the completion certificate and the warranty; a quote version reads "out of date" after a re-measure, a section change, a frozen setting change or (cost-derived only) a product or price change, advisory only; $0.00 add-ons refused; typed price is the whole price; purge stays blocked by any fix line; receipt prints "not set" for a missing phone rather than refusing the payment.
- Not changed: licence numbers at preparation (the agreement gate stays), a late cancellation notice (counsel), the accrual CPA export (the CPA).
- Lessons: a read-time hint that loads pricing inputs must not wait on table locks (the T12 race tests hold `price_event` exclusively), so it runs in a savepoint with a short lock timeout; a new measurement does not bump a section's revision, so compare pinned measurement ids; a price observation does not bump a product's revision, so compare event ids. Every lane appends to the same CURRENT_STATE.md spot: add a lane line somewhere else to avoid repeated conflicts.
- Record: docs/tasks/owner-open.md; change notes docs/changes/2026-12-14-owner-open-*.md. Brain not reachable (`../dyt-brain` absent): parked here.
