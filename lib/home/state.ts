// ─────────────────────────────────────────────────────────────────────────────
// What the home page says (U2, docs/cadrage-ux.md UX-R1 to UX-R4)
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// Three answers, from the same facts: does the tool write, and if not, why;
// what is the operator's to do; where does each campaign stand. The site's
// « Sujets » screen says the same of a campaign (./steps.ts): two screens
// cannot contradict each other.

import type { OpenAiOutage } from '@/lib/ai/availability'
import { ordinal } from '@/lib/google/rank'
import type { CampaignKeywords } from '@/lib/keywords/campaign-store'
import { clockLabel, dayLabel, rankLabel, researchState, whenLabel } from '@/lib/keywords/labels'
import { passLabel } from '@/lib/schedule/labels'
import type { Setback } from '@/src/core/domain/gbp/ranking'
import { parisTime, PLANNER_RHYTHM, upcomingPass, type ParisTime } from '@/src/core/domain/keywords/queue'

export interface HomeCampaign extends CampaignKeywords {
  pages: {
    /** Being written right now. */
    writing: number
    planned: number
    /** When the first planned one is due. */
    next: ParisTime | null
  }
}

/** An active site, and what it still lacks for the tool to publish on it and measure it. */
export interface HomeSite {
  id: string
  name: string
  /** Its WordPress password, or its repository and token, are on file. */
  access: boolean
  /** The tool knows how to build a page that looks like the others: always so on WordPress, where the theme does it. */
  described: boolean
  /** Where its figures come from: no account, no property chosen, or a last reading that failed. */
  google: 'missing' | 'unchosen' | 'failing' | 'ok'
  /** Some of its own pages are known. */
  read: boolean
}

/** The Google profile of an active site, and what it asks for (F4). */
export interface HomeProfile {
  siteId: string
  siteName: string
  /** Reviews of three stars or less without an answer, those set aside left out. */
  lowReviews: number
  /** The keywords that lost their place on Google Maps this week. */
  setbacks: Array<Setback & { keyword: string }>
  /** Its post: to be read before it leaves, or stopped until someone looks. */
  post: 'to-read' | 'stopped' | null
}

export interface HomeFacts {
  /** Active sites, by name. */
  sites: HomeSite[]
  /** The others: nothing is written there, and they are in no menu. */
  disabled: Array<{ id: string; name: string }>
  campaigns: HomeCampaign[]
  /** Written pages that wait for an agreement before going online. */
  reviews: Array<{ siteId: string; siteName: string; pages: number }>
  profiles: HomeProfile[]
  /** Clients' keyword requests the tool left to CNX. */
  requests: number
  /** Google wants someone to sign in again. */
  googleStopped: boolean
  outage: OpenAiOutage | null
}

// ─── Words ───────────────────────────────────────────────────────────────────

const number = new Intl.NumberFormat('fr-FR')
const plural = (count: number) => (count > 1 ? 's' : '')
export const counted = (count: number, noun: string, adjective = '') =>
  `${number.format(count)} ${noun}${plural(count)}${adjective && ` ${adjective}${plural(count)}`}`
const quoted = (name: string) => `« ${name} »`
const listed = (names: readonly string[]) => new Intl.ListFormat('fr-FR', { type: 'conjunction' }).format(names.map(quoted))
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)

