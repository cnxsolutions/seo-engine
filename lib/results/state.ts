// ─────────────────────────────────────────────────────────────────────────────
// What the pages of a site bring, and which one to take up again (U5,
// docs/cadrage-ux.md)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// One verdict and one action per page. The verdict is trackPage's
// (lib/google/tracking.ts) and nobody else's: « Sujets » shows the same. What
// this module adds is what Google KNOWS of the page, because the action depends
// on it: a page that Google cannot open does not need better links.

import { KEYWORD_REVIEW_DAYS, SETTLING_DAYS, type TrackedPage, type TrackingVerdict, type UnexpectedQuery } from '@/lib/google/tracking'
import { counted } from '@/lib/home/state'
import { describeIndexState } from '@/lib/indexing/describe'
import type { PageIndexingRow } from '@/lib/indexing/store'
import { pastDayLabel, rhythmLabel } from '@/lib/schedule/labels'
import { AGENDA } from '@/src/core/domain/schedule/agenda'
import { INDEX_STATE_GROUPS, type IndexState, type IndexStateGroup } from '@/src/core/domain/indexing/status'

/** The figures at the top of the screen cover four whole weeks. */
export const FIGURES_DAYS = 28

export interface ResultsFacts {
  /** Without a Search Console property, nothing of what follows is measured. */
  connection: 'none' | 'no_property' | 'ok'
  /** The last day Google reports on; null when it never reported anything. */
  lastDataDate: string | null
  /** The whole site over its last FIGURES_DAYS days of data. */
  totals: { impressions: number; clicks: number }
  /** The pages the tool put online, followed since that day. */
  pages: TrackedPage[]
  unexpected: UnexpectedQuery[]
  /** What Google knows of these pages, by page. */
  known: ReadonlyMap<string, PageIndexingRow>
  /** Every page of the site, whoever wrote it. */
  states: Record<IndexState, number>
  /** Sent to the site, not visible there yet: Google cannot judge them. */
  notVisible: number
}

// ─── The headline and the figures ────────────────────────────────────────────

export function resultsTitle({ lastDataDate, totals: { impressions, clicks } }: Pick<ResultsFacts, 'lastDataDate' | 'totals'>): string {
  if (!lastDataDate) return 'Google ne mesure encore rien ici'
  if (clicks > 0) return `Google vous a amené ${counted(clicks, 'visite')} en ${FIGURES_DAYS} jours`
  return impressions > 0 ? 'Google montre vos pages, personne ne clique encore' : 'Google ne montre pas encore vos pages'
}

export const countGroup = (states: Record<IndexState, number>, group: IndexStateGroup): number =>
  INDEX_STATE_GROUPS[group].reduce((total, state) => total + states[state], 0)

/** « 9 sur 14 », and what the others are waiting for. */
export function knownPages(states: Record<IndexState, number>): { known: number; total: number; hint: string } {
  const total = Object.values(states).reduce((sum, count) => sum + count, 0)
  const [known, toFix, unchecked] = (['indexed', 'to_fix', 'unchecked'] as const).map((group) => countGroup(states, group))
  const waiting = total - known - toFix - unchecked
  const hint = [
    toFix > 0 ? `${toFix.toLocaleString('fr-FR')} à corriger` : null,
    waiting > 0 ? `${waiting.toLocaleString('fr-FR')} pas encore` : null,
    unchecked > 0 ? `${unchecked.toLocaleString('fr-FR')} à vérifier` : null,
  ].filter(Boolean).join(', ')
  return { known, total, hint: hint || (total > 0 ? 'toutes' : 'aucune page vérifiée') }
}

// ─── One page ────────────────────────────────────────────────────────────────

export type ResultGroup = 'act' | 'wait' | 'good'

export const RESULT_FILTERS = [
  { id: 'toutes', label: 'Toutes', group: null },
  { id: 'a-reprendre', label: 'À reprendre', group: 'act' },
  { id: 'en-attente', label: 'En attente', group: 'wait' },
  { id: 'ca-marche', label: 'Ça marche', group: 'good' },
] as const satisfies ReadonlyArray<{ id: string; label: string; group: ResultGroup | null }>

