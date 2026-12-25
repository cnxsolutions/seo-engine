import { describe, expect, it } from 'vitest'
import {
  countPages, filterPages, pagesHref, readFilter, sitePages,
  type CampaignFact, type PagesFacts, type SlotFact, type WrittenFact,
} from './state'

// Friday 25 December 2026, 10:00 in Paris.
const NOW = new Date('2026-12-25T09:00:00Z')

const campaign = (over: Partial<CampaignFact> = {}): CampaignFact => ({ id: 'c1', active: true, autoPublish: false, asDraft: false, minutes: 9 * 60, ...over })
const slot = (over: Partial<SlotFact> = {}): SlotFact => ({
  id: 's1', campaignId: 'c1', status: 'planned', day: '2026-12-28', keyword: 'couvreur troyes', subjectId: 'sujet-1', writtenId: null, error: null,
  plan: { title: 'Couvreur à Troyes : prix et délais', path: '/couvreur-troyes', outline: ['H2: Les prix', 'Les délais'], fromClient: false }, ...over,
})
const written = (over: Partial<WrittenFact> = {}): WrittenFact => ({
  id: 'g1', campaignId: 'c1', status: 'generated', title: 'Couvreur à Troyes', slug: 'couvreur-troyes', keyword: 'couvreur troyes',
  url: null, createdAt: '2026-12-20T08:00:00Z', publishedAt: null, live: null, notes: [], refusalKind: null, error: null, rewrite: false,
  stored: true, indexed: null, ...over,
})
const SITE = { type: 'wordpress', autoPromote: false } as const
const pages = (facts: Partial<PagesFacts>) => sitePages({ site: SITE, campaigns: [campaign()], slots: [], written: [], ...facts }, NOW)
const only = (facts: Partial<PagesFacts>) => {
  const list = pages(facts)
  expect(list).toHaveLength(1)
  return list[0]
}
const TOO_CLOSE = 'Rejete par le pipeline : Refusée après 2 tentatives : TITLE_NEAR_DUPLICATE: Titre quasi identique a celui de https://exemple.fr/couvreur-troyes/ (91 %)'

describe('a page to come', () => {
  it('says when it will be written, and what follows', () => {
    expect(only({ slots: [slot()] })).toMatchObject({
      id: 's1', slotId: 's1', state: 'planned', day: '2026-12-28', path: '/couvreur-troyes', outline: ['Les prix', 'Les délais'],
      sentence: 'Sera écrite à 9 h, puis à relire avant sa mise en ligne.', gestures: ['move', 'cancel'], textId: null,
    })
    expect(only({ campaigns: [campaign({ autoPublish: true })], slots: [slot({ day: '2026-12-25' })] }).sentence)
      .toBe('Sera écrite dans le quart d’heure, puis mise en ligne toute seule.')
  })

  it('has no date while its campaign is paused', () => {
    expect(only({ campaigns: [campaign({ active: false })], slots: [slot()] })).toMatchObject({
      day: null, sentence: 'Campagne en pause : elle aura une nouvelle date à la reprise.', gestures: ['cancel'],
    })
  })

  it('hides the pages nobody chose in a paused campaign: resuming it removes them', () => {
    const old = slot({ subjectId: null })
    expect(pages({ campaigns: [campaign({ active: false })], slots: [old] })).toEqual([])
    expect(pages({ slots: [old] })).toHaveLength(1)
    expect(pages({ campaigns: [campaign({ active: false })], slots: [{ ...old, plan: { title: 'Demande', path: '/demande', outline: [], fromClient: true } }] })).toHaveLength(1)
  })

  it('does not offer to cancel what a client asked for', () => {
    const asked = slot({ plan: { title: 'Demande', path: '/demande', outline: [], fromClient: true } })
    expect(only({ slots: [asked] }).gestures).toEqual(['move'])
  })

  it('tells a changed subject from a failed attempt', () => {
    expect(only({ slots: [slot({ error: 'Sujet remplacé : « devis » est déjà couvert par /devis.' })] }).notes[0]).toMatch(/^Sujet remplacé/)
    expect(only({ slots: [slot({ error: 'Gateway Timeout' })] }).notes)
      .toEqual(['Un premier essai n’a pas abouti : le service qui écrit les pages n’a pas répondu à temps. L’outil recommence tout seul.'])
  })

  it('is being written, whatever its last attempt said', () => {
    expect(only({ slots: [slot({ status: 'generating', writtenId: 'g1' })], written: [written({ status: 'pending' })] }))
      .toMatchObject({ state: 'writing', sentence: 'Elle s’écrit en ce moment.', gestures: [], textId: null })
  })
})

