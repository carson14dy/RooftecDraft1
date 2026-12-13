# Brief: Debug: a tab keeps showing the person who signed in before

Project: Rooftec
Tier guess: L (authentication; the plan gate was run by the coordinator)
Skill stack: Bug fix

## Goal
When another tab of the same browser signs in as someone else, a page that regains focus notices and reloads, so its header and its saves name the same person.

## Why
Two tabs share one cookie. Tab 1 is the Owner with a form open; tab 2 signs in as the Project manager. Tab 1 submits and the server, correctly by cookie, saves as the Project manager, while tab 1 still shows the Owner and a success toast. A page learns its viewer once: the office loader (`app/routes/_office.tsx`) and GET /api/me in `app/components/Shell.tsx`.

## Scope
- In: `app/shell/session-watch.ts` (the pure `sessionAction` and the `useSessionWatch` hook), mounted in `OfficeLayout` and the old `Shell`; a unit test; an e2e spec on `/pipeline` and `/map`.
- Out: any server change, `app/lib/api.ts`, the phone pages and `/documents/:id`.

## Done when
`npm run typecheck`, `npm test` (unit test of `sessionAction`), `tests/e2e/debug-session-switch.spec.ts` (red before the mounts, green after) and the affected specs pass.
