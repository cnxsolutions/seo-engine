import { describe, expect, it } from 'vitest'
import { scoreSubject } from '@/src/core/domain/keywords/score'
import type { CampaignResearch, SearchProgress, StoredSubject } from './campaign-store'
import { isDecidable, noteLabel, pageUrl, pastDayLabel, researchState, volumeFigure, volumeLabel, whenLabel, whyLabel } from './labels'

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

describe('volumeFigure', () => {
  const figure = (low: number | null, high: number | null, source: 'google_ads' | 'search_console' | null) => {
    const { value, unit } = volumeFigure({ volume_low: low, volume_high: high, volume_source: source })
    return `${plain(value)} | ${unit}`
  }

  it('gives the figure, then what it counts', () => {
    expect(figure(100, 1000, 'google_ads')).toBe('100 à 1 000 | recherches par mois en France')
    expect(figure(320, 320, 'google_ads')).toBe('320 | recherches par mois en France')
    expect(figure(150, 150, 'search_console')).toBe('Au moins 150 | par mois, vu sur votre site')
    expect(figure(null, null, null)).toBe('Inconnu | Google ne donne pas de volume')
  })
})

describe('whyLabel', () => {
  const why = (intent: StoredSubject['intent'], reasons?: string[]) => whyLabel({ intent, score_parts: { reasons } as StoredSubject['score_parts'] })

  it('says who searches, then what moved the subject in the list', () => {
    expect(why('commercial')).toBe('Ces personnes comparent avant d’acheter.')
    expect(why('local', ['Le site apparaît déjà en position 34.'])).toBe('Ces personnes cherchent dans une ville précise. Le site apparaît déjà en position 34.')
  })

  it('leaves out the unknown volume, shown next to it', () => {
    const { parts } = scoreSubject({ demand: null, intent: 'informational', bidHigh: null, nationwide: false, sitePosition: null })
    expect(parts.reasons).toHaveLength(1)
    expect(why('informational', parts.reasons)).toBe('Ces personnes se renseignent : peu deviennent clientes tout de suite.')
  })
})

describe('noteLabel', () => {
  it('names the advertisers when Google Ads counted them', () => {
    expect(noteLabel({ score: 62, competition: 'high' })).toBe('Note 62, beaucoup d’annonceurs dans Google')
    expect(noteLabel({ score: 12, competition: 'unknown' })).toBe('Note 12')
    expect(noteLabel({ score: 12, competition: null })).toBe('Note 12')
  })
})

describe('isDecidable', () => {
  it('leaves alone what has its page, or is about to', () => {
    const decidable = (['proposed', 'validated', 'planned', 'published', 'covered', 'discarded'] as const).filter((status) => isDecidable({ status }))
    expect(decidable).toEqual(['proposed', 'validated', 'discarded'])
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
      tone: 'info', running: true, title: 'Sujets prévus demain vers 19 h 50, 2e dans la file',
      body: 'Google Ads a répondu à 1 recherche sur 3. Prochaine recherche aujourd’hui entre 12 h 50 et 13 h 10. L’outil consulte Google Ads chaque jour à 8 h 20, 11 h 20, 12 h 50, 15 h 20, 19 h 20 et 21 h 20, une recherche à la fois pour toutes les campagnes : la date prévue peut bouger.',
    })
    expect(board('searching', {}, { waiting: 1, place: { rank: 1, ready: { day: '2026-12-25', minutes: 950 } } })?.title).toBe('Sujets prévus aujourd’hui vers 15 h 50, 1re dans la file')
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
      tone: 'info', title: 'Aucun sujet retenu', body: expect.stringContaining('Les recherches écartées, plus bas'),
    })
  })
})

describe('whenLabel', () => {
  it.each([
    [{ day: '2026-12-25', minutes: 11 * 60 + 50 }, 'aujourd’hui vers 11 h 50'],
    [{ day: '2026-12-25', minutes: 13 * 60 + 20 }, 'aujourd’hui vers 13 h 20'],
    [{ day: '2026-12-26', minutes: 8 * 60 + 50 }, 'demain vers 8 h 50'],
    [{ day: '2026-12-27', minutes: 15 * 60 + 50 }, 'dimanche 27 décembre vers 15 h 50'],
    [{ day: '2027-01-01', minutes: 21 * 60 + 50 }, 'vendredi 1 janvier vers 21 h 50'],
  ])('%o reads « %s »', (time, label) => {
    expect(whenLabel(time, NOW)).toBe(label)
  })
})

describe('pastDayLabel', () => {
  it.each([
    ['2026-12-25T07:20:00Z', 'aujourd’hui'],
    // Half past midnight in Paris: already today.
    ['2026-12-24T23:30:00Z', 'aujourd’hui'],
    ['2026-12-24T18:30:00Z', 'hier'],
    ['2026-12-22T18:30:00Z', 'le 22 décembre'],
  ])('%s reads « %s »', (iso, label) => {
    expect(pastDayLabel(iso, NOW)).toBe(label)
  })
})
