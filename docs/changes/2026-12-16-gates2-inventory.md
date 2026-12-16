## 2026-12-16: Gates 2 (documents and money), inventory and plan

Task record: [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md). Brief: [docs/briefs/gates2-documents-money.md](../briefs/gates2-documents-money.md). Branch `claude/gates2-documents-money`.

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"

Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"

These override the CLAUDE.md "rules that bind every task" wherever they would stop the Owner. The coordinator's recommended exceptions: sign-in security stays; signed or accepted versions are never overwritten, and an edit makes a new version in one step instead of being refused; a truly impossible action warns with what to add.

Carson, 2026-12-16 (relayed by the coordinator): "Keep the exceptions".

These quotes are also the dated decision that D113.10 ("Apply stays off" on a change order until an attorney answers or Carson records a dated decision) waited for. Apply turns on in the change-order PR, behind the warning and Acknowledge.

### What changed
- Documents only. The inventory of every stop on an Owner action in quotes, approvals, change orders, payments, commissions, the price book, sending and exports, with `path:line`, its class and its conversion, is in the task record.
- Open items for Carson are in [open-items.md](../plan/open-items.md), "Gates 2, documents and money (2026-12-16)".

### Plan
PR 2 makes customer documents print "unknown" and "estimate, not measured" (pure domain). PRs 3 to 6 convert quotes and approvals, change orders and Apply, payments and commissions, and sending and the price book, on legal 1's shared "warn + Acknowledge" block once it lands.

### Checks
- `npm run secrets:check`.
