// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the words of the audit's comparison (P9b)
// docs/cadrage-leads.md § P9, rules A5, A6, A8; docs/design.md § 9.7
// ─────────────────────────────────────────────────────────────────────────────
//
// Plain words for a business owner. Each sentence rests on a figure that was read
// that day, and says no more than it: « Google ne l'affiche pas » is never
// « aucun ». Nothing unkind about the first one: public facts, that is all (A8).

import type { AuditPlace, AuditReport, AuditRival, Leader, PhoneTest } from '@/src/core/domain/leads/audit'
import { FIRST_PLACES_CLICKS, VISITORS_PER_CALL, type Customers, type Demand } from '@/src/core/domain/leads/demand'
import { ownReviews, type ComparedRow, type Headline, type RowId, type StepId } from '@/src/core/domain/leads/comparison'
import { frenchDate } from './audit-text'

export const ordinal = (rank: number): string => (rank === 1 ? '1er' : `${rank}e`)
export const decimal = (value: number): string => value.toFixed(1).replace('.', ',')
export const count = (value: number): string => value.toLocaleString('fr-FR')
export const seconds = (ms: number): string => `${decimal(ms / 1000)} s`

// ─── The first card ──────────────────────────────────────────────────────────

const HEADLINES: Readonly<Record<Exclude<Headline, 'site'>, (rank: string) => string>> = {
  hidden: () => 'Votre site est bon. Vos clients ne le trouvent pas.',
  absent: () => 'Vos clients ne vous trouvent pas sur Google Maps.',
  unlisted: () => 'Sur Google Maps, vos clients voient les autres avant vous.',
  first: () => 'Vous êtes le premier sur Google Maps.',
  shown: (rank) => `Vous êtes ${rank} sur Google Maps.`,
  below: (rank) => `Vous arrivez ${rank} sur Google Maps.`,
  unsure: () => 'Voici qui vos clients voient en premier.',
}

export const headlineText = (headline: Exclude<Headline, 'site'>, place: AuditPlace): string => HEADLINES[headline](ordinal(place.rank ?? 0))

export function placeSentence({ query, outcome, rank, resultsRead }: AuditPlace): string {
  const searched = `Nous avons cherché «\u00a0${query}\u00a0» sur Google Maps, comme le ferait un client.`
  switch (outcome) {
    case 'absent':
      return `${searched} Votre entreprise n’est pas dans les ${resultsRead} premiers résultats, et nous n’avons trouvé aucune fiche à votre nom.`
    case 'unranked':
      return `${searched} Votre fiche existe, mais elle n’est pas dans les ${resultsRead} premiers résultats.`
    case 'ranked':
      return rank === 1 ? `${searched} Vous arrivez en tête.` : `${searched} ${passedBy((rank ?? 2) - 1)}`
    case 'unsure':
      return searched
  }
}

const passedBy = (others: number): string => (others === 1 ? 'Une entreprise passe avant vous.' : `${others} entreprises passent avant vous.`)

export type Tone = 'good' | 'warn' | 'bad' | 'neutral'

/** The place in one word; null when nothing can be said of it. */
export function placeVerdict({ outcome, rank, resultsRead }: AuditPlace): { text: string; tone: Tone } | null {
  if (outcome === 'absent') return { text: 'Absent', tone: 'bad' }
  if (outcome === 'unranked') return { text: `Après les ${resultsRead} premiers`, tone: 'bad' }
  if (outcome === 'unsure' || rank === null) return null
  return { text: ordinal(rank), tone: rank <= 3 ? 'good' : 'bad' }
}

// ─── The signs ───────────────────────────────────────────────────────────────

const SIGN_MAX = 40

/** « Alpha - Expert-comptable à Troyes » → « Alpha »: a profile's name is often a slogan. */
export function shortSign(name: string): string {
  const [first] = name.split(/\s+[-–—|:]\s+|,\s/)
  const sign = first.trim() || name.trim()
  return sign.length <= SIGN_MAX ? sign : `${sign.slice(0, SIGN_MAX).replace(/\s+\S*$/, '')}…`
}

/** « lui », by name when it may be shown (A8). */
export const signOf = ({ name }: Pick<Leader, 'name'>): string => (name === null ? RIVAL_TEXT.unnamed : shortSign(name))

export function reviewsText(reviews: number | null, rating: number | null): string {
  if (reviews === 0) return 'aucun avis'
  const known = reviews === null ? null : `${count(reviews)} avis`
  const note = rating === null ? null : decimal(rating)
  if (known && note) return `${known} · ${note}`
  return known ?? (note ? `${note} sur 5` : 'avis non affichés')
}

// ─── The rows ────────────────────────────────────────────────────────────────

