// ─────────────────────────────────────────────────────────────────────────────
// La fiche offre, telle que le planificateur et le rédacteur la lisent (OFF-3)
// ─────────────────────────────────────────────────────────────────────────────
//
// Une fiche VALIDÉE seulement : l'appelant passe `null` pour un brouillon ou une
// fiche absente, et le prompt reste alors exactement ce qu'il était avant M1.
// Annoncer « aucune fiche » changerait les pages des six campagnes le jour du
// déploiement, avant que la moindre fiche soit relue.
//
// Le rédacteur reçoit la fiche entière : c'est sa seule source de faits sur
// l'entreprise (R6), avec le Google Business Profile, et la règle d'intégrité
// factuelle (FACTUAL_INTEGRITY_RULES) l'autorise à citer ce qui y figure — et
// rien d'autre. Le planificateur n'en reçoit que ce qui choisit un sujet : les
// services, les zones, les exclusions.

import type { OfferProfileFields } from '@/src/core/domain/offer/profile'

function serviceLine(service: OfferProfileFields['services'][number]): string {
  const parts = [service.name]
  if (service.description) parts.push(service.description)
  return `- ${parts.join(' : ')}${service.audience ? ` (pour : ${service.audience})` : ''}`
}

function listOrNone(lines: readonly string[]): string {
  return lines.length > 0 ? lines.map((line) => `- ${line}`).join('\n') : '- aucune fournie'
}

function pricingLines(offer: OfferProfileFields): string {
  if (offer.pricingPolicy === 'ranges' && offer.priceRanges.length > 0) {
    return [
      'Prix : seules ces fourchettes peuvent etre citees, telles quelles ; aucun autre prix, tarif ni montant :',
      ...offer.priceRanges.map((range) => `- ${range}`),
    ].join('\n')
  }
  return "Prix : n'en cite JAMAIS aucun (ni prix, ni tarif, ni fourchette, ni « a partir de »). Le prix se dit « sur devis »."
}

/** Le bloc du rédacteur : la fiche entière et les règles qui la rendent seule source. */
export function buildOfferWriterBlock(offer: OfferProfileFields | null): string {
  if (!offer) return ''
  return `
CE QUE L'ENTREPRISE VEND — FICHE OFFRE VALIDEE (seule source de faits sur l'entreprise, avec le Google Business Profile):
Services :
${offer.services.map(serviceLine).join('\n')}
Zones servies :
${listOrNone(offer.areas)}
Facon de travailler :
${offer.approach || '- non precisee'}
Garanties :
${listOrNone(offer.guarantees)}
Preuves (a reprendre telles quelles, sans les arrondir ni les grossir) :
${listOrNone(offer.proofs)}
${pricingLines(offer)}
Ce que l'entreprise ne fait pas :
${listOrNone(offer.exclusions)}
Regles de la fiche :
- Sur l'entreprise, tu n'affirmes QUE ce qui figure dans cette fiche ou dans le Google Business Profile. Une
  garantie, une preuve, une certification, une annee, un delai ou un service absent de la fiche n'existe pas.
- La page sert un service de la fiche : elle conseille le lecteur sur son besoin, puis montre concretement
  comment l'entreprise y repond (sa facon de travailler, ses garanties, ses preuves).
- Ce que l'entreprise ne fait pas n'est jamais presente comme une offre, ni suggere.
- Une zone absente de la liste n'est jamais presentee comme desservie.
`.trimEnd()
}

/** Le bloc du planificateur : ce qui décide d'un sujet, pas les preuves. */
export function buildOfferPlannerBlock(offer: OfferProfileFields | null): string {
  if (!offer) return ''
  return `
Offre de l'entreprise (fiche validee par le proprietaire) :
- Services : ${offer.services.map((service) => (service.audience ? `${service.name} (pour : ${service.audience})` : service.name)).join(' ; ')}
- Zones servies : ${offer.areas.join(', ') || 'non precisees'}
- Ne fait pas : ${offer.exclusions.join(' ; ') || 'rien de precise'}
Chaque brief sert un service de cette liste : une question qu'un client de ce service se pose, ou le service
lui-meme. Jamais un sujet qui detourne le lecteur de l'offre (« alternatives a » un service de la liste, un
autre prestataire conseille a sa place), jamais un sujet de la liste « Ne fait pas ».
`.trimEnd() + '\n'
}
