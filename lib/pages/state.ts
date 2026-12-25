// ─────────────────────────────────────────────────────────────────────────────
// Every page of a site, from planned to online (U4, docs/cadrage-ux.md)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// One line per PAGE. The database keeps one row per attempt: a page refused,
// written again, refused again is three rows of `generations`, and an attempt
// that broke down before anything was written is a row without even a title.
// The calendar says which attempt is the page; the rows it does not point at
// are kept when they are a page of their own, dropped when they are one of the
// attempts at a page already listed.

import { isDue } from '@/lib/home/state'
import { clockLabel } from '@/lib/keywords/labels'
import { SUBJECT_REPLACED_NOTE_PREFIX } from '@/lib/planning/replacement-subject'
import type { EditorialSlot, GenerationStatus, RefusalKind, SiteType } from '@/lib/types'
import type { IndexState } from '@/src/core/domain/indexing/status'
import { normalizeKeyword } from '@/src/core/domain/keywords/planner'
import { parisTime } from '@/src/core/domain/keywords/queue'
import { readRefusal, refusalSentence, shortPage, type Refusal, type RefusalCause } from './refusal'

export type PageState =
  /** Written, waits for the operator. */
  | 'review'
  | 'writing'
  | 'planned'
  /** Written, goes online by itself. */
  | 'ready'
  /** Sent to the site, visitors do not see it yet. */
  | 'unseen'
  | 'online'
  /** Written and turned down, by the control or by the site. */
  | 'refused'
  /** Never written: the attempt broke down. */
  | 'failed'

export const PAGE_FILTERS = [
  { id: 'toutes', label: 'Toutes', states: null },
  { id: 'a-relire', label: 'À relire', states: ['review'] },
  // Whatever is on its way, down to the page the site has not shown yet: « En ligne » counts pages people can read.
  { id: 'prevues', label: 'Prévues', states: ['writing', 'planned', 'ready', 'unseen'] },
  { id: 'en-ligne', label: 'En ligne', states: ['online'] },
  { id: 'refusees', label: 'Refusées', states: ['refused', 'failed'] },
] as const satisfies ReadonlyArray<{ id: string; label: string; states: readonly PageState[] | null }>

export type PageFilter = (typeof PAGE_FILTERS)[number]['id']

/** An unknown filter shows everything: an address typed by hand never opens an empty list. */
export const readFilter = (value: string | undefined): PageFilter => PAGE_FILTERS.find(({ id }) => id === value)?.id ?? 'toutes'

export const pagesHref = (siteId: string, query: Record<string, string | number | undefined> = {}): string => {
  const search = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined ? [] : [[key, String(value)]])))
  return `/sites/${siteId}/pages${search.size > 0 ? `?${search}` : ''}`
}

// ─── What the database says ──────────────────────────────────────────────────

export interface CampaignFact {
  id: string
  active: boolean
  /** Its pages leave without anyone's agreement. */
  autoPublish: boolean
  /** They stay a draft of the site, where the site has drafts. */
  asDraft: boolean
  /** The hour it writes at. */
  minutes: number
}

/** A day of the calendar that carries a page. */
export interface SlotFact {
  id: string
  campaignId: string
  status: EditorialSlot['status']
  /** `YYYY-MM-DD` */
  day: string
  keyword: string | null
  subjectId: string | null
  /** The attempt it points at. */
  writtenId: string | null
  error: string | null
  plan: { title: string; path: string; outline: string[]; fromClient: boolean } | null
}

/** An attempt at a page. */
export interface WrittenFact {
  id: string
  campaignId: string | null
  status: GenerationStatus
  title: string | null
  slug: string | null
  keyword: string | null
  url: string | null
  createdAt: string
  publishedAt: string | null
  /** Null on the pages that predate the measure: they are online. */
  live: boolean | null
  /** What the site answered when it received it. */
  notes: string[]
  refusalKind: RefusalKind | null
  error: string | null
  /** An old request to rewrite a page of the site: the tool no longer does it, it is never published. */
  rewrite: boolean
  /** Its text is kept: it can be read, and sent. */
  stored: boolean
  indexed: IndexState | null
}

export interface PagesFacts {
  site: { type: SiteType; autoPromote: boolean }
  campaigns: readonly CampaignFact[]
  slots: readonly SlotFact[]
  /** The newest first. */
  written: readonly WrittenFact[]
}

