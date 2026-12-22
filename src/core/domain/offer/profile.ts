// ─────────────────────────────────────────────────────────────────────────────
// La fiche offre d'une campagne (M1, docs/cadrage-mots-cles.md OFF-1)
// ─────────────────────────────────────────────────────────────────────────────
//
// Ce que l'entreprise vend, où, comment, ce qu'elle garantit et prouve, ce
// qu'elle accepte de dire de ses prix, et ce qu'elle ne fait pas. C'est la
// seule source de faits sur l'entreprise que le planificateur et le rédacteur
// reçoivent (R6), avec le Google Business Profile.
//
// Deux entrées non fiables passent par ici : le corps d'une requête et la
// réponse du modèle qui pré-remplit la fiche. Les deux sont ramenées à la même
// forme, bornée : listes sans doublon ni ligne vide, textes coupés à leur
// plafond, services sans nom écartés. Rien ici ne lève : une valeur illisible
// devient vide, et `validationProblems` dit ce qui manque pour valider.

export const PRICING_POLICIES = ['never', 'ranges'] as const
export type PricingPolicy = (typeof PRICING_POLICIES)[number]

export interface OfferService {
  name: string
  description: string
  /** À qui le service s'adresse : « particuliers », « PME du BTP »… */
  audience: string
}

export interface OfferProfileFields {
  services: OfferService[]
  areas: string[]
  /** La façon de travailler, en quelques phrases. */
  approach: string
  guarantees: string[]
  /** Années d'existence, certifications, réalisations : citables telles quelles. */
  proofs: string[]
  pricingPolicy: PricingPolicy
  /** Lues seulement quand `pricingPolicy` vaut 'ranges'. */
  priceRanges: string[]
  /** Ce que l'entreprise ne fait pas, et qu'on pourrait lui prêter à tort. */
  exclusions: string[]
}

/**
 * Plafonds : une fiche se relit en quelques minutes et tient dans un prompt
 * sans l'alourdir. Le formulaire les applique (maxLength), le serveur aussi.
 */
export const OFFER_LIMITS = {
  services: 12,
  lines: 15,
  serviceName: 80,
  serviceDescription: 280,
  serviceAudience: 160,
  line: 200,
  approach: 1200,
} as const

export const EMPTY_OFFER: OfferProfileFields = {
  services: [],
  areas: [],
  approach: '',
  guarantees: [],
  proofs: [],
  pricingPolicy: 'never',
  priceRanges: [],
  exclusions: [],
}

/** Puces et tirets qu'un collage ou un modèle met en tête de ligne. */
const LEADING_BULLET = /^\s*(?:[-*•·–—]|\d+[.)])\s+/

function clean(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, max).trim()
}

/** Texte de plusieurs lignes : les sauts de ligne sont gardés, les espaces resserrés. */
function cleanParagraphs(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)
    .trim()
}

/**
 * Une liste de lignes, depuis un tableau ou un texte d'une entrée par ligne.
 * Sans puce, sans doublon (à la casse près), sans ligne vide, bornée.
 */
export function toOfferLines(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split('\n') : []
  const seen = new Set<string>()
  const lines: string[] = []
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    const line = clean(entry.replace(LEADING_BULLET, ''), OFFER_LIMITS.line)
    const key = line.toLocaleLowerCase('fr')
    if (!line || seen.has(key)) continue
    seen.add(key)
    lines.push(line)
    if (lines.length === OFFER_LIMITS.lines) break
  }
  return lines
}

