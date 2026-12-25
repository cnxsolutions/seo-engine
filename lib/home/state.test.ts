import { describe, expect, it } from 'vitest'
import type { ParisTime } from '@/src/core/domain/keywords/queue'
import { campaignState, headline, inOrder, nextEvent, nextSearch, todoList, type HomeCampaign, type HomeFacts, type HomeSite } from './state'

/** Friday 25 December 2026, 16:00 in Paris. */
const NOW = new Date('2026-12-25T15:00:00Z')
const at = (day: string, hour: number, minute = 0): ParisTime => ({ day, minutes: hour * 60 + minute })

type Overrides = Omit<Partial<HomeCampaign>, 'searches' | 'subjects' | 'pages' | 'research'> & {
  searches?: Partial<HomeCampaign['searches']>
  subjects?: Partial<HomeCampaign['subjects']>
  pages?: Partial<HomeCampaign['pages']>
  research?: Partial<NonNullable<HomeCampaign['research']>> | null
}

const campaign = ({ searches, subjects, pages, research, ...rest }: Overrides = {}): HomeCampaign => ({
  id: 'c1',
  name: 'Toitures',
  site: { id: 's1', name: 'Lambert' },
  active: true,
  offerValidated: true,
  lacking: null,
  ...rest,
  research: research === null ? null : { status: 'built', detail: null, summary: {}, subjects_count: 4, ...research },
  searches: { total: 3, waiting: 0, retrying: 0, failed: 0, place: null, stopped: false, ...searches },
  subjects: { proposed: 0, validated: 0, planned: 0, published: 0, ...subjects },
  pages: { writing: 0, planned: 0, next: null, ...pages },
})
const waiting = (rank: number, ready: ParisTime, extra: Overrides = {}) =>
  campaign({ research: { status: 'searching' }, ...extra, searches: { waiting: 2, place: { rank, ready }, ...extra.searches } })
const site = (overrides: Partial<HomeSite> = {}): HomeSite => ({ id: 's1', name: 'Lambert', access: true, described: true, google: 'ok', read: true, ...overrides })
const facts = (overrides: Partial<HomeFacts> = {}): HomeFacts => ({
  sites: [site()], disabled: [], campaigns: [], reviews: [], requests: 0, googleStopped: false, outage: null, ...overrides,
})
const ids = (overrides: Partial<HomeFacts>) => todoList(facts(overrides)).map(({ id }) => id)

