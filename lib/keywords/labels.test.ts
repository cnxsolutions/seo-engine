import { describe, expect, it } from 'vitest'
import type { CampaignKeywords, CampaignResearch, SearchProgress, StoredSubject } from './campaign-store'
import { isDecidable, keywordStep, pageUrl, researchState, subjectFacts, unansweredSearches, viewOf, volumeLabel, whenLabel } from './labels'

/** Friday 25 December 2026, 12:40 in Paris. */
const NOW = new Date('2026-12-25T11:40:00Z')
const TOMORROW_EVENING = { day: '2026-12-26', minutes: 19 * 60 + 50 }

const progress = (overrides: Partial<SearchProgress> = {}): SearchProgress =>
  ({ total: 3, waiting: 0, retrying: 0, failed: 0, place: null, stopped: false, ...overrides })

/** fr-FR groups thousands with a narrow no-break space. */
const plain = (text: string) => text.replace(/[\u202f\u00a0]/g, ' ')
const volume = (low: number | null, high: number | null, source: 'google_ads' | 'search_console' | null) =>
  plain(volumeLabel({ volume_low: low, volume_high: high, volume_source: source }))

const board = (status: CampaignResearch['status'], overrides: Partial<CampaignResearch> = {}, searches: Partial<SearchProgress> = {}) =>
  researchState({
    research: { status, detail: null, summary: {}, subjects_count: null, ...overrides } as CampaignResearch,
    searches: progress(searches),
  }, NOW)

describe('volumeLabel', () => {
  it('says how many and who counted them', () => {
    expect(volume(100, 1000, 'google_ads')).toBe('100 à 1 000 recherches par mois en France (Google Ads)')
    expect(volume(320, 320, 'google_ads')).toBe('320 recherches par mois en France (Google Ads)')
    expect(volume(150, 150, 'search_console')).toBe('au moins 150 recherches par mois (Search Console)')
    expect(volume(null, null, null)).toBe('volume inconnu')
  })
})

describe('subjectFacts', () => {
  it('leaves out what is not known', () => {
    const facts = subjectFacts({ volume_low: null, volume_high: null, volume_source: null, intent: 'local', competition: 'unknown' } as StoredSubject)
    expect(facts).toBe('volume inconnu · cherche dans une ville')
  })
})

describe('views', () => {
  it('sorts a subject by what is left to do with it', () => {
    expect(['proposed', 'validated', 'planned', 'published', 'covered', 'discarded'].map((status) => viewOf({ status } as StoredSubject)))
      .toEqual(['proposed', 'validated', 'validated', 'published', 'covered', 'discarded'])
    expect(isDecidable({ status: 'planned' })).toBe(false)
    expect(isDecidable({ status: 'covered' })).toBe(false)
    expect(isDecidable({ status: 'discarded' })).toBe(true)
  })
})

describe('pageUrl', () => {
  it('opens the page of a site typed without « https:// », and never breaks the screen', () => {
    expect(pageUrl('https://x.fr', '/couvreur')).toBe('https://x.fr/couvreur')
    expect(pageUrl('x.fr', '/couvreur')).toBe('https://x.fr/couvreur')
    expect(pageUrl('pas une adresse', '/couvreur')).toBeNull()
    expect(pageUrl(null, '/couvreur')).toBeNull()
  })
})

describe('researchState', () => {
  it('has nothing to say before the first research', () => {
    expect(researchState({ research: null, searches: progress({ total: 0 }) }, NOW)).toBeNull()
  })

  it('says whose turn it is and when the subjects are expected', () => {
    expect(board('searching', {}, { waiting: 2, place: { rank: 2, ready: TOMORROW_EVENING } })).toMatchObject({
      tone: 'info', running: true, title: 'Sujets prévus demain soir, 2e dans la file',
      body: 'Google Ads a répondu à 1 recherche sur 3. L’outil le consulte 6 fois par jour, une recherche à la fois pour toutes les campagnes : la date prévue peut bouger.',
    })
    expect(board('searching', {}, { waiting: 1, place: { rank: 1, ready: { day: '2026-12-25', minutes: 950 } } })?.title).toBe('Sujets prévus cet après-midi, 1re dans la file')
    expect(board('searching', {}, { waiting: 1, place: { rank: 1, ready: null } })?.title).toBe('Dernière recherche en cours dans Google Ads')
  })

  it('says a search without an answer is asked again, and does not count it as done', () => {
    const body = board('searching', {}, { total: 4, waiting: 2, retrying: 1, failed: 1, place: { rank: 1, ready: TOMORROW_EVENING } })?.body
    expect(body).toContain('a répondu à 1 recherche sur 4')
    expect(body).toContain('Une est restée sans réponse : l’outil la redemande une fois.')
    expect(board('searching', {}, { waiting: 3 })?.body).toContain('à aucune recherche')
  })

  it('promises no date while Google waits for someone to sign in', () => {
    const state = board('searching', {}, { waiting: 2, stopped: true, place: { rank: 1, ready: TOMORROW_EVENING } })
    expect(state).toMatchObject({ tone: 'critical', title: expect.stringContaining('se reconnecter') })
    expect(JSON.stringify(state)).not.toContain('demain')
  })

  it('announces the sorting once every search has answered', () => {
    expect(board('searching')).toMatchObject({ running: true, title: expect.stringContaining('classement') })
    expect(board('building')?.running).toBe(true)
  })

  it('gives the reason of a failure and the figures of a success', () => {
    expect(board('failed', { detail: 'Relancez-la.' })).toMatchObject({ tone: 'critical', running: false, body: 'Relancez-la.' })
    const built = board('built', { subjects_count: 38, summary: { found: 1661, studied: 300, discarded: {} } })
    expect(built?.title).toBe('38 sujets trouvés')
    expect(plain(built?.body ?? '')).toBe('1 661 mots-clés trouvés, 300 étudiés.')
    expect(board('built', { subjects_count: 1 })?.title).toBe('1 sujet trouvé')
  })

  it('sends to the discarded list when nothing was kept', () => {
    expect(board('built', { subjects_count: 0, summary: { found: 12, studied: 12, discarded: {} } })).toMatchObject({
      tone: 'info', title: 'Aucun sujet retenu', body: expect.stringContaining('« Écartés »'),
    })
  })
})

