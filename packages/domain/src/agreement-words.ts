import type { OwnerCheckSource } from "./agreement";
import type { PaperLanguage } from "./document-kinds";
import { formatLongDay } from "./quote-document";

// A33b3: the words the agreement builders (agreement-notice.ts, agreement-contract.ts, agreement-document.ts) put into a paper from code,
// one set per paper language. Pure. The English set is what the builders always printed (the English papers stay byte for byte as they
// were). A Spanish word here has a Spanish source and no new translation is written (docs/changes/2026-12-13-A33b3.md):
//   - the Spanish agreement template (packages/domain/src/document-templates/es/agreement.md and the two notices), or
//   - public/words/es.json (the key's English value is the code's literal, case aside).
// Each Spanish word names its source below. A literal with no Spanish source is NOT here: it prints as it is (English) and is listed in
// docs/changes/2026-12-13-A33b3.md ("English from code with no Spanish source"); tests/unit/a33b3-spanish-papers.test.ts pins that list.

export interface PaperWords {
  /** A value with no source ("unknown is not zero"). */
  readonly notSet: string;
  readonly notRecorded: string;
  /** The storm and insurance answers when nobody has answered. */
  readonly unknown: string;
  /** A33c1: the storm and insurance answers when somebody has answered. */
  readonly yes: string;
  readonly no: string;
  /** An empty list's line under "work not included". */
  readonly noneListed: string;
  readonly ownerCheck: Readonly<Record<OwnerCheckSource, string>>;
  readonly squares: string;
  readonly areaNotMeasured: string;
  /** "pitch 6/12". */
  readonly pitchWord: string;
  readonly year: string;
  readonly years: string;
  /** The contract's lead-in to its work-not-included list, as the template prints it. */
  readonly excludedLead: string;
  /** The contract's carried-over terms heading (the English paper's "Terms"). */
  readonly termsHeading: string;
  /** The template's heading that opens the signatures. */
  readonly signaturesHeading: string;
  /** The footer line's page tail, as the template prints it, which the PDF footer replaces. */
  readonly pageTail: string;
  /** The line the contract shows for an unrecorded ownership check, and what it becomes. */
  readonly ownerUnrecorded: string;
  readonly ownerUnrecordedPrinted: string;
  /** The identity line's email part as it renders with no email. */
  readonly emailPart: RegExp;
  /** The notice's lines that the drafts say do not print when the email is unknown. */
  readonly noticeEmailLine: RegExp;
  readonly noticeEmailSentence: RegExp;
  /** The cancel statement that stays with each signature line (SDCL 37-24-5.3(1)). */
  readonly cancelStatement: RegExp;
  /** The start of the footnote line printed small. */
  readonly pendingNote: string;
  /** What joins the parts of a PDF footer line. */
  readonly join: string;
  /**
   * The notice PDF footer's licence line. Spanish: none (""): the Spanish labels ("Licencia de contratista de la ciudad: ...", from the notice cover) are
   * too long to share one footer line with the agreement footer and the page number, so the licence numbers print on the cover page only,
   * as the Spanish templates have them (docs/changes/2026-12-13-A33b3.md).
   */
  readonly licenceFooter: (cityLicense: string, exciseLicense: string) => string;
  /** The agreement PDF footer: the agreement, the quote version and the hash, then the page number. */
  readonly agreementFooter: (agreementId: string, versionNumber: string, quoteSha256: string) => string;
  readonly pageFooter: (page: number, pages: number) => string;
  /** The PDF's title (document properties). */
  readonly contractTitle: (shortId: string) => string;
  readonly noticeTitle: (shortId: string) => string;
}

const EN: PaperWords = {
  join: " - ",
  notSet: "not set",
  notRecorded: "not recorded",
  unknown: "unknown",
  yes: "yes",
  no: "no",
  noneListed: "None listed.",
  ownerCheck: { county_record: "county record", deed: "deed", owner_statement: "owner's statement" },
  squares: "squares",
  areaNotMeasured: "area not measured",
  pitchWord: "pitch",
  year: "year",
  years: "years",
  excludedLead: "The following is not part of this agreement:",
  termsHeading: "Terms",
  signaturesHeading: "## 19. Signatures",
  pageTail: " · Page n of N",
  ownerUnrecorded: "- Ownership checked: not recorded on not recorded",
  ownerUnrecordedPrinted: "- Ownership checked: not recorded",
  emailPart: /^(Phone .*?) · Email not set$/m,
  noticeEmailLine: /^An electronic notice may be sent to /,
  noticeEmailSentence: /\s*We also accept an email to not set\./g,
  cancelStatement: /^YOU, THE BUYER, MAY CANCEL /,
  pendingNote: "Lines marked pending counsel",
  licenceFooter: (city, excise) => `City license ${city} - State excise license ${excise}`,
  agreementFooter: (id, version, sha) => `Agreement ${id.slice(0, 8)} - quote v${version} - ${sha.slice(0, 12)}`,
  pageFooter: (page, pages) => `page ${page} of ${pages}`,
  contractTitle: (id) => `Agreement ${id} contract`,
  noticeTitle: (id) => `Agreement ${id} notice of cancellation`,
};