export type ResultFilter = (typeof RESULT_FILTERS)[number]['id']

/** An unknown filter shows everything: an address typed by hand never opens an empty list. */
export const readResultFilter = (value: string | undefined): ResultFilter => RESULT_FILTERS.find(({ id }) => id === value)?.id ?? 'toutes'

export const resultsHref = (siteId: string, query: Record<string, string | number | undefined> = {}): string => {
  const search = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined ? [] : [[key, String(value)]])))
  return `/sites/${siteId}/resultats${search.size > 0 ? `?${search}` : ''}`
}

export interface PageResult {
  page: TrackedPage
  group: ResultGroup
  /** What Google does with it. */
  sentence: string
  /** The one thing to do, or that nothing needs doing. */
  action: string
  /** What Google knows of it, for whoever opens the line. */
  google: { label: string; facts: string[]; link: string | null } | null
}

type Judged = Pick<PageResult, 'group' | 'sentence' | 'action'> & { rank: number }

const GROUPS: Readonly<Record<TrackingVerdict, ResultGroup>> = {
  striking_distance: 'act',
  low_ctr: 'act',
  keyword_review: 'act',
  brand_only: 'act',
  buried: 'act',
  winning: 'good',
  climbing: 'wait',
  unseen: 'wait',
  too_early: 'wait',
}

/** The order of the list: what nobody can see at all, then what pays off soonest. */
const RANKS: Readonly<Record<TrackingVerdict, number>> = {
  striking_distance: 1, low_ctr: 2, keyword_review: 4, brand_only: 5, buried: 6, winning: 7, climbing: 8, unseen: 9, too_early: 10,
}
const BROKEN_RANK = 0
const NOT_KEPT_RANK = 3
const WAITING = { group: 'wait', rank: RANKS.unseen } as const

/** The pages to take up again first; at equal urgency, the most shown. */
export function pageResults({ pages, known }: Pick<ResultsFacts, 'pages' | 'known'>, now: Date): PageResult[] {
  return pages
    .map((page) => {
      const row = known.get(page.generationId)
      const { rank, ...judged } = judge(page, row, now)
      return { rank, result: { page, ...judged, google: row ? googleFacts(row, now) : null } satisfies PageResult }
    })
    .sort((a, b) => a.rank - b.rank || b.result.page.impressions - a.result.page.impressions || b.result.page.publishedAt.localeCompare(a.result.page.publishedAt))
    .map(({ result }) => result)
}

function judge(page: TrackedPage, row: PageIndexingRow | undefined, now: Date): Judged {
  const { verdict, interpretation: { explanation: sentence, action }, daysLive, impressions } = page
  const own: Judged = { group: GROUPS[verdict], rank: RANKS[verdict], sentence, action }
  const neverShown = verdict === 'unseen' || verdict === 'keyword_review'
  if (!row || row.state === 'unchecked') {
    return neverShown ? { ...WAITING, sentence, action: `Rien à faire : l’outil vérifie ${rhythmLabel(AGENDA.indexCheck)} si Google la connaît.` } : own
  }

  const { problem, action: fix } = describeIndexState(row, now)
  if (INDEX_STATE_GROUPS.to_fix.includes(row.state)) return { group: 'act', rank: BROKEN_RANK, sentence: problem, action: fix }

  const since = `En ligne depuis ${counted(daysLive, 'jour')}`
  if (row.state === 'crawled_not_indexed') {
    return daysLive < SETTLING_DAYS
      ? { ...WAITING, sentence: problem, action: 'Rien à faire avant son premier mois : Google peut encore changer d’avis.' }
      : { group: 'act', rank: NOT_KEPT_RANK, sentence: problem, action: fix }
  }
  if (row.state === 'not_discovered') {
    if (row.index_request_outcome === 'not_offered') return { group: 'act', rank: BROKEN_RANK, sentence: problem, action: fix }
    const unknown = impressions > 0 ? 'Google l’a montrée, mais ne la connaît plus.' : `${since}, Google ne l’a pas encore lue.`
    if (daysLive < KEYWORD_REVIEW_DAYS) return { ...WAITING, sentence: unknown, action: fix }
    const told = row.index_requested_at ? ` L’outil l’a déjà signalée à Google ${pastDayLabel(row.index_requested_at, now)}.` : ''
    return { group: 'act', rank: NOT_KEPT_RANK, sentence: unknown, action: `Faites un lien vers elle depuis une page visitée du site.${told}` }
  }
  if (!neverShown) return own

  const ignored = `${since}. Google la connaît, mais ne l’a montrée sur aucune recherche.`
  return verdict === 'unseen'
    ? { ...own, sentence: ignored, action: `Rien à faire avant ses ${KEYWORD_REVIEW_DAYS} jours. Un lien depuis une page visitée du site peut l’aider.` }
    : { ...own, sentence: ignored, action: 'Son sujet n’amène personne : choisissez-en un autre, sans écrire de deuxième page sur celui-ci.' }
}

