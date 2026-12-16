import type { PdfLine } from "./pdf";
import { lotPerson } from "./sample-culdesac-layout";

/**
 * Sample Court's twelve households (docs/briefs/sample2-court-projects.md, PR A items 2 and 3). Pure: no I/O, no clock. Every name reads as a sample
 * ("<First> Sample", "Sample Mutual Insurance", claim "SAMPLE-CLM-0nn"), every phone is 406-555-01xx and every email is @example.com; no value is a real
 * company, a real person or one of Carson's rates. Round dollar figures are made up and print with "(sample)".
 *
 * The app has no field for a second household member, a contact preference beyond consent, an insurance claim, a shingle line or colour, gutters,
 * concerns or access, so this data is carried in two job files (kind Other) and, on the insurance lots, one Insurance paper: a job file is a
 * table with a project_id, so the project export carries both its row and its bytes (the tool notes are left out of that export).
 */

export type Funding = "retail" | "insurance";
export type ContactChoice = "phone" | "text" | "email";

export interface Household {
  name: string;
  relationship: string;
  /** 406-555-01xx, unique per person across the court (0151 to 0162), or null. */
  phone: string | null;
}

export interface LotProfile {
  household: Household[];
  contact: ContactChoice;
  bestTime: string;
  funding: Funding;
  shingleLine: string;
  colour: string;
  gutters: string;
  ridgeVent: string;
  upgrades: string[];
  budget: string;
  timeline: string;
  deadlines: string;
  concerns: string[];
  access: string;
  parking: string;
}

/** Insurance lots only: every value reads as a sample. */
export interface Claim {
  insurer: string;
  claimNumber: string;
  dateOfLoss: string;
  adjuster: string;
  adjusterPhone: string;
  deductible: string;
}

const SECOND = ["Blake", "Corey", "Dana", "Emery", "Finley", "Gray", "Hollis", "Ira", "Jules", "Kendall", "Logan", "Morgan"] as const;
/** Lot 7 is the main job: Sam Sample and Sasha Sample (406-555-0142 and 0143), as sample 2 first made them. */
const second = (lot: number): Household => (lot === 7 ? { name: "Sasha Sample", relationship: "spouse", phone: "406-555-0143" } : { name: `${SECOND[lot - 1]} Sample`, relationship: lot % 3 === 0 ? "adult child" : "spouse", phone: `406-555-01${String(50 + lot).padStart(2, "0")}` });

const LINES = ["Standard architectural shingle", "Impact-resistant architectural shingle", "Designer architectural shingle"] as const;
const BUDGET = ["$8,000 to $11,000", "$9,000 to $12,000", "$10,000 to $14,000", "$12,000 to $16,000"] as const;
const CONCERNS: ReadonlyArray<readonly string[]> = [
  ["HOA approves colours (sample HOA, no name given)", "a small dog in the yard"],
  ["landscaping along the north wall", "noise in the morning (a baby naps then)"],
  ["a gravel driveway", "kids on the street after school"],
  ["works from home on video calls", "a vegetable garden by the back steps"],
  ["a neighbour's fence close to the east eave", "an older cat that stays inside"],
  ["a fragile stone walkway", "a satellite dish to move and put back"],
  ["a skylight that has leaked before", "the HOA wants notice before the crew arrives"],
  ["a swing set to move", "a dog that barks at strangers"],
  ["early shift work, sleeps until noon", "flower beds along the front"],
  ["a boat parked beside the garage", "a long drive and a steep yard"],
  ["a home daycare, no loud work at nap time", "a quiet street"],
  ["a new lawn, kept off the grass", "a garden hose that must stay on"],
];

/** The household and the wants and needs of one lot. `lot` is 1 to 12. */
export function lotProfile(lot: number): LotProfile {
  const i = lot - 1;
  const insurance = lot === 3 || lot === 6;
  const contact: ContactChoice = (["phone", "text", "email"] as const)[i % 3]!;
  return {
    household: [second(lot)],
    contact,
    bestTime: contact === "email" ? "evenings, by email" : ["weekday mornings", "after 5 pm", "Saturday mornings"][i % 3]!,
    funding: insurance ? "insurance" : "retail",
    shingleLine: LINES[i % 3]!,
    // Lot 6 is asphalt shingles in a terracotta colour (its manifest's roofColour); the app has no colour field, so the wants-and-needs sheet carries it.
    colour: lot === 6 ? "Terracotta" : ["weathered wood", "charcoal", "brown", "light gray"][i % 4]!,
    gutters: ["replace all (sample)", "keep the old gutters", "add gutter guards (sample)"][i % 3]!,
    ridgeVent: i % 2 === 0 ? "add a ridge vent" : "keep the existing vents",
    upgrades: [["ice and water shield at the eaves"], ["a ridge vent", "new pipe boots"], ["upgraded underlayment"], ["a ridge vent", "gutter guards"], ["ice and water shield in the valleys"], []][i % 6]!,
    budget: `${BUDGET[i % 4]!} (sample)`,
    timeline: ["before the first snow", "in spring", "this fall", "within two months", "next summer", "as soon as the insurer says yes"][i % 6]!,
    deadlines: insurance ? "the claim's repair window (sample date, not a real one)" : ["none", "before a family visit in October (sample)", "before the HOA's spring check (sample)"][i % 3]!,
    concerns: [...CONCERNS[i]!],
    access: ["side gate, unlocked on workdays", "front door, a key under the mat (sample)", "call first, a dog inside", "garage code shared on the day (sample)"][i % 4]!,
    parking: ["driveway, two trucks", "street, on the court's curb", "driveway, one truck and a trailer", "street, in front of the mailbox"][i % 4]!,
  };
}