const ROWS: Readonly<Record<RowId, { label: string; hint: (report: AuditReport) => string; value: (value: number) => string }>> = {
  // No-break spaces: a lone « » » on its own line reads as a mistake.
  place: { label: 'Place sur Google Maps', hint: ({ place }) => `«\u00a0${place?.query ?? ''}\u00a0»`, value: ordinal },
  reviews: { label: 'Avis Google', hint: () => 'Sur la fiche Google', value: count },
  rating: { label: 'Note moyenne', hint: () => 'Sur 5', value: decimal },
  pages: { label: 'Pages sur le site', hint: () => 'Chacune peut sortir sur Google', value: count },
  display: { label: 'Affichage sur téléphone', hint: () => 'Temps pour voir l’essentiel', value: seconds },
}

export function rowText(row: ComparedRow, report: AuditReport): { label: string; hint: string; own: string; rival: string } {
  const { label, hint, value } = ROWS[row.id]
  return { label, hint: hint(report), own: row.own === null ? missing(row.id, report.place) : value(row.own), rival: value(row.rival) }
}

function missing(id: RowId, place: AuditPlace | null): string {
  if (id !== 'place') return 'Non affiché'
  if (place?.outcome === 'absent') return 'Absent'
  return place?.outcome === 'unranked' ? 'Pas classé' : 'À vérifier'
}

export function reasonText({ id, own, rival }: ComparedRow, { place }: AuditReport): { title: string; detail: string } {
  switch (id) {
    case 'place':
      if (place?.outcome === 'absent') return { title: 'Il est sur la carte.', detail: 'Il a une fiche Google. Nous n’en avons pas trouvé à votre nom.' }
      return {
        title: 'On le voit avant vous.',
        detail: own === null ? `Il arrive ${ordinal(rival)}. Vous n’êtes pas dans les ${place?.resultsRead ?? 0} premiers résultats.` : `Il arrive ${ordinal(rival)}, vous ${ordinal(own)}.`,
      }
    case 'reviews':
      return {
        title: `Il a ${count(rival)} avis.`,
        detail: `${own ? `Vous en avez ${count(own)}.` : 'Vous n’en avez pas encore.'} À prix égal, on appelle plus volontiers celui que d’autres ont déjà noté.`,
      }
    case 'rating':
      return { title: `Il est mieux noté : ${decimal(rival)} contre ${decimal(own ?? 0)}.`, detail: 'Demander un avis à chaque client content fait remonter la note.' }
    case 'pages':
      return {
        title: `Son site a ${count(rival)} pages, le vôtre ${count(own ?? 1)}.`,
        detail: 'Google classe des pages, pas des sites. Avec une page par service, vous pouvez sortir sur plus de recherches.',
      }
    case 'display':
      return { title: `Son site s’affiche plus vite : ${seconds(rival)} contre ${seconds(own ?? 0)}.`, detail: 'Sur un téléphone, une longue attente fait partir des visiteurs.' }
  }
}

// ─── How many customers (A7) ─────────────────────────────────────────────────

const between = (low: number, high: number): string => (low === high ? count(low) : `${count(low)} à ${count(high)}`)

/** « 1 à 15 clients » */
export const customersCount = ({ low, high }: Customers): string => `${between(low, high)} client${high > 1 ? 's' : ''}`
export const customersPeriod = ({ per }: Customers): string => (per === 'month' ? 'par mois' : 'par an')

export type TermId = 'searches' | 'clicks' | 'calls' | 'months'

/** Each term of the sum, so that anyone can do it again. */
export function customersTerms({ low, high }: Demand, { per }: Customers): Array<{ id: TermId; label: string; value: string }> {
  return [
    { id: 'searches', label: 'Recherches par mois sur Google', value: between(low, high) },
    { id: 'clicks', label: 'Clics sur une des trois premières places', value: `${between(FIRST_PLACES_CLICKS.low, FIRST_PLACES_CLICKS.high)} %` },
    { id: 'calls', label: 'Visiteurs qui appellent, notre estimation', value: `1 sur ${VISITORS_PER_CALL}` },
    ...(per === 'year' ? [{ id: 'months' as const, label: 'Mois dans l’année', value: '12' }] : []),
  ]
}

/** The same on one line, for the e-mail. */
export function customersSum({ low, high }: Demand, { per }: Customers): string {
  const year = per === 'year' ? ' × 12 mois' : ''
  return `Calcul : ${between(low, high)} recherches par mois${year} × ${between(FIRST_PLACES_CLICKS.low, FIRST_PLACES_CLICKS.high)} % de clics × 1 appel pour ${VISITORS_PER_CALL} visiteurs. ${CUSTOMERS_TEXT.estimate}`
}