/** Dates only: the sentence of the line already says what they mean. */
export function googleFacts(row: PageIndexingRow, now: Date): NonNullable<PageResult['google']> {
  const on = (label: string, day: string | null) => (day ? [`${label} ${pastDayLabel(day, now)}`] : [])
  return {
    label: describeIndexState(row, now).label,
    facts: [
      ...on('dernier passage de Google', row.last_crawl_at),
      ...on('vérifiée par l’outil', row.inspected_at),
      ...on('signalée à Google', row.index_requested_at),
      ...(row.index_request_outcome === 'not_offered' ? ['Google n’accepte pas qu’on la lui signale'] : []),
      ...(row.index_request_outcome === 'failed' ? ['le dernier signalement n’a pas abouti, l’outil réessaie'] : []),
    ],
    link: row.inspection_link,
  }
}

export const filterResults = (results: readonly PageResult[], filter: ResultFilter): PageResult[] => {
  const group = RESULT_FILTERS.find(({ id }) => id === filter)?.group ?? null
  return group ? results.filter((result) => result.group === group) : [...results]
}

export const countResults = (results: readonly PageResult[]): Record<ResultFilter, number> =>
  Object.fromEntries(RESULT_FILTERS.map(({ id }) => [id, filterResults(results, id).length])) as Record<ResultFilter, number>

export const EMPTY_RESULTS: Readonly<Record<ResultFilter, { title: string; body: string }>> = {
  toutes: { title: 'Aucune page à suivre', body: 'Le suivi commence le jour où une page écrite par l’outil est en ligne.' },
  'a-reprendre': { title: 'Aucune page à reprendre', body: 'Google n’a pas encore assez montré vos pages pour en juger, ou elles vont bien.' },
  'en-attente': { title: 'Aucune page en attente', body: 'Chaque page a déjà son verdict.' },
  'ca-marche': { title: 'Aucune page dans les cinq premières places', body: 'Commencez par celles « À reprendre » : les plus proches sont en haut de la liste.' },
}

// ─── The searches nobody aimed at ────────────────────────────────────────────

/** What becomes of a search that shows a page without being its subject. */
export function fateLabel(query: UnexpectedQuery, pageName: (url: string) => string): string {
  const page = query.heldBy ? pageName(query.heldBy.url) : 'une autre page du site'
  switch (query.fate) {
    case 'carried': return `Déjà bien placée par ${page} : la renforcer, pas en écrire une autre.`
    case 'disputed': return `Plusieurs pages du site se la disputent, à garder : ${page}. Pas une page de plus.`
    case 'covered': return `Déjà traitée par ${page}.`
    case 'rare': return 'Trop rare pour l’instant.'
    case 'candidate': return 'Entre dans la prochaine recherche de mots-clés.'
  }
}