export function lotClaim(lot: number): Claim | null {
  if (lot !== 3 && lot !== 6) return null;
  return {
    insurer: "Sample Mutual Insurance",
    claimNumber: `SAMPLE-CLM-${String(lot).padStart(3, "0")}`,
    dateOfLoss: "2026-07-14",
    adjuster: lot === 3 ? "Pat Sampleadjuster" : "Quinn Sampleadjuster",
    adjusterPhone: lot === 3 ? "406-555-0171" : "406-555-0172",
    deductible: "$1,000 (sample)",
  };
}

const NOTE = "Sample: made up for the practice neighbourhood Sample Court. Not a real customer, company or claim. Nothing here is sent to anyone.";
const row = (k: string, v: string): PdfLine => ({ text: `${k}: ${v}` });
const head = (text: string): PdfLine => ({ text, size: 12, bold: true, gap: 10 });

/** The household sheet: the primary contact (the project's own contact, repeated because a contact is not in the project export) and the household. */
export function customerLines(lot: number, main?: { name: string; phone: string; email: string }): PdfLine[] {
  const p = lotProfile(lot);
  const person = main ?? lotPerson(lot);
  return [
    { text: "Sample: customer and household", size: 16, bold: true },
    { text: NOTE, gap: 6 },
    head("Primary contact"),
    row("Name", person.name),
    row("Phone", person.phone),
    row("Email", person.email),
    row("How they like to be contacted", `${p.contact === "phone" ? "a phone call" : p.contact === "text" ? "a text message" : "an email"}, best ${p.bestTime}`),
    head("Household"),
    ...p.household.map((h) => row(h.name, `${h.relationship}${h.phone ? `, ${h.phone}` : ", no phone given"}`)),
    head("Payer"),
    row("Funding", p.funding === "insurance" ? "insurance claim (see the Insurance paper on this job)" : "retail, the homeowners pay"),
  ];
}

export function wantsLines(lot: number): PdfLine[] {
  const p = lotProfile(lot);
  const c = lotClaim(lot);
  return [
    { text: "Sample: wants and needs", size: 16, bold: true },
    { text: NOTE, gap: 6 },
    head("The roof"),
    row("Shingle line", p.shingleLine),
    row("Colour", p.colour),
    row("Gutters", p.gutters),
    row("Ridge vent", p.ridgeVent),
    row("Upgrades asked about", p.upgrades.length ? p.upgrades.join(", ") : "none"),
    head("Money and time"),
    row("Budget range", p.budget),
    row("Timeline", p.timeline),
    row("Deadlines", p.deadlines),
    row("Insurance or retail", c ? `insurance: ${c.insurer}, claim ${c.claimNumber}, adjuster ${c.adjuster} ${c.adjusterPhone}, deductible ${c.deductible}` : "retail"),
    head("Concerns"),
    ...p.concerns.map((x) => ({ text: `- ${x}` })),
    head("The visit"),
    row("Access", p.access),
    row("Parking", p.parking),
    row("How they like to be contacted", `${p.contact}, best ${p.bestTime}`),
  ];
}

export function claimLines(lot: number): PdfLine[] | null {
  const c = lotClaim(lot);
  if (!c) return null;
  return [
    { text: "Sample: insurance claim", size: 16, bold: true },
    { text: NOTE, gap: 6 },
    row("Insurer", c.insurer),
    row("Claim number", c.claimNumber),
    row("Date of loss", `${c.dateOfLoss} (the sample hail report)`),
    row("Adjuster", `${c.adjuster}, ${c.adjusterPhone}`),
    row("Deductible", c.deductible),
    { text: "No supplement is requested and no payment is recorded: the app has no claim record, so these are the sample's own words.", gap: 6 },
  ];
}
