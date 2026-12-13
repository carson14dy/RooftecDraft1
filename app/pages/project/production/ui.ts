// What the Production page's controls do (A36a-1 screen). React state lives in Production.tsx; the bag (./bag.ts) reads it. Nothing here is a value from the server.
// Part 1 of the screen is read-only: its controls say a fixed notice. The sheets and saves come with the next ticket.

/** What the page's controls do (Production.tsx wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  retry: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
  /** Say a fixed notice (a toast); it writes nothing. */
  notice: (text: string) => void;
}
const noop = () => {};
export const NO_ACTIONS: Actions = { go: noop, retry: noop, menuKey: noop, notice: noop };