describe('headline (UX-R1)', () => {
  it('says nothing is written when every campaign is paused, even with pages planned', () => {
    const paused = campaign({ active: false, pages: { planned: 8, next: at('2026-12-26', 9) } })
    expect(headline([paused, paused], NOW)).toEqual({ title: 'Aucune page ne s’écrit en ce moment', body: 'Toutes vos campagnes sont en pause.' })
    expect(headline([paused], NOW).body).toBe('Votre campagne est en pause.')
  })

  it('gives the reason of each active campaign', () => {
    const paused = campaign({ active: false })
    expect(headline([campaign({ subjects: { proposed: 4 } }), paused, paused, paused, paused, paused], NOW).body)
      .toBe('Cinq campagnes sont en pause. « Toitures » attend que vous choisissiez ses sujets.')
    expect(headline([waiting(1, at('2026-12-25', 19, 50)), paused], NOW).body)
      .toBe('Une campagne est en pause. « Toitures » attend la fin de sa recherche de mots-clés.')
    expect(headline([campaign({ subjects: { validated: 2 } })], NOW).body).toBe('« Toitures » attend que vous lanciez l’écriture.')
    expect(headline([campaign()], NOW).body).toBe('« Toitures » n’a plus de sujet à écrire.')
    expect(headline([campaign({ research: null })], NOW).body).toContain('attend que vous lanciez sa recherche')
    expect(headline([], NOW).body).toContain('Aucune campagne n’existe encore')
  })

  it('names three campaigns at most', () => {
    const { body } = headline([campaign(), campaign(), campaign(), campaign()], NOW)
    expect(body.match(/« Toitures »/g)).toHaveLength(3)
    expect(body).toContain('Les autres sont détaillées plus bas.')
  })

  it('announces the first page to come among the active campaigns only', () => {
    const later = campaign({ name: 'Façades', pages: { planned: 3, next: at('2026-12-28', 9) } })
    const sooner = campaign({ pages: { planned: 2, next: at('2026-12-26', 8, 30) } })
    const paused = campaign({ active: false, pages: { planned: 9, next: at('2026-12-25', 18) } })
    expect(headline([later, sooner, paused], NOW)).toEqual({ title: 'Prochaine page demain à 8 h 30', body: 'Pour « Toitures », sur Lambert. 5 pages sont prévues en tout.' })
    expect(headline([later], NOW).title).toBe('Prochaine page lundi 28 décembre à 9 h')
  })

  it('does not promise an hour already past: a late page leaves at the next look', () => {
    expect(headline([campaign({ pages: { planned: 1, next: at('2026-12-25', 9) } })], NOW)).toEqual({ title: 'Prochaine page dans le quart d’heure', body: 'Pour « Toitures », sur Lambert.' })
    expect(headline([campaign({ pages: { planned: 1, next: at('2026-12-25', 17) } })], NOW).title).toBe('Prochaine page aujourd’hui à 17 h')
  })

  it('says a page is being written before anything else', () => {
    const writing = campaign({ pages: { writing: 1, planned: 4, next: at('2026-12-26', 9) } })
    expect(headline([writing], NOW)).toEqual({ title: 'Une page s’écrit en ce moment', body: 'Pour « Toitures ».' })
    expect(headline([writing, { ...writing, name: 'Façades' }], NOW)).toEqual({ title: 'Deux pages s’écrivent en ce moment', body: 'Pour « Toitures » et « Façades ».' })
  })
})

describe('campaignState', () => {
  const state = (overrides: Overrides) => campaignState(campaign(overrides), NOW)

  it('follows a campaign from its offer to its results', () => {
    expect(state({ offerValidated: false, research: null })).toMatchObject({ step: 'offer', yours: true })
    expect(state({ research: null })).toMatchObject({ step: 'research', title: 'Aucune recherche lancée', yours: true })
    expect(state({ research: { status: 'building' } })).toMatchObject({ step: 'research', title: 'Classement des mots-clés en cours', yours: false })
    expect(state({ research: { status: 'failed' } })).toMatchObject({ step: 'research', yours: true })
    expect(state({ subjects: { proposed: 1 } })).toMatchObject({ step: 'choice', detail: '1 sujet à décider', yours: true })
    expect(state({ subjects: { validated: 3 } })).toMatchObject({ step: 'writing', title: 'Écriture à lancer', detail: '3 sujets choisis', yours: true })
    expect(state({ active: false, subjects: { validated: 3, planned: 3 } })).toMatchObject({ step: 'writing', title: 'Écriture en pause', detail: '3 pages à écrire à la reprise', yours: false })
    expect(state({ subjects: { validated: 3, planned: 3, proposed: 2 }, pages: { planned: 3, next: at('2026-12-26', 9) } }))
      .toMatchObject({ step: 'writing', title: 'Prochaine page demain à 9 h', detail: '3 pages prévues, 2 sujets à décider', yours: false })
    expect(state({ subjects: { published: 2 } })).toMatchObject({ step: 'results', detail: '2 pages en ligne' })
  })

  it('tells a waiting campaign its date and its place (UX-R3)', () => {
    expect(campaignState(waiting(2, at('2026-12-26', 11, 50)), NOW)).toMatchObject({
      step: 'research', title: 'Sujets prévus demain matin', detail: '2e dans la file, 2 recherches sur 3 à faire', yours: false,
    })
  })

  it('calls the operator for a search without an answer, or a session to open again', () => {
    const lacking = { state: 'unanswered', seeds: ['agence IA'], run_ids: ['r1'] } as const
    expect(campaignState(waiting(1, at('2026-12-25', 19, 50), { lacking: { ...lacking, seeds: ['agence IA'], run_ids: ['r1'] }, searches: { waiting: 1, failed: 1 } }), NOW))
      .toMatchObject({ title: 'Sujets prévus ce soir', detail: '1re dans la file, 1 recherche sur 3 à faire, 1 sans réponse', yours: true })
    expect(campaignState(waiting(1, at('2026-12-25', 19, 50), { searches: { stopped: true } }), NOW)).toMatchObject({ title: 'Recherche arrêtée', yours: true })
  })

  it('does not call the operator for a paused campaign nobody started', () => {
    expect(state({ active: false, research: null }).yours).toBe(false)
  })
})

