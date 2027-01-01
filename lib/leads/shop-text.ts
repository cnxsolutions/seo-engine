// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the words for an online shop: the page and the e-mail
// docs/cadrage-leads.md § P9f, rules A5, A6, A8, B5, B6, B10, B11 (F2)
// ─────────────────────────────────────────────────────────────────────────────
//
// Every sentence rests on what was read that day, and says no more than it:
// « pas sur la première page », never « absent de Google » (B5); « nous n'avons pas
// trouvé de page », never « vous n'en avez pas » (B9).

import type { AuditCheck, AuditReport, AuditShop, ShopRival } from '@/src/core/domain/leads/audit'
import { resultClicks, type Demand, type Estimate } from '@/src/core/domain/leads/demand'
import { shopBlock, shopGaps, shopReasons, type ShopBlock, type ShopHeadline, type ShopRow, type ShopRowId, type ShopStepId } from '@/src/core/domain/leads/shop-comparison'
import { count, CUSTOMERS_TEXT, customersPeriod, ordinal, seconds, type Tone } from './audit-rival-text'
import { checkText, type CheckText } from './audit-text'

/** No-break spaces: a lone « » » on its own line reads as a mistake. */
const quoted = (query: string): string => `«\u00a0${query}\u00a0»`
const plural = (value: number, word: string): string => `${count(value)} ${word}${value > 1 ? 's' : ''}`

export const googleSearchUrl = (query: string): string => `https://www.google.fr/search?${new URLSearchParams({ q: query, hl: 'fr', gl: 'fr' })}`

// ─── Where it stands ─────────────────────────────────────────────────────────

export function shopHeadlineText(headline: ShopHeadline, { rank, rival }: AuditShop): string {
  switch (headline) {
    case 'closed': return 'Votre boutique demande à Google de ne pas l’afficher.'
    case 'unknown': return 'Google ne montre encore aucune page de votre boutique.'
    case 'others': return rival ? 'Vos clients trouvent d’autres boutiques avant la vôtre.' : 'Vos clients trouvent d’autres sites avant le vôtre.'
    case 'first': return 'Vous êtes premier sur Google.'
    case 'shown': return `Vous êtes ${ordinal(rank ?? 0)} sur Google.`
    case 'below': return `Vous arrivez ${ordinal(rank ?? 0)} sur Google.`
  }
}

const BLOCK_SENTENCES: Readonly<Record<ShopBlock, string>> = {
  closed: 'Un réglage de votre accueil (« noindex ») lui demande de ne pas l’afficher.',
  unknown: 'Nous avons aussi cherché toutes les pages de votre site : Google n’en montre aucune.',
}

export function shopSentence(report: AuditReport, { query, rank }: AuditShop): string {
  const block = shopBlock(report)
  const place = rank === null ? 'Votre boutique n’est pas sur la première page.' : rank === 1 ? 'Vous arrivez en tête.' : `Vous y êtes ${ordinal(rank)}.`
  return [`Nous avons cherché ${quoted(query)} sur Google, comme le ferait un client.`, place, ...(block ? [BLOCK_SENTENCES[block]] : [])].join(' ')
}

export const shopVerdict = ({ rank }: AuditShop): { text: string; tone: Tone } =>
  rank === null ? { text: 'Pas en première page', tone: 'bad' } : { text: ordinal(rank), tone: rank <= 3 ? 'good' : 'bad' }

// ─── Beside the other shop ───────────────────────────────────────────────────

export const shopSign = ({ name }: ShopRival): string => name ?? SHOP_PAGE_TEXT.unnamed

const LABELS: Readonly<Record<ShopRowId, { label: string; hint: string }>> = {
  place: { label: 'Place sur Google', hint: 'Sur la première page' },
  page: { label: 'Page pour ce produit', hint: 'Ce que Google montre' },
  products: { label: 'Produits en ligne', hint: 'Comptés dans le plan du site' },
  pages: { label: 'Pages sur le site', hint: 'Chacune peut sortir sur Google' },
  display: { label: 'Affichage sur téléphone', hint: 'Temps pour voir l’essentiel' },
}

const figure = (id: Exclude<ShopRowId, 'page'>, value: number): string => (id === 'place' ? ordinal(value) : id === 'display' ? seconds(value) : count(value))

export function shopRowText(row: ShopRow): { label: string; hint: string; own: string; rival: string } {
  const texts = LABELS[row.id]
  if (row.id === 'page') return { ...texts, own: row.own ? 'Oui' : 'Pas trouvée', rival: 'Oui' }
  return { ...texts, own: row.own === null ? 'Pas en 1re page' : figure(row.id, row.own), rival: figure(row.id, row.rival) }
}

const moreAddresses = 'Chacune est une recherche de plus où l’on peut le trouver.'

