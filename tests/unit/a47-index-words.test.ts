// A47 ticket P: the Index's own words read in Español (public/words/*.json, the "app.index-" rows). The sentences the page builds from the restore
// window and the counts are patterns; the walk turns each into Spanish and keeps the numbers.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { makeWords } from "../../app/lib/words";
import { archiveNote, deletedNote, oldLabel } from "../../app/pages/index/values";
import rules from "../../app/words/rules.json";

const read = (f: string) => JSON.parse(readFileSync(`public/words/${f}.json`, "utf8")) as Record<string, string>;
const words = makeWords({ en: read("en"), es: read("es") }, rules as never);

describe("the Index in Español", () => {
  it("turns the sentences the page builds into Spanish, whatever the window and the counts", () => {
    for (const n of [90, 30]) {
      for (const t of [archiveNote(n), deletedNote(n), oldLabel(n)]) {
        const es = words.translate(t, "es");
        expect(es, t).not.toBe(t);
        expect(es.match(/\d+/g)?.filter((x) => x === String(n)).length, es).toBeGreaterThan(0);
      }
    }
    const pairs: Array<[string, string]> = [
      ["2 jobs", "2 trabajos"], ["1 job", "1 trabajo"], ["4 retired jobs", "4 trabajos retirados"], ["3 deleted records", "3 registros eliminados"],
      ["3 of 9 jobs shown", "Mostrando 3 de 9 trabajos"], ["2 of 5 customers match “x”", "2 de 5 clientes coinciden con “x”"],
      ["2 deleted more than 90 days ago", "2 eliminados hace más de 90 días"], ["Nothing on file yet.", "Aún no hay nada archivado."],
      ["Loading retired jobs…", "Cargando trabajos retirados…"], ["Delete the job P-2030", "Eliminar el trabajo P-2030"], ["Rows in the file: 4", "Filas en el archivo: 4"],
    ];
    for (const [en, es] of pairs) expect(words.translate(en, "es"), en).toBe(es);
  });
  it("leaves a name, an address and a P-number as they are", () => {
    for (const t of ["Robin Example", "42 Example Ave", "P-2042"]) expect(words.translate(t, "es")).toBe(t);
  });
});