// ─── What the screen shows ───────────────────────────────────────────────────

export type PageGesture =
  /** Online now, with the operator's agreement. */
  | 'publish'
  /** Sent again to the site, the same text. */
  | 'send-again'
  /** Another attempt, on the same search. */
  | 'write-again'
  | 'move'
  | 'cancel'

/** Where a page that leaves arrives: in front of the visitors, or somewhere the site's owner publishes it from. */
export type Landing = 'online' | 'draft' | 'copy'

export interface SitePage {
  /** The day of the calendar when there is one, the attempt otherwise. */
  id: string
  slotId: string | null
  /** The attempt whose text can be read. */
  textId: string | null
  state: PageState
  /** `YYYY-MM-DD`; null while the campaign is paused, its days are to come. */
  day: string | null
  title: string
  keyword: string | null
  path: string | null
  url: string | null
  sentence: string
  outline: string[]
  refusal: Refusal | null
  /** What the operator should know, in full sentences. */
  notes: string[]
  gestures: PageGesture[]
  landing: Landing
}

export const PAGE_BADGES: Readonly<Record<PageState, { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'muted' }>> = {
  review: { label: 'À relire', tone: 'warning' },
  writing: { label: 'En cours', tone: 'info' },
  planned: { label: 'Prévue', tone: 'info' },
  ready: { label: 'Écrite', tone: 'info' },
  unseen: { label: 'Pas visible', tone: 'warning' },
  online: { label: 'En ligne', tone: 'success' },
  refused: { label: 'Refusée', tone: 'danger' },
  failed: { label: 'Non écrite', tone: 'danger' },
}

export function sitePages({ site, campaigns, slots, written }: PagesFacts, now: Date): SitePage[] {
  const campaignOf = new Map(campaigns.map((campaign) => [campaign.id, campaign]))
  const writtenOf = new Map(written.map((attempt) => [attempt.id, attempt]))
  const pointed = new Set<string>()
  const listed = new Set<string>()
  const pages: SitePage[] = []

  const add = (slot: SlotFact | null, attempt: WrittenFact | null) => {
    const campaign = campaignOf.get(slot?.campaignId ?? attempt?.campaignId ?? '') ?? null
    const state = stateOf(slot, attempt, campaign)
    if (!state) return
    keysOf(slot, attempt).forEach((key) => listed.add(key))
    pages.push(describe(state, { slot, attempt, campaign, landing: landingOf(site, campaign) }, now))
  }

  // A day given up is not a page. What was written for it, if anything, still speaks for itself below.
  for (const slot of slots.filter(({ status }) => status !== 'skipped')) {
    const attempt = (slot.writtenId && writtenOf.get(slot.writtenId)) || null
    if (attempt) pointed.add(attempt.id)
    add(slot, attempt)
  }
  const alone = written.filter(({ id }) => !pointed.has(id))
  const turnedDown = ({ status }: WrittenFact) => status === 'rejected' || status === 'failed'
  alone.filter((attempt) => !turnedDown(attempt)).forEach((attempt) => add(null, attempt))
  for (const attempt of alone.filter(turnedDown)) {
    // Without a title nothing was written: there is no page to show, nor anything to do about it.
    if (!attempt.title || keysOf(null, attempt).some((key) => listed.has(key))) continue
    add(null, attempt)
  }
  return inOrder(pages)
}

/** What makes two attempts the same page: the search it answers, or its address, within a campaign. */
function keysOf(slot: SlotFact | null, attempt: WrittenFact | null): string[] {
  const campaign = slot?.campaignId ?? attempt?.campaignId ?? 'sans campagne'
  const keyword = slot?.keyword ?? attempt?.keyword
  return [
    ...(keyword ? [`${campaign} recherche ${normalizeKeyword(keyword)}`] : []),
    ...(attempt?.slug ? [`${campaign} adresse ${attempt.slug.replace(/^\/+|\/+$/g, '')}`] : []),
  ]
}

