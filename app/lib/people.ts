// People, companies and teams: the pure rules the server and the shell both read (A13). No import, no I/O.

/** The longest display name of a company or a team: the design's rule ("60 characters is the limit. Nothing past it is kept."). */
export const NAME_MAX = 60;

/** The languages a member can have (W39, W57). English is the default; the Spanish screens arrive with A39a. */
export const LANGUAGES = ["en", "es"] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = "en";

/** The role as the shell words it (the profile button and the header). An Admin (an Owner/Admin who is not the Owner) reads "Admin". */
export const ROLE_LABEL = { owner_admin: "Owner", project_manager: "Project manager", estimator: "Sales", general_contractor: "General contractor", crew: "Crew" } as const;
export type RoleKey = keyof typeof ROLE_LABEL;

/** The design's first team of a new company (the shell template's "Add a company" starts it with this one team). */
export const FIRST_TEAM = "Team 1";

/** What a name check answers: the trimmed name, or the sentence the design shows under the field. */
export type NameCheck = { ok: true; name: string } | { ok: false; message: string };

const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * A company's or a team's display name, as the design's sheet checks it: trimmed, not empty, at most 60 characters.
 * Counted in characters (code points), as the database counts them, not UTF-16 units. The sheet itself stops typing at 60
 * (maxlength, which counts UTF-16 units, so a name of astral characters stops sooner, never later); the server refuses what
 * is longer, and never cuts it.
 */
export function checkName(value: unknown, kind: "company" | "team"): NameCheck {
  if (typeof value !== "string") return { ok: false, message: `Enter a ${kind} name.` };
  const name = value.trim();
  if (!name) return { ok: false, message: `Enter a ${kind} name.` };
  if ([...name].length > NAME_MAX) return { ok: false, message: `A ${kind} name is ${NAME_MAX} characters or fewer.` };
  if (CONTROL.test(name)) return { ok: false, message: `A ${kind} name has letters, digits and ordinary punctuation.` };
  return { ok: true, name };
}

/** The same name in another letter case or with other spaces around it (the design's `same`). */
export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** "Team N · " the sheet offers to start from, for a company that holds `count` teams (the design's draft). */
export function nextTeamDraft(count: number): string {
  return "Team " + (count + 1) + " · ";
}
