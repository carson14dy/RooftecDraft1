## 2026-12-12: Debug: Measure section sheet shows its errors; Book visit message is visible

Found by driving the office UI as Owner (2026-12-12). No product rule or golden value changed.

- **Measure, Add section, Roof system.** Typing "asph" made Save do nothing. `planSection` returned the error under `E.system`, but the generated sheet has no line under that field. The sentence now also goes to the sheet's message line (`pgMsg`, drawn on this sheet), which takes focus.
- **Measure, Add section, Source note.** The box was bound to an inert handler. It now holds typed text like the other fields. The server's section routes (`server/measurements.ts`) have no section note field, so Save does not send it (held, as the sheet's comment said).
- **Lead, Book visit.** The "This sheet is not built yet" line sat at the top of the page content and the office layout had scrolled past it (y = -300). The line is now one shared component, `app/ui/StatusLine.tsx`: sticky at the top of the scroll area (an inline style: `app/styles/kit.css` is generated) and scrolled into view when its sentence changes. Lead, Pricebook, Overview, Measure and Quote use it.
- **Generated files** are untouched; `npm run port:check` stays green.
- **Tests:** `tests/unit/a30-measure-writes.test.ts` (three cases, red before the fix), `tests/unit/status-line.test.ts`.
