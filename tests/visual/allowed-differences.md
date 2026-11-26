# Allowed differences (the pixel gate)

The regions of a reference picture that the app may draw differently from the pinned design (app plan 1.5). The gate (`tests/visual/gate.spec.ts`) leaves the pixels inside a listed box out of its count, for that case only, and counts every other pixel with zero tolerance.

- **Nothing is listed by default.** Each line needs Carson's dated words. A region waiting for them is not listed here: its reference picture is held back, and it is a line in `docs/plan/open-items.md`.
- **The first line expected** is the data-credit line that A41 writes (question 19, answered 2026-11-17: the live map area on Maps, Canvass and the Dashboard leads card, with the data credits each licence requires shown inside it).
- **Format**, one line per region, under "Lines" below. The box is in CSS pixels of that case's picture (x, y, width, height); the case id is a file name in `tests/visual/goldens/` without `.png`:

  ``- `<case id>` <x>,<y>,<w>,<h>: <what differs and why>. Carson, <YYYY-MM-DD>: "<his words>"``

  The gate refuses a line it cannot read, and a line without Carson's date and words.

## Lines
