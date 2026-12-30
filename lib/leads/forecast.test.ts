import { describe, expect, it } from 'vitest'
import { blockedNote, standingNote } from './forecast'

/** Wednesday 30 December 2026, 9:05 in Paris: two passes left today, five prospects each. */
const NOW = new Date('2026-12-30T08:05:00Z')
const queue = (length: number) => Array.from({ length }, (_, index) => `l${index}`)

describe('standingNote', () => {
  it('date le passage de chaque prospect selon sa place dans la file', () => {
    expect(standingNote('l0', queue(40), 100, NOW)).toContain('sera lue aujourd’hui à 13 h 20 : 1er dans la file')
    expect(standingNote('l5', queue(40), 100, NOW)).toContain('sera lue aujourd’hui à 18 h 10 : 6e dans la file')
    expect(standingNote('l30', queue(40), 100, NOW)).toContain('sera lue lundi 4 janvier à 13 h 20 : 31e dans la file')
  })

  it('au-dela de la file lue, dit seulement « pas avant »', () => {
    expect(standingNote('ailleurs', queue(100), 100, NOW)).toBe('Sa place sur Google Maps ne sera pas lue avant mercredi 13 janvier à 13 h 20 : plus de cent prospects passent devant lui.')
  })

  it('hors de la file, ne promet aucune date', () => {
    expect(standingNote('ailleurs', [], 100, NOW)).toBe('Sa place sur Google Maps n’est pas encore lue. Les passages ont lieu du lundi au vendredi à 13 h 20 et 18 h 10.')
  })
})

describe('blockedNote', () => {
  it('dit pourquoi, le prochain essai, et jusqu a quand', () => {
    expect(blockedNote('construction', '2027-01-13', NOW)).toMatch(/L’outil réessaie cette nuit à 1 h 30, puis chaque nuit jusqu’au mercredi 13 janvier\. Si/)
  })

  it('une page d attente s ouvre : la phrase ne dit jamais que le site ne repond pas', () => {
    const note = blockedNote('construction', '2027-01-13', NOW)
    expect(note).toContain('Son site s’ouvre, mais n’affiche encore qu’une page d’attente')
    expect(note).not.toContain('pas répondu')
  })

  it('sans page d attente reconnue, dit les deux raisons possibles', () => {
    expect(blockedNote('faible', '2027-01-13', NOW)).toContain('Son site affiche une page d’attente ou réservée, ou n’a pas répondu à l’outil')
  })

  it('sa fenetre se ferme avant la nuit suivante : plus aucun essai n est promis', () => {
    expect(blockedNote('construction', '2026-12-30', NOW)).toBe('Son site n’a pas été lancé à temps et sa fenêtre de contact se ferme : cet e-mail s’efface cette nuit.')
  })
})
