// A18b (plan 1.4j): the party line and the signature block of every customer document, from the company's four legal values.
// Pure. One value missing makes both read "Not set": a document never prints half an identity, and never "doing business as".

export const NOT_SET = "Not set";

export interface CompanyLegal {
  readonly businessForm: string | null;
  readonly legalName: string | null;
  readonly signerName: string | null;
  readonly signerTitle: string | null;
}

/** The development seed (1.4j): test data, never a fact. The legal name is generated until Carson confirms it. */
export const DEV_LEGAL_SEED: CompanyLegal = { businessForm: "LLC", legalName: "DeYoung Contracting LLC", signerName: "Carson DeYoung", signerTitle: "Member" };

const text = (v: string | null): string | null => (v === null || v.trim() === "" ? null : v.normalize("NFC").trim());

function complete(v: CompanyLegal) {
  const [businessForm, legalName, signerName, signerTitle] = [v.businessForm, v.legalName, v.signerName, v.signerTitle].map(text);
  return businessForm && legalName && signerName && signerTitle ? { legalName, signerName, signerTitle } : null;
}

/** The party: "DeYoung Contracting LLC". */
export const partyLine = (v: CompanyLegal): string => complete(v)?.legalName ?? NOT_SET;

/** The signature: "DeYoung Contracting LLC, by Carson DeYoung, Member". */
export function signatureBlock(v: CompanyLegal): string {
  const c = complete(v);
  return c ? `${c.legalName}, by ${c.signerName}, ${c.signerTitle}` : NOT_SET;
}
