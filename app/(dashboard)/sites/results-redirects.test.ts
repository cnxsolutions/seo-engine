// The addresses « Résultats » took over (U5): a bookmark or an old e-mail still opens what it showed.

import { describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  redirect: (address: string) => { throw new Error(`redirect ${address}`) },
}))

import Performances from './[id]/performances/page'

const open = (search: Record<string, string> = {}) =>
  Performances({ params: Promise.resolve({ id: 'site-1' }), searchParams: Promise.resolve(search) })

describe('the addresses « Résultats » took over', () => {
  it.each([
    ['the tab opens the screen', {}, ''],
    ['the followed pages are the screen', { vue: 'suivi', days: '28' }, ''],
    ['the searches keep their period', { vue: 'search', days: '28' }, '?vue=recherches&days=28'],
    ['what Google knows opens the pages of the site', { vue: 'indexation', days: '90' }, '?vue=site'],
    ['and keeps the state asked for', { vue: 'indexation', etat: 'to_fix' }, '?vue=site&etat=a-corriger'],
    ['what was written keeps its period', { vue: 'production', days: '7' }, '?vue=ecrites&days=7'],
    ['the Google profile opens its reviews', { vue: 'fiche' }, '#avis'],
    ['an unknown view opens the screen', { vue: 'constructor' }, ''],
  ])('%s', async (_name, search, rest) => {
    await expect(open(search)).rejects.toThrow(new Error(`redirect /sites/site-1/resultats${rest}`))
  })
})
