// The index page's loading panel (A24): its heading is one constant. The page draws it (app/routes/index.tsx), a unit
// test reads it, and the stack job's "Home page renders" step greps the server's first answer for the same markup
// (.github/workflows/ci.yml); tests/unit/a24-opening.test.ts holds the three together.

/** The words of the loading panel's heading (word file key app.opening-rooftec). */
export const OPENING_HEADING = "Opening Rooftec";

/** The heading as the server writes it, for the stack job's grep. */
export const OPENING_MARKUP = `<h1 class="pg-h1">${OPENING_HEADING}</h1>`;