function toServices(value: unknown): OfferService[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const services: OfferService[] = []
  for (const entry of value) {
    if (entry === null || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const name = clean(record.name, OFFER_LIMITS.serviceName)
    const key = name.toLocaleLowerCase('fr')
    if (!name || seen.has(key)) continue
    seen.add(key)
    services.push({
      name,
      description: clean(record.description, OFFER_LIMITS.serviceDescription),
      audience: clean(record.audience, OFFER_LIMITS.serviceAudience),
    })
    if (services.length === OFFER_LIMITS.services) break
  }
  return services
}

function toPricingPolicy(value: unknown): PricingPolicy {
  return value === 'ranges' ? 'ranges' : 'never'
}

/**
 * Une fiche bornée, depuis n'importe quelle entrée. Les noms de champs sont
 * ceux du domaine (camelCase) ; la ligne de base est lue par `fromOfferRow`.
 */
export function normalizeOfferFields(input: unknown): OfferProfileFields {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { ...EMPTY_OFFER }
  const record = input as Record<string, unknown>
  const pricingPolicy = toPricingPolicy(record.pricingPolicy)
  return {
    services: toServices(record.services),
    areas: toOfferLines(record.areas),
    approach: cleanParagraphs(record.approach, OFFER_LIMITS.approach),
    guarantees: toOfferLines(record.guarantees),
    proofs: toOfferLines(record.proofs),
    pricingPolicy,
    // Des fourchettes sous la politique « jamais » ne seraient lues par rien :
    // les garder ferait croire au formulaire qu'elles comptent.
    priceRanges: pricingPolicy === 'ranges' ? toOfferLines(record.priceRanges) : [],
    exclusions: toOfferLines(record.exclusions),
  }
}

/**
 * Ce qui empêche de valider la fiche, dans les mots de l'écran. Vide = valide.
 *
 * Un brouillon s'enregistre incomplet ; une fiche validée part dans chaque
 * prompt, elle doit donc dire au moins ce que l'entreprise vend.
 */
export function validationProblems(fields: OfferProfileFields): string[] {
  const problems: string[] = []
  if (fields.services.length === 0) {
    problems.push('Indiquez au moins un service : c’est ce que les pages vont présenter.')
  }
  if (fields.pricingPolicy === 'ranges' && fields.priceRanges.length === 0) {
    problems.push('Ajoutez au moins une fourchette de prix, ou choisissez « Ne jamais citer de prix ».')
  }
  return problems
}

/** Vrai quand la fiche ne dit encore rien : le formulaire n'a rien à protéger. */
export function isEmptyOffer(fields: OfferProfileFields): boolean {
  return (
    fields.services.length === 0 &&
    fields.areas.length === 0 &&
    !fields.approach &&
    fields.guarantees.length === 0 &&
    fields.proofs.length === 0 &&
    fields.priceRanges.length === 0 &&
    fields.exclusions.length === 0
  )
}

// ─── La ligne de base ────────────────────────────────────────────────────────

export interface OfferProfileRow {
  campaign_id: string
  services: unknown
  areas: string[] | null
  approach: string | null
  guarantees: string[] | null
  proofs: string[] | null
  pricing_policy: string | null
  price_ranges: string[] | null
  exclusions: string[] | null
  validated_at: string | null
  updated_at: string
}

/** Ce que l'écran reçoit : la fiche, et si elle compte déjà pour la génération. */
export interface OfferProfileDto {
  fields: OfferProfileFields
  validatedAt: string | null
  updatedAt: string
}

/** Relue par le même normaliseur : une ligne écrite à la main reste bornée. */
export function fromOfferRow(row: OfferProfileRow): OfferProfileDto {
  return {
    fields: normalizeOfferFields({
      services: row.services,
      areas: row.areas,
      approach: row.approach,
      guarantees: row.guarantees,
      proofs: row.proofs,
      pricingPolicy: row.pricing_policy,
      priceRanges: row.price_ranges,
      exclusions: row.exclusions,
    }),
    validatedAt: row.validated_at,
    updatedAt: row.updated_at,
  }
}

export function toOfferColumns(fields: OfferProfileFields) {
  return {
    services: fields.services,
    areas: fields.areas,
    approach: fields.approach,
    guarantees: fields.guarantees,
    proofs: fields.proofs,
    pricing_policy: fields.pricingPolicy,
    price_ranges: fields.priceRanges,
    exclusions: fields.exclusions,
  }
}