describe('a page written', () => {
  it('waits for the operator, and can be published from the list', () => {
    expect(only({ slots: [slot({ status: 'generated', writtenId: 'g1' })], written: [written()] })).toMatchObject({
      id: 's1', state: 'review', textId: 'g1', gestures: ['publish'], sentence: 'Écrite et contrôlée. Elle attend votre accord pour être publiée.', day: '2026-12-20',
    })
  })

  it('leaves by itself when the campaign publishes on its own', () => {
    expect(only({ campaigns: [campaign({ autoPublish: true })], written: [written()] })).toMatchObject({ state: 'ready', gestures: [] })
    expect(only({ written: [written({ status: 'publishing' })] }).state).toBe('ready')
  })

  it('says where it lands, which is not always in front of the visitors', () => {
    const auto = campaign({ autoPublish: true, asDraft: true })
    expect(only({ campaigns: [auto], slots: [slot()] })).toMatchObject({ landing: 'draft', sentence: 'Sera écrite à 9 h, puis enregistrée en brouillon sur le site.' })
    expect(only({ site: { type: 'nextjs', autoPromote: true }, campaigns: [auto], written: [written()] }))
      .toMatchObject({ landing: 'online', sentence: 'Écrite et contrôlée. Elle part en ligne toute seule, dans le quart d’heure.' })
    expect(only({ site: { type: 'nextjs', autoPromote: false }, written: [written()] }).landing).toBe('copy')
    expect(only({ written: [written({ campaignId: null })] })).toMatchObject({ state: 'review', landing: 'draft' })
  })

  it('says what the site answered when it was last sent', () => {
    expect(only({ written: [written({ error: 'GitHub refuse le jeton d’accès au dépôt exemple' })] }))
      .toMatchObject({ state: 'review', gestures: ['publish'], notes: ['Le dernier envoi n’a pas abouti : le site a refusé les identifiants de l’outil.'] })
  })

  it('cannot be published without its text', () => {
    expect(only({ written: [written({ stored: false })] })).toMatchObject({ state: 'review', gestures: [], textId: null })
  })

  it('leaves out the old requests to rewrite a page', () => {
    expect(pages({ written: [written({ rewrite: true })] })).toEqual([])
  })

  it('is online at its address, with what Google said of it', () => {
    const online = written({ status: 'published', url: 'https://exemple.fr/couvreur-troyes', publishedAt: '2026-12-21T23:30:00Z' })
    expect(only({ written: [{ ...online, indexed: 'indexed' }] }))
      .toMatchObject({ state: 'online', day: '2026-12-22', url: 'https://exemple.fr/couvreur-troyes', sentence: '/couvreur-troyes · connue de Google' })
    expect(only({ written: [{ ...online, indexed: 'unchecked' }] }).sentence).toBe('/couvreur-troyes')
  })

  it('is not said online while visitors cannot see it', () => {
    const sent = written({ status: 'published', live: false, url: 'https://exemple.fr/couvreur-troyes' })
    const draft = only({ written: [{ ...sent, notes: ['Enregistree en « draft » : invisible tant qu elle n est pas publiee'] }] })
    expect(draft).toMatchObject({ state: 'unseen', url: null, notes: ['Publiez-la depuis l’administration du site.'] })
    expect(draft.sentence).toMatch(/brouillon/)
    const broken = only({ written: [{ ...sent, notes: ['Commitee sur « seo-engine » mais pas en ligne : le build de « seo-engine » est en echec'] }] })
    expect(broken.notes[0]).toMatch(/échoue chez son hébergeur/)
  })
})

describe('a page turned down', () => {
  const refused = (over: Partial<WrittenFact> = {}) => written({ status: 'rejected', error: TOO_CLOSE, ...over })

  it('gives its reason in French', () => {
    expect(only({ slots: [slot({ status: 'failed', writtenId: 'g1' })], written: [refused()] })).toMatchObject({
      state: 'refused', sentence: 'Refusée au contrôle : son titre est presque le même que celui d’une page du site (/couvreur-troyes).', gestures: [],
      notes: ['L’outil l’a écrite 2 fois avant de s’arrêter.', 'La réécrire donnerait la même page : choisissez une autre recherche dans « Sujets ».'],
    })
  })

  it('can be written again when its text was at fault, and its campaign writes', () => {
    const failed = { slots: [slot({ status: 'failed', writtenId: 'g1' })], written: [refused({ error: 'LENGTH_BELOW_TARGET: 1187 mots' })] }
    expect(only(failed).gestures).toEqual(['write-again'])
    const paused = only({ ...failed, campaigns: [campaign({ active: false })] })
    expect(paused.gestures).toEqual([])
    expect(paused.notes.at(-1)).toMatch(/reprise au prochain lancement/)
  })

  it('can be sent again when the site is what stood in the way', () => {
    const occupied = { status: 'failed', refusalKind: 'occupe', error: 'L\'adresse /couvreur-troyes est deja occupee' } as const
    expect(only({ written: [written(occupied)] })).toMatchObject({ state: 'refused', gestures: ['send-again'], notes: ['Libérez cette adresse sur le site, puis renvoyez la page.'] })
    // Turned down before it was written: nothing to send.
    expect(only({ written: [written({ ...occupied, stored: false })] })).toMatchObject({ gestures: [], notes: [expect.stringMatching(/plus au calendrier/)] })
    expect(only({ slots: [slot({ status: 'failed', writtenId: 'g1' })], written: [written({ ...occupied, stored: false })] }))
      .toMatchObject({ gestures: ['write-again'], notes: ['Libérez cette adresse sur le site, puis faites-la écrire à nouveau.'] })
    expect(only({ written: [written({ ...occupied, refusalKind: 'identifiants' })] }).notes).toEqual(['Corrigez les identifiants du site dans « Réglages », puis renvoyez la page.'])
  })

  it('was never written when the attempt broke down', () => {
    expect(only({ slots: [slot({ status: 'failed', error: 'Gateway Timeout' })] }))
      .toMatchObject({ state: 'failed', title: 'Couvreur à Troyes : prix et délais', sentence: 'Pas écrite : le service qui écrit les pages n’a pas répondu à temps.' })
  })

  it('is said unwritten when nothing recorded says it was judged', () => {
    expect(only({ slots: [slot({ status: 'failed', writtenId: 'g1' })], written: [written({ status: 'rejected', error: 'Rejete par le pipeline : JSON malforme' })] }))
      .toMatchObject({ state: 'failed', sentence: 'Pas écrite : le service qui écrit les pages a rendu un texte illisible.' })
  })
})

