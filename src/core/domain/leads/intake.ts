// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — which newly created companies enter the list of prospects
// docs/cadrage-leads.md SRC-2, R1 to R3 (P1)
// ─────────────────────────────────────────────────────────────────────────────
//
// Every company created the day before is read; this decides, company by
// company, which ones are kept, and why the others are not. The reasons are
// counted, not stored: an excluded company leaves nothing in the database
// (collecte minimale), only its share of the day's figures.
//
// The order of the checks is the order of the rules: what the law forbids
// first (R1), then what has no use for a website (R2, R3). A company in partial
// diffusion is counted as such even if it is also a holding — that is the
// reason that would hold whatever else changed.
//
// One R1 exclusion waits for P3: « already a client » needs the company's
// domain, which P1 does not know yet.
//
// The replay of a real day (16/12/2026: 4,660 head offices read) added four
// exclusions to R2, decided on 17/12: head offices (70.10), property rental and
// joint ownership, foreign companies not registered in France, associations.
//
// Pure: no database, no network.

/** A company as the collection reads it from Sirene: its head office and its legal unit. */
export interface CreatedCompany {
  siren: string
  /** The head office (siège). */
  siret: string
  /** Denomination, else usual name or sign of the head office; null when Sirene gives none. */
  name: string | null
  /** INSEE legal category, four digits (« catégorie juridique », niveau III). */
  legalCategory: string
  /** Main activity, as Sirene writes it (`43.22A`); null when not given. */
  activity: string | null
  /** The nomenclature of `activity` (`NAFRev2`, then NAF 2025). */
  activityNomenclature: string | null
  /** `O` diffusible, `P` partial diffusion: the company opposed prospecting (Code de commerce R.123-224). */
  diffusion: string
  /** `A` active, `C` ceased. */
  administrativeState: string
  /** Creation date of the legal unit, `YYYY-MM-DD`. */
  createdOn: string
  address: CompanyAddress
}

export interface CompanyAddress {
  street: string | null
  postalCode: string | null
  city: string | null
  /** INSEE municipality code. */
  cityCode: string | null
}

export type IntakeExclusion =
  | 'diffusion_partielle'
  | 'opposition'
  | 'personne_physique'
  | 'societe_civile'
  | 'patrimoine'
  | 'holding'
  | 'association'
  | 'societe_etrangere'
  | 'secteur_public'
  | 'cessee'
  | 'incomplete'

export type IntakeVerdict = { kept: true } | { kept: false; reason: IntakeExclusion }

export interface IntakeContext {
  /** SIRENs on the opposition list (lib/leads/suppressions.ts), read once for the whole batch. */
  opposedSirens: ReadonlySet<string>
}

/** Every reason, in the order the checks run: the screen lists them in this order. */
export const INTAKE_EXCLUSIONS: readonly IntakeExclusion[] = [
  'diffusion_partielle',
  'opposition',
  'personne_physique',
  'societe_civile',
  'patrimoine',
  'holding',
  'association',
  'societe_etrangere',
  'secteur_public',
  'cessee',
  'incomplete',
]

/**
 * R3 — an individual entrepreneur is a natural person (micro-entrepreneurs
 * included): higher GDPR risk, smaller budget. Excluded in V1 (decision 5).
 */
const NATURAL_PERSON = '1000'

/**
 * R2 — civil companies (65xx): SCI, SCPI, land and farming groups, cost-sharing
 * companies… they hold or share assets rather than sell anything, and have no
 * use for a website. Except the professional ones (sociétés civiles
 * professionnelles, 6561 to 6578 and 6585: lawyers, doctors, surveyors,
 * architects…): they have clients to find, and architects are a priority
 * activity (R2b).
 */
const CIVIL = /^65\d{2}$/
const PROFESSIONAL_CIVIL = /^65(?:6[1-9]|7[0-8]|85)$/

/**
 * R2 — property held rather than a business run, as with an SCI: renting out
 * real estate (68.20, in both nomenclatures) and joint ownership (indivision,
 * 21xx), which is usually natural persons under their own names.
 */
