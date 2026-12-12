## 2026-12-12: Debug: Measure section sheet shows its errors; Book visit message is visible

Found by driving the office UI as Owner (2026-12-12). No product rule or golden value changed.

- **Measure, Add section, Roof system.** Typing "asph" made Save do nothing. `planSection` returned the error under `E.system`, but the generated sheet has no line under that field. The sentence now also goes to the sheet's message line (`pgMsg`, drawn on this sheet), which takes focus.
- **Lead, Book visit.** The "This sheet is not built yet" line sat at the top of the page content and the office layout had scrolled past it (y = -300). The line is now one shared component, `app/ui/StatusLine.tsx`: kept in the flow as before (not sticky: nothing clears a status, so a pinned line would stay over the page) and scrolled into view (`scrollIntoView`, nearest) when its sentence changes. Lead, Pricebook, Overview, Measure and Quote use it.
- **Measure, Add section, several errors.** The Roof system sentence goes to the message line only when it is the only error; with more than one bad field the "Fix the N marked fields" count stays.
- **Generated files** are untouched; `npm run port:check` stays green.
- **Tests:** `tests/unit/a30-measure-writes.test.ts` (red before the fix), `tests/unit/status-line.test.ts`.

**Open item (Carson):** the Add section sheet's Source note box is drawn but takes no text; storing a section's source note needs a server field (Carson).
