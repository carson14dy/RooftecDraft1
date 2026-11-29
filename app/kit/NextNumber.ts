// K14, the next P-number (A6): a job's number is P- and a counter the company keeps (P-1001 is the first, plan 2.1).
// Looking at the next number takes nothing; only the sheet that files a job takes it, once, and the counter moves on.
// A number is never used twice. Ported from the shell template's nextP() and its kit-index line, as behaviour only:
// the counter itself is the server's (a per-company counter, A13), so this file is the rule and the words.

/** The first number a company's counter gives (Carson, 2026-11-17). */
export const FIRST_NUMBER = 1001;

/** The P-number for a counter value. */
export function pNumber(n: number): string {
  return "P-" + n;
}

/** The kit index's line for the next number: it says the number and that looking does not take it. */
export function nextLine(next: string): string {
  return next + " is the next number. Taking it is up to the sheet that files a job.";
}

/**
 * A company's counter: `peek()` names the next number and takes nothing; `take()` returns it and moves on, so a number
 * is never given twice. `start` is the value the server holds (FIRST_NUMBER for a new company).
 */
export class NumberCounter {
  private n: number;
  constructor(start: number = FIRST_NUMBER) {
    this.n = Number.isInteger(start) && start >= FIRST_NUMBER ? start : FIRST_NUMBER;
  }
  peek(): string {
    return pNumber(this.n);
  }
  take(): string {
    const p = pNumber(this.n);
    this.n += 1;
    return p;
  }
}

/** The kit index's line for a company whose counter is at `next` (the server's value): "unknown" until it is read, never P-0. */
export function nextNumberLine(next: number | null | undefined): string {
  return typeof next === "number" && Number.isInteger(next) && next >= FIRST_NUMBER ? nextLine(pNumber(next)) : "unknown";
}