describe('whenLabel', () => {
  it.each([
    [{ day: '2026-12-25', minutes: 11 * 60 + 50 }, 'ce matin'],
    [{ day: '2026-12-25', minutes: 13 * 60 + 20 }, 'cet après-midi'],
    [{ day: '2026-12-26', minutes: 8 * 60 + 50 }, 'demain matin'],
    [{ day: '2026-12-27', minutes: 15 * 60 + 50 }, 'dimanche 27 décembre dans l’après-midi'],
    [{ day: '2027-01-01', minutes: 21 * 60 + 50 }, 'vendredi 1 janvier au soir'],
  ])('%o reads « %s »', (time, label) => {
    expect(whenLabel(time, NOW)).toBe(label)
  })
})

describe('unansweredSearches', () => {
  const said = (status: CampaignResearch['status'], failed: number) =>
    unansweredSearches({ research: { status, detail: null, summary: {}, subjects_count: null }, searches: progress({ waiting: 1, failed }) })

  it('says it while the others are awaited; a finished research says it in its own note', () => {
    expect(said('searching', 1)?.title).toBe('Une recherche est restée sans réponse de Google Ads')
    expect(said('searching', 2)?.title).toBe('2 recherches sont restées sans réponse de Google Ads')
    expect(said('searching', 0)).toBeNull()
    expect(said('built', 1)).toBeNull()
  })
})

describe('keywordStep', () => {
  const step = (overrides: Partial<Omit<CampaignKeywords, 'research'>> & { status?: CampaignResearch['status']; detail?: string } = {}) => {
    const { status, detail = null, ...campaign } = overrides
    return keywordStep({
      offerValidated: true,
      research: status ? { status, detail, summary: {}, subjects_count: null } : null,
      searches: progress(),
      subjects: { proposed: 0, validated: 0, planned: 0, published: 0 },
      ...campaign,
    }, NOW)
  }

  it('asks for the offer sheet, then the research, before anything else', () => {
    expect(step({ offerValidated: false })).toMatchObject({ yours: true, action: { screen: 'offre' } })
    expect(step()).toMatchObject({ yours: true, title: 'Aucune recherche lancée', action: { label: 'Lancer la recherche', screen: 'mots-cles' } })
  })

  it('waits for the research without calling the operator', () => {
    expect(step({ status: 'searching', searches: progress({ waiting: 1, place: { rank: 2, ready: TOMORROW_EVENING } }) }))
      .toMatchObject({ yours: false, title: 'Sujets prévus demain soir, 2e dans la file' })
  })

  it('calls the operator for a search given up, and for a session to open again', () => {
    expect(step({ status: 'searching', searches: progress({ waiting: 1, failed: 1, place: { rank: 1, ready: TOMORROW_EVENING } }) })).toMatchObject({
      yours: true, title: 'Une recherche est restée sans réponse de Google Ads', body: expect.stringContaining('Sujets prévus demain soir'), action: { label: 'Voir et relancer' },
    })
    expect(step({ status: 'searching', searches: progress({ waiting: 1, stopped: true }) })).toMatchObject({ yours: true, body: expect.stringContaining('Reprenez') })
  })

  it('puts the subjects to decide first, even while a new research runs', () => {
    const subjects = { proposed: 1, validated: 4, planned: 0, published: 0 }
    expect(step({ status: 'built', subjects })).toMatchObject({ yours: true, title: '1 sujet à décider', body: null })
    expect(step({ status: 'searching', searches: progress({ waiting: 3, place: { rank: 3, ready: TOMORROW_EVENING } }), subjects: { ...subjects, proposed: 12 } }))
      .toMatchObject({ yours: true, title: '12 sujets à décider', body: 'Sujets prévus demain soir, 3e dans la file' })
  })

  it('tells what is validated, and otherwise how to find more', () => {
    expect(step({ status: 'built', subjects: { proposed: 0, validated: 2, planned: 0, published: 1 } })).toMatchObject({ yours: false, title: '2 sujets validés' })
    expect(step({ status: 'failed', detail: 'Google a demandé une vérification.' })).toMatchObject({ yours: true, body: 'Google a demandé une vérification.' })
    expect(step({ status: 'built', subjects: { proposed: 0, validated: 0, planned: 0, published: 3 } })).toMatchObject({ yours: true, title: 'Aucun sujet en attente' })
  })
})