function stateOf(slot: SlotFact | null, attempt: WrittenFact | null, campaign: CampaignFact | null): PageState | null {
  if (slot?.status === 'planned') {
    // Nobody chose it, and its campaign is paused: resuming the campaign removes it (lib/scheduler/campaign-writing.ts).
    return slot.subjectId || slot.plan?.fromClient || campaign?.active ? 'planned' : null
  }
  if (slot?.status === 'generating') return 'writing'
  switch (attempt?.status) {
    case 'published': return attempt.live === false ? 'unseen' : 'online'
    case 'publishing': return 'ready'
    case 'generated':
      if (attempt.rewrite) return null
      return campaign?.autoPublish ? 'ready' : 'review'
    case 'rejected': return 'refused'
    case 'failed': return attempt.refusalKind ? 'refused' : 'failed'
    // Neither written nor under way: a day of the calendar whose writing never went through.
    default: return slot?.status === 'published' ? 'online' : slot ? 'failed' : null
  }
}

/** The connector decides for the site, the campaign for WordPress; without a campaign, WordPress keeps a draft (app/api/publish/generation). */
function landingOf(site: PagesFacts['site'], campaign: CampaignFact | null): Landing {
  if (site.type === 'nextjs') return site.autoPromote ? 'online' : 'copy'
  return campaign && !campaign.asDraft ? 'online' : 'draft'
}

/** What is known of one page. */
interface Known {
  slot: SlotFact | null
  attempt: WrittenFact | null
  campaign: CampaignFact | null
  landing: Landing
}

function describe(found: PageState, known: Known, now: Date): SitePage {
  const { slot, attempt, landing } = known
  const turnedDown = found === 'refused' || found === 'failed'
  const refusal = turnedDown ? readRefusal(attempt?.error ?? slot?.error ?? null, attempt?.refusalKind ?? null) : null
  // What was recorded wins: a page « refusée » whose writing broke down was never judged, and its sentence says so.
  const state = refusal?.cause === 'breakdown' ? 'failed' : found
  const toCome = state === 'planned' || state === 'writing'
  const gestures = gesturesOf(state, known, refusal)
  return {
    id: slot?.id ?? attempt?.id ?? '',
    slotId: slot?.id ?? null,
    textId: attempt?.stored && !toCome ? attempt.id : null,
    state,
    day: dayOf(state, known),
    title: (toCome ? slot?.plan?.title : attempt?.title) ?? attempt?.title ?? slot?.plan?.title ?? slot?.keyword ?? attempt?.keyword ?? 'Page sans titre',
    keyword: slot?.keyword ?? attempt?.keyword ?? null,
    path: pathOf(toCome, known),
    url: state === 'online' ? attempt?.url ?? null : null,
    sentence: refusal ? refusalSentence(refusal) : sentenceOf(state, known, now),
    outline: toCome ? (slot?.plan?.outline ?? []).map((line) => line.replace(/^H\d\s*:\s*/i, '')) : [],
    refusal,
    notes: notesOf(state, known, refusal, gestures),
    gestures,
    landing,
  }
}

function pathOf(toCome: boolean, { slot, attempt }: Known): string | null {
  if (toCome) return slot?.plan?.path ?? null
  return attempt?.slug ? `/${attempt.slug.replace(/^\/+/, '')}` : null
}

function dayOf(state: PageState, { slot, attempt, campaign }: Known): string | null {
  if (state === 'planned') return campaign?.active ? slot?.day ?? null : null
  const moment = (state === 'online' ? attempt?.publishedAt : null) ?? attempt?.createdAt
  return moment ? parisTime(new Date(moment)).day : slot?.day ?? null
}

const THEN: Readonly<Record<Landing, string>> = {
  online: 'puis mise en ligne toute seule',
  draft: 'puis enregistrée en brouillon sur le site',
  copy: 'puis envoyée sur une copie du site, à mettre en ligne vous-même',
}

const LEAVES: Readonly<Record<Landing, string>> = {
  online: 'Elle part en ligne toute seule, dans le quart d’heure.',
  draft: 'Elle part toute seule sur le site, en brouillon, dans le quart d’heure.',
  copy: 'Elle part toute seule sur une copie du site, dans le quart d’heure.',
}

