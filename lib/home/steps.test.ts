import { describe, expect, it } from 'vitest'
import type { HomeCampaign } from './state'
import { campaignSteps, writingOffer, type CampaignSetup } from './steps'

/** Friday 25 December 2026, 16:00 in Paris. */
const NOW = new Date('2026-12-25T15:00:00Z')
const NINE = 9 * 60

type Overrides = Partial<Pick<HomeCampaign, 'active' | 'offerValidated'>> & {
  research?: HomeCampaign['research']
  searches?: Partial<HomeCampaign['searches']>
  subjects?: Partial<HomeCampaign['subjects']>
  pages?: Partial<HomeCampaign['pages']>
}
const BUILT = { status: 'built', detail: null, summary: {}, subjects_count: 4 } as const

const campaign = ({ research = BUILT, searches, subjects, pages, ...rest }: Overrides = {}): HomeCampaign => ({
  id: 'c1', name: 'Toitures', site: { id: 's1', name: 'Lambert' }, active: true, offerValidated: true, lacking: null, ...rest,
  research,
  searches: { total: 3, waiting: 0, retrying: 0, failed: 0, place: null, stopped: false, ...searches },
  subjects: { proposed: 0, validated: 0, planned: 0, published: 0, ...subjects },
  pages: { writing: 0, planned: 0, next: null, ...pages },
})
const SETUP: CampaignSetup = {
  services: 10,
  built: { at: '2026-12-24T18:30:00Z', summary: { studied: 300 } },
  rhythm: 'une page tous les 2 jours, à 9 h',
  publication: 'manuelle, après relecture',
}
const steps = (overrides?: Overrides, setup: Partial<CampaignSetup> = {}) =>
  Object.fromEntries(campaignSteps(campaign(overrides), { ...SETUP, ...setup }, NOW).map(({ id, detail, tone }) => [id, `${tone}: ${detail}`]))

describe('campaignSteps', () => {
  it('waits for the choice once the research is done', () => {
    expect(steps({ subjects: { proposed: 3 } })).toEqual({
      offer: 'done: Validée, 10 services',
      research: 'done: Finie hier, 300 recherches étudiées',
      choice: 'yours: 3 sujets à décider',
      writing: 'later: Une page tous les 2 jours, à 9 h. Publication manuelle, après relecture.',
      results: 'later: Mesurés 30 jours après chaque page',
    })
  })

  it('starts with the offer sheet', () => {
    expect(steps({ offerValidated: false, research: null }, { services: null, built: null })).toMatchObject({
      offer: 'yours: À valider : elle dit ce que vend l’entreprise',
      research: 'later: Après la fiche offre',
      choice: 'later: Quand la recherche sera finie',
    })
  })

  it('dates a research under way, even while an older one still gives its subjects', () => {
    const searching = { research: { ...BUILT, status: 'searching' as const }, searches: { waiting: 2, place: { rank: 2, ready: { day: '2026-12-26', minutes: 19 * 60 + 50 } } } }
    expect(steps(searching, { built: null }).research).toBe('current: Sujets prévus demain vers 19 h 50, 2e dans la file')
    expect(steps({ ...searching, subjects: { proposed: 1 } })).toMatchObject({ research: 'later: Sujets prévus demain vers 19 h 50, 2e dans la file', choice: 'yours: 1 sujet à décider' })
    expect(steps({ research: { ...BUILT, status: 'failed' } }, { built: null }).research).toBe('yours: La recherche n’a pas abouti')
  })

  it('announces the next page, and never one of a paused campaign', () => {
    const planned = { subjects: { validated: 3, planned: 3 }, pages: { planned: 3, next: { day: '2026-12-26', minutes: NINE } } }
    expect(steps(planned)).toMatchObject({ choice: 'done: Tout est décidé', writing: 'current: Prochaine page demain à 9 h, 3 prévues en tout. Publication manuelle, après relecture.' })
    expect(steps({ ...planned, active: false }).writing).toBe('current: En pause : aucune page ne s’écrit. Publication manuelle, après relecture.')
    expect(steps({ pages: { writing: 1 } }).writing).toContain('current: Une page s’écrit en ce moment')
  })

  it('ends on what is online', () => {
    expect(steps({ subjects: { published: 2 } }).results).toBe('current: 2 pages en ligne')
  })
})

describe('writingOffer', () => {
  const DAYS = ['2026-12-26', '2026-12-28', '2026-12-30', '2027-01-01', '2027-01-03', '2027-01-05', '2027-01-07']
  const offer = (overrides?: Overrides, { requests = 0, days = DAYS, planFull = false, outranks = false }: { requests?: number; days?: string[]; planFull?: boolean; outranks?: boolean } = {}) =>
    writingOffer({ campaign: campaign(overrides), requests, planFull, outranks, days, minutes: NINE, now: NOW })

  it('has nothing to offer without a chosen subject that waits', () => {
    expect(offer({ subjects: { proposed: 4 } })).toBeNull()
    expect(offer({ subjects: { validated: 2, planned: 2 }, pages: { planned: 2 } })).toBeNull()
  })

  it('dates the first page and the last one', () => {
    expect(offer({ subjects: { validated: 1 } })).toEqual({ title: '1 page à écrire', body: 'Demain à 9 h.', blocked: false })
    expect(offer({ subjects: { validated: 2 } })).toEqual({ title: '2 pages à écrire', body: 'La première demain à 9 h, la dernière lundi 28 décembre.', blocked: false })
  })

  it('counts no more pages than there are days, and says what becomes of the others', () => {
    expect(offer({ subjects: { validated: 9 } })).toMatchObject({ title: '7 pages à écrire', body: expect.stringContaining('la dernière jeudi 7 janvier. 2 autres suivront après.') })
    expect(offer({ subjects: { validated: 8 } })?.body).toContain('1 autre suivra après.')
  })

  it('plans again what was already planned, with the new ones', () => {
    expect(offer({ subjects: { validated: 3, planned: 2 }, pages: { planned: 2 } })).toMatchObject({ title: '3 pages à écrire', body: expect.stringContaining('déjà prévues sont reclassées') })
  })

  it('does not ask again for what a full plan left out, unless it would now come first', () => {
    const left = { subjects: { validated: 9, planned: 7 }, pages: { planned: 7 } }
    expect(offer(left, { planFull: true })).toBeNull()
    expect(offer(left, { planFull: true, outranks: true })?.title).toBe('7 pages à écrire')
    // Paused, or full of pages nobody chose: nothing chosen will come after it.
    expect(offer({ ...left, active: false }, { planFull: true })).not.toBeNull()
    expect(offer({ subjects: { validated: 2 }, pages: { planned: 7 } }, { planFull: true })).not.toBeNull()
  })

  it('says a paused campaign resumes', () => {
    expect(offer({ active: false, subjects: { validated: 2 } })?.body).toContain('La campagne reprend en même temps.')
  })

  it('adds the requests of the clients, a third of the days at most', () => {
    expect(offer({ subjects: { validated: 1 } }, { requests: 5 })?.title).toBe('3 pages à écrire')
    expect(offer({}, { requests: 1 })?.title).toBe('1 page à écrire')
    // The next pages planned will take them by themselves.
    expect(offer({ pages: { planned: 4 } }, { requests: 1 })).toBeNull()
  })

  it('is blocked when the rhythm leaves no day', () => {
    expect(offer({ subjects: { validated: 2 } }, { days: [] })).toMatchObject({ title: '2 pages à écrire, aucun jour prévu', blocked: true })
  })
})
