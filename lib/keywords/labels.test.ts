import { describe, expect, it } from 'vitest'
import type { CampaignKeywords, CampaignResearch, KeywordBoard, StoredSubject } from './campaign-store'
import { isDecidable, keywordStep, pageUrl, researchState, subjectFacts, viewOf, volumeLabel } from './labels'

/** fr-FR groups thousands with a narrow no-break space. */
const plain = (text: string) => text.replace(/[\u202f\u00a0]/g, ' ')
const volume = (low: number | null, high: number | null, source: 'google_ads' | 'search_console' | null) =>
  plain(volumeLabel({ volume_low: low, volume_high: high, volume_source: source }))

const board = (status: CampaignResearch['status'], overrides: Partial<CampaignResearch> = {}, searches: Partial<KeywordBoard['searches']> = {}) =>
  researchState({
    research: { status, detail: null, summary: {}, subjects_count: null, ...overrides } as CampaignResearch,
    searches: { total: 3, waiting: 0, ...searches },
  })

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
    expect(researchState({ research: null, searches: { total: 0, waiting: 0 } })).toBeNull()
  })

  it('counts the searches done while some wait, then announces the sorting', () => {
    expect(board('searching', {}, { waiting: 2 })).toMatchObject({ running: true, title: 'Recherche en cours : 1 passage sur 3 dans Google Ads' })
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

describe('keywordStep', () => {
  const step = (overrides: Partial<Omit<CampaignKeywords, 'research'>> & { status?: CampaignResearch['status']; detail?: string } = {}) => {
    const { status, detail = null, ...campaign } = overrides
    return keywordStep({
      offerValidated: true,
      research: status ? { status, detail, summary: {}, subjects_count: null } : null,
      searches: { total: 3, waiting: 0 },
      subjects: { proposed: 0, validated: 0, published: 0 },
      ...campaign,
    })
  }

  it('asks for the offer sheet, then the research, before anything else', () => {
    expect(step({ offerValidated: false })).toMatchObject({ yours: true, action: { screen: 'offre' } })
    expect(step()).toMatchObject({ yours: true, title: 'Aucune recherche lancée', action: { label: 'Lancer la recherche', screen: 'mots-cles' } })
  })

  it('waits for the research without calling the operator', () => {
    expect(step({ status: 'searching', searches: { total: 3, waiting: 1 } }))
      .toMatchObject({ yours: false, title: 'Recherche en cours : 2 passages sur 3 dans Google Ads' })
  })

  it('puts the subjects to decide first, even while a new research runs', () => {
    const subjects = { proposed: 1, validated: 4, published: 0 }
    expect(step({ status: 'built', subjects })).toMatchObject({ yours: true, title: '1 sujet à décider', body: null })
    expect(step({ status: 'searching', searches: { total: 3, waiting: 3 }, subjects: { ...subjects, proposed: 12 } }))
      .toMatchObject({ yours: true, title: '12 sujets à décider', body: expect.stringContaining('Recherche en cours') })
  })

  it('tells what is validated, and otherwise how to find more', () => {
    expect(step({ status: 'built', subjects: { proposed: 0, validated: 2, published: 1 } })).toMatchObject({ yours: false, title: '2 sujets validés' })
    expect(step({ status: 'failed', detail: 'Google a demandé une vérification.' })).toMatchObject({ yours: true, body: 'Google a demandé une vérification.' })
    expect(step({ status: 'built', subjects: { proposed: 0, validated: 0, published: 3 } })).toMatchObject({ yours: true, title: 'Aucun sujet en attente' })
  })
})