const NUMBER_WORDS = ['Zéro', 'Une', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf', 'Dix']
const countWord = (count: number) => NUMBER_WORDS[count] ?? number.format(count)

/** « agence IA » et 5 autres mots-clés. */
function keywordsLabel([first, ...others]: readonly string[]): string {
  if (others.length === 0) return quoted(first)
  return `${quoted(first)} et ${others.length === 1 ? 'un autre mot-clé' : `${others.length} autres mots-clés`}`
}

export const isDue = ({ day, minutes }: ParisTime, now: Date) => {
  const today = parisTime(now)
  return day < today.day || (day === today.day && minutes <= today.minutes)
}

/** The scheduler looks for due pages every quarter of an hour: a late one leaves at its next look. */
export const pageTime = (next: ParisTime, now: Date) =>
  isDue(next, now) ? 'dans le quart d’heure' : `${dayLabel(next.day, now)} à ${clockLabel(next.minutes)}`

// ─── One campaign ────────────────────────────────────────────────────────────

export const CAMPAIGN_STEPS = [
  { id: 'offer', label: 'Offre' },
  { id: 'research', label: 'Recherche' },
  { id: 'choice', label: 'Choix' },
  { id: 'writing', label: 'Écriture' },
  { id: 'results', label: 'Résultats' },
] as const

/** Where a campaign is followed: its searches, the operator's choices, its pages to come. */
export const subjectsHref = (siteId: string, campaignId: string) => `/sites/${siteId}/sujets?campagne=${campaignId}`

export type CampaignStepId = (typeof CAMPAIGN_STEPS)[number]['id']

export interface CampaignState {
  step: CampaignStepId
  title: string
  detail: string | null
  /** The operator is awaited, not the tool. */
  yours: boolean
  /** Why nothing is written: ends a sentence that starts with the campaign's name. */
  because: string
}

/** The validated subjects that have no page planned yet. */
export const toPlan = ({ subjects }: Pick<HomeCampaign, 'subjects'>) => subjects.validated - subjects.planned

export function campaignState(campaign: HomeCampaign, now: Date): CampaignState {
  const { active, offerValidated, research, searches, lacking, pages, subjects } = campaign
  const remaining = pages.planned > 0 ? counted(pages.planned, 'page', 'prévue') : null
  const undecided = subjects.proposed > 0 ? `${counted(subjects.proposed, 'sujet')} à décider` : null

  if (pages.writing > 0) {
    const title = pages.writing > 1 ? `${number.format(pages.writing)} pages s’écrivent en ce moment` : 'Une page s’écrit en ce moment'
    return { step: 'writing', title, detail: remaining, yours: false, because: 'écrit une page' }
  }
  if (active && pages.next) {
    return { step: 'writing', title: `Prochaine page ${pageTime(pages.next, now)}`, detail: [remaining, undecided].filter(Boolean).join(', '), yours: false, because: 'a une page prévue' }
  }
  if (undecided) {
    return { step: 'choice', title: 'Attend votre choix', detail: undecided, yours: true, because: 'attend que vous choisissiez ses sujets' }
  }
  if (!offerValidated) {
    return { step: 'offer', title: 'Fiche offre à valider', detail: 'Elle dit ce que vend l’entreprise.', yours: active, because: 'attend sa fiche offre' }
  }

  const state = researchState(campaign, now)
  if (!research || !state) {
    return { step: 'research', title: 'Aucune recherche lancée', detail: null, yours: active, because: 'attend que vous lanciez sa recherche de mots-clés' }
  }
  if (state.running) {
    const awaited = { step: 'research', because: 'attend la fin de sa recherche de mots-clés' } as const
    if (searches.stopped) return { ...awaited, title: 'Recherche arrêtée', detail: 'Google demande de se reconnecter.', yours: true, because: 'attend que vous reconnectiez Google' }
    if (!searches.place?.ready) return { ...awaited, title: state.title, detail: null, yours: false }
    const left = `${number.format(searches.waiting)} recherche${plural(searches.waiting)} sur ${number.format(searches.total)} à faire`
    const unanswered = lacking ? `${number.format(searches.failed)} sans réponse` : null
    return { ...awaited, title: `Sujets prévus ${whenLabel(searches.place.ready, now)}`, detail: [rankLabel(searches.place), left, unanswered].filter(Boolean).join(', '), yours: lacking !== null }
  }
  if (research.status === 'failed') {
    return { step: 'research', title: 'La recherche n’a pas abouti', detail: null, yours: true, because: 'attend que vous relanciez sa recherche de mots-clés' }
  }
  if (toPlan(campaign) > 0) {
    return { step: 'writing', title: 'Écriture à lancer', detail: counted(toPlan(campaign), 'sujet', 'choisi'), yours: true, because: 'attend que vous lanciez l’écriture' }
  }
  if (!active && subjects.planned > 0) {
    return { step: 'writing', title: 'Écriture en pause', detail: `${counted(subjects.planned, 'page')} à écrire à la reprise`, yours: false, because: 'est en pause' }
  }
  const online = subjects.published > 0 ? `${counted(subjects.published, 'page')} en ligne` : null
  return { step: online ? 'results' : 'choice', title: 'Aucun sujet en attente', detail: online, yours: false, because: 'n’a plus de sujet à écrire' }
}

// ─── Does the tool write? (UX-R1) ────────────────────────────────────────────

export interface Headline {
  title: string
  body: string
}

/** Beyond, the page's own list says it better than a sentence. */
const MAX_REASONS = 3

export function headline(campaigns: readonly HomeCampaign[], now: Date): Headline {
  const writing = campaigns.filter(({ pages }) => pages.writing > 0)
  if (writing.length > 0) {
    const count = sum(writing.map(({ pages }) => pages.writing))
    return {
      title: count > 1 ? `${countWord(count)} pages s’écrivent en ce moment` : 'Une page s’écrit en ce moment',
      body: `Pour ${listed(writing.map(({ name }) => name))}.`,
    }
  }

  const active = campaigns.filter((campaign) => campaign.active)
  const [first] = active
    .flatMap(({ name, site, pages: { next } }) => (next ? [{ name, site, next }] : []))
    .sort((a, b) => a.next.day.localeCompare(b.next.day) || a.next.minutes - b.next.minutes)
  if (first) {
    const planned = sum(active.map(({ pages }) => pages.planned))
    return {
      title: `Prochaine page ${pageTime(first.next, now)}`,
      body: `Pour ${quoted(first.name)}, sur ${first.site.name}.${planned > 1 ? ` ${number.format(planned)} pages sont prévues en tout.` : ''}`,
    }
  }
  return { title: 'Aucune page ne s’écrit en ce moment', body: whyNothing(campaigns, active, now) }
}

function whyNothing(campaigns: readonly HomeCampaign[], active: readonly HomeCampaign[], now: Date): string {
  if (campaigns.length === 0) return 'Aucune campagne n’existe encore : c’est elle qui dit ce que vend l’entreprise, et où.'
  const paused = campaigns.length - active.length
  if (active.length === 0) return paused === 1 ? 'Votre campagne est en pause.' : 'Toutes vos campagnes sont en pause.'
  const sentences = active.slice(0, MAX_REASONS).map((campaign) => `${quoted(campaign.name)} ${campaignState(campaign, now).because}.`)
  if (active.length > MAX_REASONS) sentences.push('Les autres sont détaillées plus bas.')
  if (paused > 0) sentences.unshift(`${countWord(paused)} campagne${paused > 1 ? 's sont' : ' est'} en pause.`)
  return sentences.join(' ')
}

// ─── À faire (UX-R2, UX-R4) ──────────────────────────────────────────────────

export interface Todo {
  id: string
  title: string
  body: string
  /** `post`: done on the spot, by calling this address. */
  action: { label: string; href: string } | { label: string; post: string }
}

const OUTAGES: Readonly<Record<OpenAiOutage, { title: string; body: string }>> = {
  no_credit: { title: 'Recharger le crédit OpenAI', body: 'Il est épuisé. Claude trie et écrit à sa place en attendant.' },
  refused_key: { title: 'Remplacer la clé OpenAI', body: 'OpenAI la refuse. Claude trie et écrit à sa place en attendant.' },
  missing_key: { title: 'Saisir une clé OpenAI', body: 'Il n’y en a aucune. Claude trie et écrit à sa place en attendant.' },
}

/**
 * What waits for a gesture of the operator, the most blocking first; nothing
 * that settles by itself. A paused campaign asks for nothing until its first
 * research: from there its owner has chosen to feed it again.
 */
export function todoList(facts: HomeFacts): Todo[] {
  const campaigns = [...facts.campaigns.filter(({ active }) => active), ...facts.campaigns.filter(({ active }) => !active)]
  const todos: Todo[] = []

  if (facts.googleStopped && facts.sites.length > 0) {
    todos.push({
      id: 'google',
      title: 'Reconnecter Google',
      body: 'Google demande de se reconnecter. Recherches de mots-clés, demandes d’indexation et fiches Google sont à l’arrêt.',
      action: { label: 'Voir comment', href: `/sites/${(facts.campaigns[0]?.site ?? facts.sites[0]).id}/resultats?vue=site` },
    })
  }
  todos.push(...facts.sites.filter(({ access }) => !access).flatMap(finishSite))
  todos.push(...campaigns.filter(({ subjects }) => subjects.proposed > 0).map(chooseSubjects))
  todos.push(...searchesToAskAgain(campaigns))
  todos.push(...campaigns.flatMap(prepare))
  if (facts.requests > 0) {
    todos.push({
      id: 'requests',
      title: 'Répondre à vos clients',
      body: `${counted(facts.requests, 'demande')} de mots-clés ${facts.requests > 1 ? 'attendent' : 'attend'} votre décision.`,
      action: { label: 'Voir les demandes', href: '/demandes' },
    })
  }
  todos.push(...facts.reviews.map(({ siteId, siteName, pages }) => ({
    id: `review-${siteId}`,
    title: `Relire les pages de ${siteName}`,
    body: pages > 1 ? `${number.format(pages)} pages sont écrites et attendent votre accord pour être publiées.` : 'Une page est écrite et attend votre accord pour être publiée.',
    action: { label: 'Relire', href: `/sites/${siteId}/pages?etat=a-relire` },
  })))
  todos.push(...facts.profiles.flatMap(watchProfile))
  todos.push(...facts.sites.filter(({ access }) => access).flatMap(finishSite))
  if (facts.outage) todos.push({ id: 'openai', ...OUTAGES[facts.outage], action: { label: 'Ouvrir les paramètres', href: '/parametres' } })
  return todos
}

/** The first thing a site lacks, the most blocking first: one line per site, the next one comes once it is done. */
function finishSite({ id, name, access, described, google, read }: HomeSite): Todo[] {
  const todo = (what: string, title: string, body: string, label: string, address: string): Todo[] =>
    [{ id: `${what}-${id}`, title, body, action: { label, href: `/sites/${id}/${address}` } }]

  if (!access) return todo('access', `Compléter les accès de ${name}`, 'Sans eux, les pages s’écrivent mais aucune ne peut être publiée.', 'Ouvrir les réglages', 'reglages#site')
  if (!described) return todo('model', `Faire analyser ${name}`, 'L’outil n’a pas encore lu comment ses pages sont construites : celles qu’il publierait ne leur ressembleraient pas.', 'Ouvrir les réglages', 'reglages#modele')
  if (google === 'missing') return todo('connect', `Relier ${name} à Google`, 'Sans Google, impossible de savoir ce que ses pages rapportent.', 'Ouvrir les réglages', 'reglages#google')
  if (google === 'unchosen') return todo('property', `Dire à Google quel site suivre pour ${name}`, 'Le compte est relié, mais aucun site n’y est choisi : aucun chiffre n’arrive.', 'Choisir le site', 'google/select')
  if (google === 'failing') return todo('figures', `Rétablir les chiffres de ${name}`, 'La dernière lecture de Google a échoué : affichages et clics ne sont plus à jour.', 'Voir pourquoi', 'reglages#google')
  if (!read) return todo('read', `Faire lire ${name} par l’outil`, 'Il ne connaît aucune de ses pages : il pourrait écrire sur un sujet déjà traité.', 'Ouvrir les réglages', 'reglages#analyse')
  return []
}

/** What a Google profile waits for: its reviews first, everyone reads them; its place last, no gesture changes it at once. */
function watchProfile({ siteId, siteName, lowReviews, setbacks, post }: HomeProfile): Todo[] {
  const todos: Todo[] = []
  if (lowReviews > 0) {
    const several = lowReviews > 1
    todos.push({
      id: `low-reviews-${siteId}`,
      title: `Répondre à ${several ? number.format(lowReviews) : 'un'} avis sur ${siteName}`,
      body: several ? 'Ils ont 3 étoiles ou moins, et aucune réponse. Les prochains clients les liront ainsi.' : 'Il a 3 étoiles ou moins, et aucune réponse. Les prochains clients le liront ainsi.',
      action: { label: several ? 'Voir les avis' : 'Voir l’avis', href: `/sites/${siteId}/resultats?vue=fiche` },
    })
  }
  if (post) {
    todos.push({
      id: `post-${siteId}`,
      ...(post === 'to-read'
        ? { title: `Relire le post de ${siteName}`, body: 'Il est écrit pour sa fiche Google, et ne part pas sans votre accord.' }
        : { title: `Reprendre le post de ${siteName}`, body: 'Il n’est pas parti sur sa fiche Google, et l’outil ne le renverra pas seul.' }),
      action: { label: post === 'to-read' ? 'Relire' : 'Voir pourquoi', href: `/sites/${siteId}/pages?vue=fiche` },
    })
  }
  if (setbacks.length > 0) {
    todos.push({
      id: `maps-${siteId}`,
      title: `Voir qui est passé devant ${siteName}`,
      body: setbacksLabel(setbacks),
      action: { label: 'Voir les places', href: `/sites/${siteId}/resultats?vue=maps` },
    })
  }
  return todos
}

/** The best place lost speaks for the others. */
function setbacksLabel(setbacks: HomeProfile['setbacks']): string {
  const [{ keyword, from, to }, ...others] = [...setbacks].sort((a, b) => a.from - b.from)
  const first = to === null
    ? `Sur Google Maps, ${quoted(keyword)} était à la ${ordinal(from)} place et n’est plus dans la liste.`
    : `Sur Google Maps, ${quoted(keyword)} passe de la ${ordinal(from)} à la ${ordinal(to)} place.`
  if (others.length === 0) return first
  return `${first} ${others.length === 1 ? 'Un autre mot-clé recule aussi.' : `${countWord(others.length)} autres mots-clés reculent aussi.`}`
}

function chooseSubjects({ id, name, site, active, subjects: { proposed }, pages }: HomeCampaign): Todo {
  const consequence = !active
    ? 'La campagne est en pause : rien ne sera publié avant sa reprise.'
    : pages.planned > 0 ? 'Les pages déjà prévues continuent.' : 'Rien ne s’écrit pour cette campagne avant votre choix.'
  return {
    id: `choose-${id}`,
    title: `Choisir les sujets de ${quoted(name)}`,
    body: `${counted(proposed, 'sujet', 'proposé')}. ${consequence}`,
    action: { label: 'Choisir les sujets', href: subjectsHref(site.id, id) },
  }
}

/** Two campaigns may wait for the same search: asked again by the first, it is asked for both. */
export function searchesToAskAgain(campaigns: readonly HomeCampaign[]): Todo[] {
  const covered = new Set<string>()
  return campaigns.flatMap(({ id, name, research, lacking }): Todo[] => {
    if (research?.status === 'failed') {
      return [{
        id: `search-${id}`,
        title: `Relancer la recherche de ${quoted(name)}`,
        body: research.detail ?? 'Elle n’a pas abouti.',
        action: { label: 'Relancer', post: `/api/campaigns/${id}/keywords` },
      }]
    }
    if (!lacking) return []
    const underWay = research?.status === 'searching'
    if (underWay && lacking.run_ids.every((run) => covered.has(run))) return []
    if (underWay) lacking.run_ids.forEach((run) => covered.add(run))

    const keywords = keywordsLabel(lacking.seeds)
    const body = lacking.state === 'late'
      ? `La réponse pour ${keywords} est arrivée après le tri. Relancez pour ajouter ces recherches à la liste.`
      : `Google Ads n’a pas répondu pour ${keywords}. Sans cette réponse, la liste des sujets reste incomplète.`
    return [{
      id: `search-${id}`,
      title: `Compléter la recherche de ${quoted(name)}`,
      body,
      action: { label: 'Relancer', post: `/api/campaigns/${id}/keywords${underWay ? '/retry' : ''}` },
    }]
  })
}

/** What stands between a campaign and its pages, apart from a choice of subjects. */
function prepare(campaign: HomeCampaign): Todo[] {
  const { id, name, site, active, offerValidated, research, pages } = campaign
  if (toPlan(campaign) > 0 && campaign.subjects.planned === 0 && (pages.planned === 0 || !active)) {
    return [{
      id: `plan-${id}`,
      title: `Lancer l’écriture de ${quoted(name)}`,
      body: `${counted(toPlan(campaign), 'sujet', 'choisi')}, sans page prévue.${active ? '' : ' La campagne reprendra en même temps.'}`,
      action: { label: 'Ouvrir les sujets', href: subjectsHref(site.id, id) },
    }]
  }
  if (!active) return []
  if (!offerValidated) {
    return [{
      id: `offer-${id}`,
      title: `Valider la fiche offre de ${quoted(name)}`,
      body: 'Elle dit ce que vend l’entreprise. Sans elle, aucune recherche de mots-clés ne part.',
      action: { label: 'Ouvrir la fiche', href: `/strategy/${id}/offre` },
    }]
  }
  if (research) return []
  return [{
    id: `research-${id}`,
    title: `Lancer la recherche de ${quoted(name)}`,
    body: 'Elle dit ce que les clients cherchent dans Google, et combien ils sont.',
    action: { label: 'Ouvrir les sujets', href: subjectsHref(site.id, id) },
  }]
}

/** What comes next when nothing is to be done. */
export function nextEvent(campaigns: readonly HomeCampaign[], now: Date): string | null {
  const [first] = campaigns
    .flatMap(({ searches: { place, stopped } }) => (place?.ready && !stopped ? [place.ready] : []))
    .sort((a, b) => a.day.localeCompare(b.day) || a.minutes - b.minutes)
  return first ? `Les prochains sujets à choisir sont prévus ${whenLabel(first, now)}.` : null
}

/** When Google Ads is asked next; null when no search waits, or none can go. */
export function nextSearch(campaigns: readonly HomeCampaign[], now: Date): string | null {
  if (!campaigns.some(({ searches }) => searches.waiting > 0 && !searches.stopped)) return null
  return `Prochaine recherche dans Google Ads : ${passLabel(upcomingPass(1, now), now, PLANNER_RHYTHM.lateBy)}`
}

/** The campaigns that write first, then those the operator is awaited for, then by place in the queue. */
export function inOrder(campaigns: readonly HomeCampaign[]): HomeCampaign[] {
  const rank = ({ searches }: HomeCampaign) => searches.place?.rank ?? 0
  return [...campaigns].sort((a, b) => Number(b.active) - Number(a.active) || rank(a) - rank(b) || a.name.localeCompare(b.name, 'fr'))
}