function sentenceOf(state: PageState, known: Known, now: Date): string {
  const { slot, attempt, campaign, landing } = known
  switch (state) {
    case 'review': return 'Écrite et contrôlée. Elle attend votre accord pour être publiée.'
    case 'writing': return 'Elle s’écrit en ce moment.'
    case 'ready': return `Écrite et contrôlée. ${LEAVES[landing]}`
    case 'unseen': return isDraft(attempt)
      ? 'Enregistrée en brouillon sur le site : les visiteurs ne la voient pas encore.'
      : 'Envoyée au site, mais les visiteurs ne la voient pas encore.'
    case 'planned': {
      if (!campaign?.active) return 'Campagne en pause : elle aura une nouvelle date à la reprise.'
      const when = isDue({ day: slot?.day ?? '', minutes: campaign.minutes }, now) ? 'dans le quart d’heure' : `à ${clockLabel(campaign.minutes)}`
      return `Sera écrite ${when}, ${campaign.autoPublish ? THEN[landing] : 'puis à relire avant sa mise en ligne'}.`
    }
    default: {
      const address = attempt?.url ? shortPage(attempt.url) : pathOf(false, known)
      return [address, attempt?.indexed && KNOWN_TO_GOOGLE[attempt.indexed]].filter(Boolean).join(' · ') || 'En ligne.'
    }
  }
}

/** The note WordPress leaves on a page it keeps for itself (lib/publishing/wordpress/index.ts). */
const isDraft = (attempt: WrittenFact | null) => attempt?.notes.some((note) => /Enregistr[eé]e en « /.test(note)) ?? false

/** Said when it was measured, never guessed. */
const KNOWN_TO_GOOGLE: Readonly<Record<IndexState, string | null>> = {
  unchecked: null,
  indexed: 'connue de Google',
  not_discovered: 'pas encore vue par Google',
  crawled_not_indexed: 'vue par Google, qui ne la montre pas',
  blocked: 'fermée à Google',
  fetch_error: 'Google n’arrive pas à la lire',
  canonical_elsewhere: 'Google montre une autre page à sa place',
}

function notesOf(state: PageState, { slot, attempt, campaign }: Known, refusal: Refusal | null, gestures: readonly PageGesture[]): string[] {
  if (refusal) {
    return [
      ...(refusal.attempts && refusal.attempts > 1 ? [`L’outil l’a écrite ${refusal.attempts} fois avant de s’arrêter.`] : []),
      nextStep(slot, campaign, refusal, gestures),
    ]
  }
  switch (state) {
    case 'planned':
      if (!slot?.error) return []
      if (slot.error.startsWith(SUBJECT_REPLACED_NOTE_PREFIX)) return [slot.error]
      return [`Un premier essai n’a pas abouti : ${reasonOf(slot.error, null)}. L’outil recommence tout seul.`]
    // A page the site turned down on its way out comes back here, with what the site answered.
    case 'review': return attempt?.error ? [`Le dernier envoi n’a pas abouti : ${reasonOf(attempt.error, attempt.refusalKind)}.`] : []
    case 'ready': return attempt?.error ? [`Un premier envoi n’a pas abouti : ${reasonOf(attempt.error, attempt.refusalKind)}. L’outil recommence tout seul.`] : []
    case 'unseen': return [whyUnseen(attempt)]
    case 'online': return attempt?.notes.some((note) => /extension SEO/i.test(note)) ? [NO_SEO_PLUGIN] : []
    default: return []
  }
}

const reasonOf = (error: string, kind: RefusalKind | null) => readRefusal(error, kind).reasons[0].text

/** The scheduler looks at the site's update again at every pass, and puts the page online itself (lib/scheduler/cron.ts). */
function whyUnseen(attempt: WrittenFact | null): string {
  if (isDraft(attempt)) return 'Publiez-la depuis l’administration du site.'
  const says = (words: RegExp) => attempt?.notes.some((note) => words.test(note)) ?? false
  if (says(/est en echec/)) return 'La mise à jour du site échoue chez son hébergeur. Une fois réparée, la page apparaîtra toute seule : il n’y a rien à relancer ici.'
  if (says(/pas rendu son verdict/)) return 'Le site est en train de se mettre à jour. L’outil regarde à chaque passage.'
  return 'Le site ne l’a pas encore prise en compte : c’est à la personne qui gère le site de le mettre à jour.'
}

const NO_SEO_PLUGIN = 'Le site n’a pas d’extension de référencement (Yoast, RankMath ou SEOPress) : le titre et la description écrits pour Google n’ont pas été posés.'

/** What stands in the way outside the tool, and comes first. */
const TO_UNBLOCK: Readonly<Partial<Record<RefusalCause, string>>> = {
  occupied: 'Libérez cette adresse sur le site',
  redirected: 'Retirez cette redirection sur le site',
  credentials: 'Corrigez les identifiants du site dans « Réglages »',
}