describe('one line per page', () => {
  it('keeps the last attempt of a page written several times', () => {
    const attempts = [
      written({ id: 'g3', status: 'rejected', error: TOO_CLOSE, createdAt: '2026-12-22T08:00:00Z' }),
      written({ id: 'g2', status: 'failed', error: 'Gateway Timeout', createdAt: '2026-12-21T08:00:00Z' }),
    ]
    expect(only({ written: attempts })).toMatchObject({ id: 'g3', state: 'refused' })
  })

  it('forgets the failed attempts of a page that is online or planned', () => {
    const failed = written({ id: 'g0', status: 'failed', keyword: 'Couvreur Troyes ', slug: null, error: 'Gateway Timeout' })
    expect(pages({ slots: [slot()], written: [failed] }).map(({ state }) => state)).toEqual(['planned'])
    expect(pages({ written: [failed, written({ status: 'published' })] }).map(({ state }) => state)).toEqual(['online'])
  })

  it('keeps the same search of two campaigns apart', () => {
    const facts = { campaigns: [campaign(), campaign({ id: 'c2' })], written: [written({ status: 'published' }), written({ id: 'g2', campaignId: 'c2', status: 'rejected', slug: null })] }
    expect(pages(facts)).toHaveLength(2)
  })

  it('leaves out what never got a title, and what waits without a day', () => {
    expect(pages({ written: [written({ status: 'failed', title: null }), written({ id: 'g2', status: 'pending' })] })).toEqual([])
    expect(pages({ slots: [slot({ status: 'skipped' })] })).toEqual([])
  })
})

describe('the list', () => {
  const facts: PagesFacts = {
    site: SITE,
    campaigns: [campaign()],
    slots: [
      slot({ id: 'later', day: '2026-12-30', keyword: 'devis toiture' }),
      slot({ id: 'sooner', day: '2026-12-28', keyword: 'tarif toiture' }),
      slot({ id: 'now', status: 'generating', keyword: 'fuite toiture', day: '2026-12-25' }),
    ],
    written: [
      written({ id: 'review', keyword: 'a', slug: 'a' }),
      written({ id: 'refused', status: 'rejected', keyword: 'b', slug: 'b', createdAt: '2026-12-23T08:00:00Z', error: TOO_CLOSE }),
      written({ id: 'online', status: 'published', keyword: 'c', slug: 'c', publishedAt: '2026-12-24T08:00:00Z' }),
    ],
  }
  const list = sitePages(facts, NOW)

  it('starts with what waits for the operator, then what is to come, then the past', () => {
    expect(list.map(({ id }) => id)).toEqual(['review', 'now', 'sooner', 'later', 'online', 'refused'])
  })

  it('counts every page in one filter', () => {
    expect(countPages(list)).toEqual({ toutes: 6, 'a-relire': 1, prevues: 3, 'en-ligne': 1, refusees: 1 })
    expect(filterPages(list, 'refusees').map(({ id }) => id)).toEqual(['refused'])
  })

  it('opens everything when the address names no filter it knows', () => {
    expect(readFilter('en-ligne')).toBe('en-ligne')
    expect(readFilter('nimporte')).toBe('toutes')
    expect(readFilter(undefined)).toBe('toutes')
    expect(pagesHref('site-1', { etat: 'a-relire', page: undefined })).toBe('/sites/site-1/pages?etat=a-relire')
    expect(pagesHref('site-1')).toBe('/sites/site-1/pages')
  })
})