const PROPERTY_ACTIVITY = /^68\.20/
const JOINT_OWNERSHIP = /^21\d{2}$/

/**
 * R2 — holding companies: they own other companies, they sell nothing. Group
 * 64.2 in both nomenclatures Sirene uses: 64.20Z in NAF rév. 2; holdings and
 * financing conduits (64.21, 64.22) in NAF 2025, in force from January 2027
 * with no code shared with the previous one. Plus head offices (70.10): the
 * code most new holdings actually declare — 134 of them on 16/12/2026, against
 * 6 under 64.20Z.
 */
const HOLDING_ACTIVITY = /^(?:64\.2|70\.10)/

/**
 * R2 — associations (92xx): seldom an agency's clients. Except the
 * associations of lawyers (9224, AARPI): a law firm, kept like the
 * professional civil companies.
 */
const ASSOCIATION = /^92\d{2}$/
const LAWYERS_ASSOCIATION = '9224'

/**
 * R2 — foreign companies not registered in France (3220): mostly online
 * sellers that registered for French VAT, with no business here to promote.
 */
const FOREIGN_UNREGISTERED = '3220'

/**
 * R2 — the public sector: legal persons under public law (7xxx) and public
 * bodies under commercial law (4xxx, EPIC and the like), plus public
 * administration as an activity (division 84, in both nomenclatures).
 */
const PUBLIC_LEGAL = /^[47]\d{3}$/
const PUBLIC_ACTIVITY = /^84\./

export function intakeVerdict(company: CreatedCompany, context: IntakeContext): IntakeVerdict {
  // R1: anything but « diffusible » is treated as an opposition to prospecting.
  if (company.diffusion !== 'O') return excluded('diffusion_partielle')
  if (context.opposedSirens.has(company.siren)) return excluded('opposition')

  if (company.legalCategory === NATURAL_PERSON) return excluded('personne_physique')
  if (CIVIL.test(company.legalCategory) && !PROFESSIONAL_CIVIL.test(company.legalCategory)) return excluded('societe_civile')
  if (JOINT_OWNERSHIP.test(company.legalCategory) || (company.activity && PROPERTY_ACTIVITY.test(company.activity))) {
    return excluded('patrimoine')
  }
  if (company.activity && HOLDING_ACTIVITY.test(company.activity)) return excluded('holding')
  if (ASSOCIATION.test(company.legalCategory) && company.legalCategory !== LAWYERS_ASSOCIATION) return excluded('association')
  if (company.legalCategory === FOREIGN_UNREGISTERED) return excluded('societe_etrangere')
  if (PUBLIC_LEGAL.test(company.legalCategory) || (company.activity && PUBLIC_ACTIVITY.test(company.activity))) {
    return excluded('secteur_public')
  }

  if (company.administrativeState !== 'A') return excluded('cessee')
  // Nobody to write to: no number to know it by, no name to address, or no
  // date to time the contact (R6).
  if (!/^\d{9}$/.test(company.siren) || !/^\d{14}$/.test(company.siret)) return excluded('incomplete')
  if (!company.name?.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(company.createdOn)) return excluded('incomplete')

  return { kept: true }
}

export interface IntakeSummary {
  read: number
  kept: number
  excluded: Readonly<Partial<Record<IntakeExclusion, number>>>
}

/** The day's figures: how many were read, kept, and excluded for each reason. */
export function summarizeIntake(verdicts: readonly IntakeVerdict[]): IntakeSummary {
  const excludedCounts: Partial<Record<IntakeExclusion, number>> = {}
  let kept = 0
  for (const verdict of verdicts) {
    if (verdict.kept) kept += 1
    else excludedCounts[verdict.reason] = (excludedCounts[verdict.reason] ?? 0) + 1
  }
  return { read: verdicts.length, kept, excluded: excludedCounts }
}

function excluded(reason: IntakeExclusion): IntakeVerdict {
  return { kept: false, reason }
}