/** What becomes of a page turned down: the gesture that unblocks it, or the word that nothing does. */
function nextStep(slot: SlotFact | null, campaign: CampaignFact | null, { cause }: Refusal, gestures: readonly PageGesture[]): string {
  if (cause === 'taken') return 'La réécrire donnerait la même page : choisissez une autre recherche dans « Sujets ».'
  const first = TO_UNBLOCK[cause]
  if (gestures.includes('send-again')) return `${first}, puis renvoyez la page.`
  if (gestures.includes('write-again')) return first ? `${first}, puis faites-la écrire à nouveau.` : 'Vous pouvez la faire écrire à nouveau, sur la même recherche.'
  if (slot?.status !== 'failed') return 'Cette page n’est plus au calendrier. Pour l’écrire, choisissez sa recherche dans « Sujets ».'
  return slot.subjectId
    ? `La campagne est en pause : sa recherche sera reprise au prochain lancement de l’écriture.${first ? ` ${first} avant.` : ''}`
    : 'La campagne est en pause, et cette page date d’avant le choix des sujets : elle ne sera pas reprise.'
}

function gesturesOf(state: PageState, { slot, attempt, campaign }: Known, refusal: Refusal | null): PageGesture[] {
  if (state === 'planned') {
    const fromClient = slot?.plan?.fromClient
    return [...(campaign?.active ? ['move'] as const : []), ...(fromClient ? [] : ['cancel'] as const)]
  }
  if (state === 'review') return attempt?.stored ? ['publish'] : []
  if (!refusal || refusal.cause === 'taken') return []
  // The control's refusal is final: only a page the SITE turned down can be sent again, and only if its text was kept.
  if (refusal.cause in TO_UNBLOCK && attempt?.status === 'failed' && attempt.stored) return ['send-again']
  // Only a day of the calendar that failed goes back to the planner, and only an active campaign writes.
  return slot?.status === 'failed' && campaign?.active ? ['write-again'] : []
}

/** What waits for the operator, then what is under way and to come, the soonest first, then the past, the latest first. */
function inOrder(pages: readonly SitePage[]): SitePage[] {
  const rank = ({ state }: SitePage) => (state === 'review' ? 0 : state === 'writing' ? 1 : state === 'planned' || state === 'ready' ? 2 : 3)
  const far = '9999-12-31'
  return [...pages].sort((a, b) => {
    const group = rank(a)
    if (group !== rank(b)) return group - rank(b)
    const byDay = (a.day ?? far).localeCompare(b.day ?? far)
    return (group === 3 ? -byDay : byDay) || a.title.localeCompare(b.title, 'fr')
  })
}

// ─── Reading the list ────────────────────────────────────────────────────────

export const filterPages = (pages: readonly SitePage[], filter: PageFilter): SitePage[] => {
  const states: readonly PageState[] | null = PAGE_FILTERS.find(({ id }) => id === filter)?.states ?? null
  return pages.filter(({ state }) => !states || states.includes(state))
}

export const countPages = (pages: readonly SitePage[]): Record<PageFilter, number> =>
  Object.fromEntries(PAGE_FILTERS.map(({ id }) => [id, filterPages(pages, id).length])) as Record<PageFilter, number>

/** What an empty filter means, and what fills it. */
export const EMPTY_FILTERS: Readonly<Record<PageFilter, { title: string; body: string }>> = {
  toutes: { title: 'Aucune page pour l’instant', body: 'Choisissez les recherches Google qui méritent une page, puis lancez l’écriture : elles apparaîtront ici avec leur date.' },
  'a-relire': { title: 'Aucune page à relire', body: 'Une page arrive ici quand elle est écrite et que sa campagne attend votre accord avant de publier.' },
  prevues: { title: 'Aucune page prévue', body: 'Rien ne s’écrira sur ce site avant que vous ne lanciez l’écriture depuis « Sujets ».' },
  'en-ligne': { title: 'Aucune page en ligne', body: 'Les pages écrites par l’outil arrivent ici une fois publiées.' },
  refusees: { title: 'Aucune page refusée', body: 'Une page que le contrôle arrête, ou que le site refuse, arrive ici avec sa raison.' },
}