function gapText(row: ShopRow, query: string): { title: string; detail: string } {
  if (row.id === 'page') {
    return { title: 'Il a une page pour ce produit.', detail: `Google montre des pages, pas des sites. Nous n’en avons pas trouvé chez vous pour ${quoted(query)}.` }
  }
  const { own, rival } = row
  switch (row.id) {
    case 'place':
      return { title: 'On le voit avant vous.', detail: `Il arrive ${ordinal(rival)}. ${own === null ? 'Vous n’êtes pas sur la première page.' : `Vous êtes ${ordinal(own)}.`}` }
    case 'products':
      return { title: `Il a ${plural(rival, 'fiche')} de produits en ligne, vous ${count(own ?? 0)}.`, detail: moreAddresses }
    case 'pages':
      return { title: `Son site a ${plural(rival, 'page')}, le vôtre ${count(own ?? 1)}.`, detail: moreAddresses }
    case 'display':
      return { title: `Son site s’affiche plus vite : ${seconds(rival)} contre ${seconds(own ?? 0)}.`, detail: 'Sur un téléphone, une longue attente fait partir des visiteurs.' }
  }
}

/** Why customers find the other one first. */
export function shopGapTexts(report: AuditReport): { title: string; detail: string }[] {
  const { shop } = report
  if (!shop) return []
  const cited = shop.rival && shop.ai === 'cites' ? [{ title: 'Google le cite dans sa réponse.', detail: SHOP_PAGE_TEXT.cited }] : []
  return [...shopGaps(report).map((row) => gapText(row, shop.query)), ...cited]
}

const BLOCKS: Readonly<Record<ShopBlock, { title: string; detail: string }>> = {
  closed: { title: 'Sa boutique demande à Google de ne pas l’afficher.', detail: 'Réglage « noindex » de son accueil.' },
  unknown: { title: 'Google ne montre aucune page de sa boutique.', detail: 'Toutes les pages de son site ont été cherchées.' },
}

/** All an e-mail can say of it, for the operator; nothing when none comes out of it. */
export function shopGrounds(report: AuditReport): { title: string; detail: string }[] {
  if (shopReasons(report) === 0) return []
  const block = shopBlock(report)
  return [...(block ? [BLOCKS[block]] : []), ...shopGapTexts(report)]
}

// ─── The visits (A7) ─────────────────────────────────────────────────────────

const between = (low: string, high: string): string => (low === high ? low : `${low} à ${high}`)
const percent = (value: number): string => String(value).replace('.', ',')

/** « 8 à 360 visites » */
export const visitsCount = ({ low, high }: Estimate): string => `${between(count(low), count(high))} visite${high > 1 ? 's' : ''}`

const searches = ({ low, high }: Demand): string => between(count(low), count(high))
function clicksShare({ ai }: AuditShop): string {
  const { low, high } = resultClicks(ai !== 'none')
  return `${between(percent(low), percent(high))} %`
}

/** Each term of the sum, so that anyone can do it again. */
export function visitsTerms(demand: Demand, shop: AuditShop, { per }: Estimate): { label: string; value: string }[] {
  return [
    { label: 'Recherches par mois sur Google', value: searches(demand) },
    { label: 'Clics sur une des trois premières places', value: clicksShare(shop) },
    ...(per === 'year' ? [{ label: 'Mois dans l’année', value: '12' }] : []),
  ]
}

export const visitsSum = (demand: Demand, shop: AuditShop, { per }: Estimate): string =>
  `Calcul : ${searches(demand)} recherches par mois${per === 'year' ? ' × 12 mois' : ''} × ${clicksShare(shop)} de clics. ${CUSTOMERS_TEXT.estimate}`

// ─── What to do first ────────────────────────────────────────────────────────

export function shopStepText(step: ShopStepId, query: string): { title: string; detail: string } {
  switch (step) {
    case 'open': return { title: 'Laisser Google afficher votre boutique.', detail: 'Le réglage « noindex » est souvent resté depuis la construction du site. Il se retire en une fois.' }
    case 'declare': return { title: 'Déclarer votre boutique à Google.', detail: 'Son outil gratuit, la Search Console, lit le plan de votre site et dit ce qui l’arrête.' }
    case 'create_page': return { title: `Créer une page ${quoted(query)}.`, detail: 'Vous en vendez déjà. Une page à part donne à Google quelque chose à montrer.' }
    case 'complete_page': return { title: `Compléter votre page ${quoted(query)}.`, detail: 'Un texte utile, vos photos, les questions de vos clients et un lien depuis votre accueil.' }
    case 'own_page': return { title: `Donner une vraie page à ${quoted(query)}.`, detail: 'Une page à part, avec un texte utile, vos photos et un lien depuis votre accueil.' }
    case 'mobile': return { title: 'Rendre votre boutique lisible sur téléphone.', detail: 'Aujourd’hui, il faut zoomer pour lire et pour cliquer.' }
    case 'title': return { title: 'Dire ce que vous vendez dans votre titre.', detail: 'C’est la ligne sur laquelle on clique dans Google.' }
    case 'speed': return { title: 'Alléger votre page d’accueil.', detail: 'Au test de Google, elle est lente à s’afficher sur téléphone.' }
  }
}

