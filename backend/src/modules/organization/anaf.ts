// What ANAF's public register says about an NGO's CUI, checked when the NGO registers in VIC, so the
// super admin validating it sees the official data next to what the NGO typed. RNONG (the Ministry of
// Justice's NGO register) has no public API (Cloudflare and a captcha), so the super admin checks it by hand.
export interface AnafCheck {
  checkedAt: string;
  // false: ANAF has no taxpayer with this CUI
  found: boolean;
  name?: string;
  address?: string;
  county?: string;
  // ANAF's own text, e.g. "INREGISTRAT din data 12.04.2016"
  registrationStatus?: string;
  legalForm?: string;
  // dd.mm.yyyy or yyyy-mm-dd as ANAF sends it; null when not deregistered
  deregisteredOn?: string | null;
  // In ANAF's list of inactive taxpayers
  inactive?: boolean;
}

export type AnafNameMatch = 'match' | 'partial' | 'mismatch';

// Words that say what kind of legal person it is, not which one: "Asociația Casa Bună" is "Casa Bună".
const LEGAL_FORM_WORDS = new Set([
  'asociatia',
  'asociatiei',
  'asociatie',
  'asoc',
  'fundatia',
  'fundatiei',
  'fundatie',
  'fund',
  'federatia',
  'federatiei',
  'federatie',
  'ong',
  'organizatia',
  'organizatie',
  'neguvernamentala',
  'nonguvernamentala',
]);

// Lower case, no diacritics (ș and ş, ț and ţ alike), no punctuation, no legal-form words.
export function normalizeOrganizationName(value: string): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter((word) => word && !LEGAL_FORM_WORDS.has(word))
    .join(' ');
}

// match: the same name once normalized; partial: one holds all the words of the other
// ("Casa Bună" and "Casa Bună Filiala Sânpetru"); mismatch otherwise.
export function matchOrganizationName(
  entered: string,
  official: string,
): AnafNameMatch {
  const a = normalizeOrganizationName(entered);
  const b = normalizeOrganizationName(official);
  if (!a || !b) return 'mismatch';
  if (a === b) return 'match';
  const wordsA = a.split(' ');
  const wordsB = b.split(' ');
  const [shorter, longer] =
    wordsA.length <= wordsB.length ? [wordsA, wordsB] : [wordsB, wordsA];
  return shorter.every((word) => longer.includes(word))
    ? 'partial'
    : 'mismatch';
}

// Registered and not deregistered, and not in the list of inactive taxpayers.
export function isAnafActive(check: AnafCheck): boolean {
  return (
    check.found &&
    !check.deregisteredOn &&
    !check.inactive &&
    !/radiat|radiere/i.test(check.registrationStatus ?? '')
  );
}