describe('todoList (UX-R2, UX-R4)', () => {
  it('is empty when nothing waits for the operator', () => {
    expect(ids({})).toEqual([])
    expect(ids({ campaigns: [waiting(1, at('2026-12-25', 19, 50)), campaign({ active: false, research: null, offerValidated: false }), campaign({ subjects: { published: 3 } })] })).toEqual([])
  })

  it('puts what blocks everything first, then the choices, then the rest', () => {
    const all = facts({
      sites: [site(), site({ id: 's2', google: 'missing' }), site({ id: 's3', access: false })],
      googleStopped: true, requests: 2, outage: 'no_credit', reviews: [{ siteId: 's2', siteName: 'Durand', pages: 10 }],
      campaigns: [
        campaign({ id: 'paused', active: false, subjects: { proposed: 14 } }),
        campaign({ id: 'choose', subjects: { proposed: 4 } }),
        campaign({ id: 'failed', research: { status: 'failed', detail: 'Google Ads n’a répondu à aucune des recherches.' } }),
        campaign({ id: 'offer', offerValidated: false, research: null }),
        campaign({ id: 'start', research: null }),
      ],
    })
    expect(todoList(all).map(({ id }) => id)).toEqual(['google', 'access-s3', 'choose-choose', 'choose-paused', 'search-failed', 'offer-offer', 'research-start', 'requests', 'review-s2', 'connect-s2', 'openai'])
    expect(todoList(all).every(({ title, body, action }) => title && body && action.label)).toBe(true)
  })

  it('asks for one thing at a time on a site, the most blocking first', () => {
    const steps: Array<[Partial<HomeSite>, string, string]> = [
      [{ access: false, described: false, google: 'missing', read: false }, 'access-s1', 'reglages#site'],
      [{ described: false, google: 'missing', read: false }, 'model-s1', 'reglages#modele'],
      [{ google: 'missing', read: false }, 'connect-s1', 'reglages#google'],
      [{ google: 'unchosen', read: false }, 'property-s1', 'google/select'],
      [{ google: 'failing', read: false }, 'figures-s1', 'reglages#google'],
      [{ read: false }, 'read-s1', 'reglages#analyse'],
    ]
    for (const [lacks, id, address] of steps) {
      const todos = todoList(facts({ sites: [site(lacks)] }))
      expect(todos.map((todo) => [todo.id, todo.action])).toEqual([[id, { label: expect.any(String), href: `/sites/s1/${address}` }]])
      expect(todos[0].title).toContain('Lambert')
    }
  })

  it('says what a choice changes', () => {
    const body = (overrides: Overrides) => todoList(facts({ campaigns: [campaign({ subjects: { proposed: 4 }, ...overrides })] }))[0].body
    expect(body({})).toBe('4 sujets proposés. Rien ne s’écrit pour cette campagne avant votre choix.')
    expect(body({ pages: { planned: 2, next: at('2026-12-26', 9) } })).toBe('4 sujets proposés. Les pages déjà prévues continuent.')
    expect(body({ active: false })).toBe('4 sujets proposés. La campagne est en pause : rien ne sera publié avant sa reprise.')
  })

  it('asks once for a search two campaigns wait for', () => {
    const lacking = { state: 'unanswered' as const, seeds: ['agence IA', 'chatbot', 'agents IA'], run_ids: ['r1'] }
    const first = waiting(1, at('2026-12-25', 19, 50), { id: 'c1', name: 'IA', lacking })
    const list = todoList(facts({ campaigns: [first, { ...first, id: 'c2' }] }))
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      title: 'Compléter la recherche de « IA »',
      body: 'Google Ads n’a pas répondu pour « agence IA » et 2 autres mots-clés. Sans cette réponse, la liste des sujets reste incomplète.',
      action: { label: 'Relancer', post: '/api/campaigns/c1/keywords/retry' },
    })
    expect(ids({ campaigns: [first, { ...first, id: 'c2', lacking: { ...lacking, run_ids: ['r1', 'r2'] } }] })).toEqual(['search-c1', 'search-c2'])
  })

  it('asks for a new research once the list is made: the answers already there are read back', () => {
    const late = campaign({ lacking: { state: 'late', seeds: ['agence IA', 'chatbot'], run_ids: ['r1'] } })
    expect(todoList(facts({ campaigns: [late] }))[0]).toMatchObject({ body: expect.stringContaining('« agence IA » et un autre mot-clé est arrivée après le tri'), action: { post: '/api/campaigns/c1/keywords' } })
    // Each list is its own: completing one does not complete the other.
    expect(ids({ campaigns: [late, { ...late, id: 'c2' }] })).toEqual(['search-c1', 'search-c2'])
  })

  it('asks to launch the writing only when chosen subjects have no page planned', () => {
    expect(ids({ campaigns: [campaign({ subjects: { validated: 2 } })] })).toEqual(['plan-c1'])
    // The next plan takes them by itself.
    expect(ids({ campaigns: [campaign({ subjects: { validated: 2 }, pages: { planned: 3, next: at('2026-12-26', 9) } })] })).toEqual([])
    const [paused] = todoList(facts({ campaigns: [campaign({ active: false, subjects: { validated: 2 }, pages: { planned: 8, next: at('2026-12-26', 9) } })] }))
    expect(paused).toMatchObject({
      title: 'Lancer l’écriture de « Toitures »',
      body: '2 sujets choisis, sans page prévue. La campagne reprendra en même temps.',
      action: { href: '/sites/s1/sujets?campagne=c1' },
    })
  })
})

describe('what comes next', () => {
  const soon = waiting(1, at('2026-12-26', 11, 50))
  it('dates the next subjects and the next search', () => {
    expect(nextEvent([waiting(2, at('2026-12-27', 8, 50)), soon], NOW)).toBe('Les prochains sujets à choisir sont prévus demain matin.')
    expect(nextSearch([soon], NOW)).toBe('Prochaine recherche dans Google Ads : aujourd’hui vers 19 h 20')
  })

  it('promises nothing when no search waits, or none can go', () => {
    const stopped = waiting(1, at('2026-12-26', 11, 50), { searches: { stopped: true } })
    expect([nextEvent([campaign()], NOW), nextSearch([campaign()], NOW), nextEvent([stopped], NOW), nextSearch([stopped], NOW)]).toEqual([null, null, null, null])
  })

  it('lists the active campaigns first, then by place in the queue', () => {
    const named = (name: string, item: HomeCampaign) => ({ ...item, name })
    const list = [named('C', { ...waiting(2, at('2026-12-27', 9)), active: false }), named('B', { ...soon, active: false }), named('Z', campaign()), named('A', campaign({ active: false }))]
    expect(inOrder(list).map(({ name }) => name)).toEqual(['Z', 'A', 'B', 'C'])
  })
})