/** What a check says to a shop, where the usual words speak of a town or of services. */
export function shopCheckText(check: AuditCheck): CheckText {
  const text = checkText(check)
  if (check.verdict === 'ok') return text
  switch (check.id) {
    case 'title': return check.value === 0 ? text : { ...text, detail: 'C’est la ligne sur laquelle on clique dans les résultats. Y ajouter ce que vous vendez aide ceux qui ne vous connaissent pas encore à vous trouver.' }
    case 'content': return { ...text, detail: 'C’est peu pour dire ce que vous vendez, et pourquoi chez vous, à vos visiteurs comme à Google.' }
    case 'pages': return { ...text, detail: 'Google classe des pages, pas des sites. Une page par sorte de produit vous donne une chance de plus à chaque recherche.' }
    default: return text
  }
}

// ─── The page ────────────────────────────────────────────────────────────────

export const SHOP_PAGE_TEXT = {
  verdictLabel: 'Votre place sur Google',
  holdersTitle: (first: boolean) => (first ? 'Qui vient derrière vous' : 'Qui vos clients voient d’abord'),
  unnamed: 'Une autre boutique',
  onPage: 'Page dédiée',
  offPage: 'Pas en 1re page',
  also: (hosts: readonly string[]) => `Aussi sur cette page : ${hosts.join(', ')}.`,
  redoSearch: 'Refaire la recherche sur Google',
  order: 'L’ordre peut changer d’un jour à l’autre.',
  versusTitle: (rival: ShopRival) => (rival.name === null ? 'Vous face à la première boutique comparable' : `Vous face à ${rival.name}`),
  reasonsTitle: 'Pourquoi on le trouve avant vous',
  cited: 'La réponse de son IA, affichée pour cette recherche, renvoie vers son site.',
  visitsTitle: 'Combien de visites vous pouvez gagner',
  visitsLabel: ({ query }: AuditShop, visits: Estimate) => `Avec une des trois premières places pour ${quoted(query)}, ${customersPeriod(visits)}`,
  aiClicks: 'Google affiche ici une réponse de son IA : on clique alors moins sur les résultats, et le calcul en tient compte.',
  testSentence: (own: number, rival: ShopRival | null) => {
    const theirs = rival?.test?.mainContentMs ?? null
    const sentence = `L’essentiel de votre page s’affiche en ${seconds(own)}. Google conseille 2,5 s au plus.`
    return theirs === null || !rival ? sentence : `${sentence} Pour ${rival.name ?? 'l’autre boutique'} : ${seconds(theirs)}.`
  },
} as const

// ─── The e-mail ──────────────────────────────────────────────────────────────

/** What the e-mail opens on, in a few words: its subject and its title. */
export function shopPhrase(report: AuditReport): string | null {
  const block = shopBlock(report)
  if (block === 'closed') return 'votre boutique demande à Google de ne pas l’afficher'
  if (block === 'unknown') return 'Google ne montre aucune page de votre boutique'
  const gap = shopGaps(report).find(({ id }) => id === 'place' || id === 'page' || id === 'display')
  switch (gap?.id) {
    case 'place': return gap.own === null ? 'vous n’êtes pas en première page de Google' : `vous arrivez ${ordinal(gap.own)} sur Google`
    case 'page': return 'un concurrent a une page pour ce produit'
    case 'display': return `la boutique d’un concurrent s’affiche en ${seconds(gap.rival)}, la vôtre en ${seconds(gap.own ?? 0)}`
    default: return null
  }
}

/** Under a place, in the cards: what the shop has online. */
export function shelfText(row: ShopRow | undefined, side: 'own' | 'rival'): string | null {
  if (!row || (row.id !== 'products' && row.id !== 'pages')) return null
  const value = row[side]
  if (value === null) return null
  return row.id === 'products' ? `${plural(value, 'produit')} en ligne` : plural(value, 'page')
}

export const SHOP_EMAIL_TEXT = {
  onGoogle: (query: string) => `${quoted(query)} sur Google`,
  cited: 'La réponse de l’IA de Google renvoie aussi vers lui.',
  gain: 'Ce que peut vous amener une des trois premières places sur Google.',
  reminderIntro: (query: string) => `Nous vous avons écrit la semaine dernière. Voici l’essentiel, pour ${quoted(query)} sur Google.`,
} as const