// Spanish. Sources: [T] the Spanish agreement template (agreement.md), [N] the Spanish notice templates, [W] public/words/es.json.
const ES: PaperWords = {
  join: " · ",
  notSet: "sin definir", // [T] "Calendario de pagos: sin definir"; [W] "not set"
  notRecorded: "no registrado", // [W] "not recorded"
  unknown: "desconocido", // [T] section 15, 'Una respuesta de "desconocido"'; [W] "unknown"
  yes: "sí", // [W] patterns.yes
  no: "no", // [W] patterns.no
  noneListed: "Ninguno.", // [T] section 3, the same paper's line for an empty list ("Extras. Ninguno.") (assumption, listed)
  ownerCheck: { county_record: "registro del condado", deed: "escritura", owner_statement: "declaración del propietario" }, // [W] "County record", "Deed", "Owner's statement", lower case
  squares: "cuadros", // [T] 'Un "cuadro" son 100 pies cuadrados'; [W] "squares"
  areaNotMeasured: "área sin medir", // [W] "Area not measured"
  pitchWord: "pendiente", // [T] 'La "pendiente" es ...'; [W] "Pitch"
  year: "año", // [W] "Year"
  years: "años", // [W] "{1#} years"
  excludedLead: "Lo siguiente no forma parte de este contrato:", // [T] section 3
  termsHeading: "Condiciones", // [W] "Terms"
  signaturesHeading: "## 19. Firmas", // [T]
  pageTail: " · Página n de N", // [T] footer
  ownerUnrecorded: "- Titularidad verificada: no registrado el no registrado", // [T] section 2 with the two values above
  ownerUnrecordedPrinted: "- Titularidad verificada: no registrado",
  emailPart: /^(Teléfono .*?) · Correo electrónico sin definir$/m, // [T] header
  noticeEmailLine: /^Se puede enviar un aviso electrónico a /, // [N] door-to-door
  noticeEmailSentence: /\s*También aceptamos un correo electrónico a sin definir\./g, // [N] storm cover
  cancelStatement: /^USTED, EL COMPRADOR, PUEDE CANCELAR ESTA TRANSACCIÓN /, // [T] section 19
  pendingNote: "Las líneas marcadas como pendientes de abogado", // [T] footer
  licenceFooter: () => "", // see the interface: the licence numbers stay on the cover page (the [N] cover page's own labels)
  agreementFooter: (id, version, sha) => `Contrato ${id.slice(0, 8)} · Versión ${version} de la cotización · ${sha.slice(0, 12)}`, // [T] footer
  pageFooter: (page, pages) => `Página ${page} de ${pages}`, // [T] footer
  contractTitle: (id) => `Contrato ${id}`, // [T]
  noticeTitle: (id) => `Aviso de cancelación ${id}`, // [N] "AVISO DE CANCELACIÓN"
};

/** The words of a paper language. */
export const paperWords = (language: PaperLanguage): PaperWords => (language === "es" ? ES : EN);

/** The English literals the builders print for an unset or unrecorded value, by the Spanish word that replaces them in a Spanish paper. */
export const unsetText = (text: string, language: PaperLanguage): string => {
  if (language === "en") return text;
  if (text === EN.notSet) return ES.notSet;
  if (text === EN.notRecorded || text === "address not recorded") return ES.notRecorded;
  return text;
};

const MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"] as const;
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

/** "2026-11-07" in the paper's language: "November 7, 2026" or "7 de noviembre de 2026". The English text is formatLongDay's, unchanged. */
export function formatLongDayIn(iso: string, language: PaperLanguage): string {
  const english = formatLongDay(iso); // validates the day and throws on a bad one
  if (language === "en") return english;
  const [year, month, day] = iso.split("-") as [string, string, string];
  return `${Number(day)} de ${MONTHS_ES[Number(month) - 1]!} de ${year}`;
}

/** A day the quote document stored as English long text ("November 7, 2026") in the paper's language; any other text is returned as it is. */
export function storedLongDayIn(text: string, language: PaperLanguage): string {
  if (language === "en") return text;
  const m = /^([A-Z][a-z]+) (\d{1,2}), (\d{4})$/.exec(text);
  const month = m === null ? -1 : MONTHS_EN.indexOf(m[1] as (typeof MONTHS_EN)[number]);
  if (m === null || month < 0) return text;
  return `${Number(m[2])} de ${MONTHS_ES[month]!} de ${m[3]}`;
}
