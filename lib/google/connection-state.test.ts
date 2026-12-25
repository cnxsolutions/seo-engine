import { describe, expect, it } from 'vitest'
import type { GoogleSyncState } from '@/lib/google/sync'
import { figuresLine, gestureNotice, profileLine } from './connection-state'

/** Friday 25 December 2026, 16:00 in Paris. */
const NOW = new Date('2026-12-25T15:00:00Z')
const WRITE = ['https://www.googleapis.com/auth/business.manage']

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

describe('profileLine', () => {
  const profile = (overrides: Partial<GoogleSyncState> = {}, probe: Parameters<typeof profileLine>[1] = null, posts: Parameters<typeof profileLine>[2] = { published: 3, pending: 1, uncertain: 0 }) =>
    profileLine({ scopes: WRITE, gbpLocationId: 'l1', gbp: { status: 'success', lastSyncAt: '2026-12-24T03:00:00Z', error: null }, ...overrides }, probe, posts, NOW)

  it('says what the profile gives and what was posted', () => {
    expect(profile()).toEqual({ tone: 'good', label: 'Reliée', text: 'Avis, horaires et photos lus hier. 3 posts en ligne, 1 post en préparation.' })
    expect(profile({}, null, null).text).toContain('n’ont pas pu être comptés')
    expect(profile({}, null, { published: 0, pending: 0, uncertain: 0 }).text).toContain('Aucun post écrit par l’outil.')
    expect(profile({}, null, { published: 0, pending: 0, uncertain: 2 }).text).toContain('2 posts à vérifier')
  })

  it('does not call a missing profile a failure', () => {
    expect(profile({ gbpLocationId: null })).toMatchObject({ tone: 'neutral', label: 'Aucune fiche' })
  })

  it('says who has to act: Google, or the owner of the account', () => {
    const closed = { available: false, status: 'quota_exhausted' as const, httpStatus: 429, message: 'RESOURCE_EXHAUSTED' }
    expect(profile({ gbpLocationId: null }, closed)).toMatchObject({ label: 'Pas encore ouverte', text: expect.stringMatching(/une demande à lui faire.* Un post attend\.$/) })
    expect(profile({}, closed).text).not.toContain('RESOURCE_EXHAUSTED')
    expect(profile({ gbpLocationId: null }, { available: false, status: 'unauthorized', httpStatus: 401, message: 'Reconnectez le compte.' })).toMatchObject({ label: 'Injoignable', text: 'Reconnectez le compte.' })
    expect(profile({ scopes: [] })).toMatchObject({ tone: 'critical', label: 'Autorisation manquante' })
    expect(profile({ gbp: { status: 'failed', lastSyncAt: null, error: 'timeout' } })).toMatchObject({ tone: 'critical', text: expect.stringContaining('« timeout »') })
  })
})

describe('gestureNotice', () => {
  it.each([
    [{ gsc: 'success', rows: '12' }, 'good', 'Chiffres à jour'],
    [{ gsc: 'success', rows: '0' }, 'warning', 'Google n’a rien à montrer'],
    [{ gsc: 'failed', error: 'invalid_grant' }, 'critical', 'Chiffres non lus'],
    [{ gsc: 'skipped' }, 'warning', 'Aucun site choisi'],
    [{ gbp: 'success' }, 'good', 'Fiche à jour'],
    [{ gbp: 'quota_exhausted' }, 'warning', 'Fiche pas encore ouverte'],
    [{ gbp: 'failed' }, 'critical', 'Fiche non lue'],
    [{ gbp: 'skipped' }, 'warning', 'Aucune fiche choisie'],
    [{ error: ['refus', 'x'] }, 'critical', 'Google n’est pas relié'],
    [{ selected: '1' }, 'info', 'Choix enregistré'],
  ])('%o', (query, tone, title) => {
    expect(gestureNotice(query)).toMatchObject({ tone, title, body: expect.any(String) })
  })

  it('says nothing when nothing was done', () => {
    expect(gestureNotice({ vue: 'x' })).toBeNull()
  })
})
