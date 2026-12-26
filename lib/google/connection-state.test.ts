import { describe, expect, it } from 'vitest'
import type { GoogleSyncState } from '@/lib/google/sync'
import { figuresLine, gestureNotice } from './connection-state'

/** Friday 25 December 2026, 16:00 in Paris. */
const NOW = new Date('2026-12-25T15:00:00Z')

type Gsc = GoogleSyncState['gsc']
const gsc = (overrides: Partial<Gsc> = {}): Gsc => ({ lastSyncAt: '2026-12-25T03:00:00Z', status: 'success', rows: 12, rangeStart: null, rangeEnd: null, truncated: false, error: null, ...overrides })
const COVERED = { readable: true, rowCount: 900, firstDate: '2026-09-01', lastDate: '2026-12-22' }
const figures = (overrides: Partial<Gsc> = {}, coverage = COVERED, gscProperty: string | null = 'sc-domain:lambert.fr') => figuresLine({ gscProperty, gsc: gsc(overrides) }, coverage, NOW)

describe('figuresLine', () => {
  it('says up to when the figures are known, and when they were read', () => {
    expect(figures()).toEqual({ tone: 'good', label: 'À jour', text: 'Affichages et clics connus jusqu’au 22 décembre, lus aujourd’hui. Google les donne avec environ trois jours de retard.' })
    // A night that brings nothing new is not a site nobody sees.
    expect(figures({ rows: 0 }).label).toBe('À jour')
  })

  it('tells what was never measured from what is worth zero', () => {
    expect(figures({}, COVERED, null).label).toBe('À choisir')
    expect(figures({ status: null, lastSyncAt: null }).label).toBe('Jamais lus')
    expect(figures({ rows: 0 }, { readable: true, rowCount: 0, firstDate: null as never, lastDate: null as never }).label).toBe('Rien à lire')
    // The stored figures could not be counted: no claim about them.
    expect(figures({}, { readable: false, rowCount: 0, firstDate: null as never, lastDate: null as never })).toMatchObject({ tone: 'good', text: expect.stringMatching(/^Affichages et clics lus aujourd’hui\./) })
  })

  it('says a failure with the words of Google, and what is still known', () => {
    expect(figures({ status: 'failed', error: 'invalid_grant', lastSyncAt: '2026-12-24T03:00:00Z' })).toEqual({
      tone: 'critical', label: 'En échec',
      text: 'La dernière lecture, hier, a échoué. Google a répondu : « invalid_grant ». Affichages et clics connus jusqu’au 22 décembre.',
    })
  })

  it('does not wait for ever for a reading that died', () => {
    expect(figures({ status: 'running', lastSyncAt: '2026-12-25T14:55:00Z' }).label).toBe('En cours')
    expect(figures({ status: 'running', lastSyncAt: '2026-12-25T14:40:00Z' }).label).toBe('Interrompue')
  })
})

describe('gestureNotice', () => {
  it.each([
    [{ gsc: 'success', rows: '12' }, 'good', 'Chiffres à jour'],
    [{ gsc: 'success', rows: '0' }, 'warning', 'Google n’a rien à montrer'],
    [{ gsc: 'failed', error: 'invalid_grant' }, 'critical', 'Chiffres non lus'],
    [{ gsc: 'skipped' }, 'warning', 'Aucun site choisi'],
    [{ error: ['refus', 'x'] }, 'critical', 'Google n’est pas relié'],
    [{ selected: '1' }, 'info', 'Choix enregistré'],
  ])('%o', (query, tone, title) => {
    expect(gestureNotice(query)).toMatchObject({ tone, title, body: expect.any(String) })
  })

  it('says nothing when nothing was done', () => {
    expect(gestureNotice({ vue: 'x' })).toBeNull()
  })
})