export const CUSTOMERS_TEXT = {
  title: 'Combien de clients peuvent vous appeler',
  verdictLabel: (query: string, period: string) => `Avec une des trois premières places pour «\u00a0${query}\u00a0», ${period}`,
  gain: 'Ce que peut vous amener une des trois premières places sur Google.',
  study: 'Voir l’étude sur les clics',
  estimate: 'Une estimation, pas une promesse.',
  range: 'Google donne les recherches par tranche, d’où l’écart entre les deux chiffres.',
  readOn: (day: string) => `Recherches relevées le ${frenchDate(day)} dans Google Ads.`,
} as const

// ─── Google's test ───────────────────────────────────────────────────────────

export const SCORES: ReadonlyArray<{ key: Exclude<keyof PhoneTest, 'mainContentMs'>; label: string }> = [
  { key: 'speed', label: 'Vitesse' },
  { key: 'accessibility', label: 'Accessibilité' },
  { key: 'quality', label: 'Qualité technique' },
  { key: 'seo', label: 'Bases pour Google' },
]

/** Google's own colours: 90 and above, 50 and above, below. */
export const scoreTone = (score: number | null): Tone => (score === null ? 'neutral' : score >= 90 ? 'good' : score >= 50 ? 'warn' : 'bad')

export function testSentence({ mainContentMs }: PhoneTest, rival: AuditRival | null): string | null {
  if (mainContentMs === null) return null
  const own = `L’essentiel de votre page s’affiche en ${seconds(mainContentMs)}. Google conseille 2,5 s au plus.`
  const theirs = rival?.test?.mainContentMs ?? null
  return theirs === null || !rival ? own : `${own} Pour ${rival.name === null ? 'votre concurrent' : signOf(rival)} : ${seconds(theirs)}.`
}

// ─── What to do first ────────────────────────────────────────────────────────

export const STEP_TEXT: Readonly<Record<StepId, { title: string; detail: string }>> = {
  indexable: { title: 'Laisser Google afficher votre site.', detail: 'Un réglage de votre accueil le lui interdit aujourd’hui.' },
  create_profile: { title: 'Créer votre fiche Google.', detail: 'C’est gratuit. Sans elle, vous ne pouvez pas être sur la carte.' },
  complete_profile: { title: 'Compléter votre fiche Google.', detail: 'Le bon métier, vos horaires, vos services et des photos aident Google à vous montrer.' },
  reviews: { title: 'Demander un avis à vos dix derniers clients.', detail: 'Un lien envoyé par message suffit.' },
  mobile: { title: 'Rendre votre site lisible sur téléphone.', detail: 'Aujourd’hui, il faut zoomer pour lire et pour cliquer.' },
  pages: { title: 'Créer une page par service.', detail: 'Chaque page est une recherche de plus où l’on peut vous trouver.' },
  title: { title: 'Dire votre métier et votre ville dans votre titre.', detail: 'C’est la ligne sur laquelle on clique dans Google.' },
  speed: { title: 'Alléger votre page d’accueil.', detail: 'Google lui donne moins de 50 sur 100 en vitesse, sur téléphone.' },
}

// ─── The rest ────────────────────────────────────────────────────────────────

export const RIVAL_TEXT = {
  eyebrow: 'Votre audit',
  verdictLabel: 'Votre place sur Google Maps',
  leadersTitle: (first: boolean) => (first ? 'Qui vient derrière vous' : 'Qui vos clients voient d’abord'),
  you: 'Vous',
  noRank: '–',
  ownReviews: (place: AuditPlace) => reviewsText(ownReviews(place), place.own?.rating ?? null),
  unnamed: 'Un confrère',
  redoSearch: 'Refaire la recherche sur Google Maps',
  versusTitle: (rival: Leader) => (rival.name === null ? 'Vous face à votre premier concurrent' : `Vous face à ${shortSign(rival.name)}`),
  criterion: 'Critère',
  rival: 'Concurrent',
  rivalSite: 'Voir son site',
  sides: { behind: ' (il a plus)', ahead: ' (vous êtes devant)', even: '', unknown: '' },
  reasonsTitle: 'Pourquoi on l’appelle avant vous',
  testTitle: 'Votre site testé par Google, sur téléphone',
  score: (value: number | null) => (value === null ? 'pas de note' : `${value} sur 100`),
  redoTest: 'Refaire le test sur le site de Google',
  stepsTitle: 'Par quoi commencer',
  readOn: (day: string) => `Relevé le ${frenchDate(day)}.`,
  newTab: ' (s’ouvre dans un nouvel onglet)',
} as const

export const mapsSearchUrl = (query: string): string => `https://www.google.com/maps/search/${encodeURIComponent(query)}?hl=fr`
export const phoneTestUrl = (siteUrl: string): string => `https://pagespeed.web.dev/analysis?${new URLSearchParams({ url: siteUrl, form_factor: 'mobile', hl: 'fr' })}`
