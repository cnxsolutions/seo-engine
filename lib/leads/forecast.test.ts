import { describe, expect, it } from 'vitest'
import { blockedNote, standingNote } from './forecast'
import type { LeadStanding } from './standing-store'

/** Wednesday 30 December 2026, 9:05 in Paris: two passes left today, five prospects each. */
const NOW = new Date('2026-12-30T08:05:00Z')
const queue = (length: number) => Array.from({ length }, (_, index) => `l${index}`)

const WAITING: LeadStanding = {
  outcome: 'waiting', audience: 'local', trade: 'plombier', town: 'Brest', products: [], query: null, searchKey: null, rank: null, resultsRead: 0,
  own: null, competitor: null, leaders: [], google: null, readOn: '2026-12-30',
}

describe('standingNote', () => {
  it('un site pas encore lu, puis une boutique : le matin suivant, sans file de Google Maps (P9f)', () => {
    expect(standingNote('l0', null, queue(40), 100, NOW)).toBe('L’outil lira ce qu’il vend demain à 6 h, puis cherchera sa place.')
    const shop = standingNote('l0', { ...WAITING, audience: 'shop', trade: null, town: null, products: ['laque satinée'] }, queue(40), 100, NOW)
    expect(shop).toContain('Sa place sur Google sera cherchée demain à 6 h au plus tôt')
    expect(shop).not.toContain('Maps')
  })

  it('date le passage de chaque prospect selon sa place dans la file', () => {
    expect(standingNote('l0', WAITING, queue(40), 100, NOW)).toContain('sera lue aujourd’hui à 13 h 20 : 1er dans la file')
    expect(standingNote('l5', WAITING, queue(40), 100, NOW)).toContain('sera lue aujourd’hui à 18 h 10 : 6e dans la file')
    expect(standingNote('l30', WAITING, queue(40), 100, NOW)).toContain('sera lue lundi 4 janvier à 13 h 20 : 31e dans la file')
  })

  it('au-dela de la file lue, dit seulement « pas avant »', () => {
    expect(standingNote('ailleurs', WAITING, queue(100), 100, NOW)).toBe('Sa place sur Google Maps ne sera pas lue avant mercredi 13 janvier à 13 h 20 : plus de cent prospects passent devant lui.')
  })

  it('hors de la file, ne promet aucune date', () => {
    expect(standingNote('ailleurs', WAITING, [], 100, NOW)).toBe('Sa place sur Google Maps n’est pas encore lue. Les passages ont lieu du lundi au vendredi à 13 h 20 et 18 h 10.')
  })
})

describe('blockedNote', () => {
  it('dit pourquoi, le prochain essai, et jusqu a quand', () => {
    expect(blockedNote('construction', '2027-01-13', NOW)).toMatch(/L’outil le refait cette nuit à 1 h 30, puis réessaie chaque nuit jusqu’au mercredi 13 janvier\. Sans/)
  })

  it('une page d attente s ouvre : la phrase ne dit jamais que le site ne repond pas', () => {
    const note = blockedNote('construction', '2027-01-13', NOW)
    expect(note).toContain('Son site est en préparation')
    expect(note).not.toContain('pas répondu')
  })

  it('sans page d attente reconnue, dit les raisons possibles', () => {
    expect(blockedNote('faible', '2027-01-13', NOW)).toContain('sa page est réservée ou vide, ou n’a pas répondu à l’outil')
  })

  it('sa fenetre se ferme avant la nuit suivante : plus aucun essai n est promis', () => {
    expect(blockedNote('construction', '2026-12-30', NOW)).toBe('Son audit n’a pas pu être refait à temps et sa fenêtre de contact se ferme : cet e-mail s’efface cette nuit.')
  })
})
