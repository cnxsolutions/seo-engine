// The addresses « Pages » took over (U4): a bookmark or an old e-mail still opens what it showed.

import { describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  redirect: (address: string) => { throw new Error(`redirect ${address}`) },
}))

import Calendar from './[id]/calendrier/page'
import Existing from './[id]/existing/page'
import Publication from './[id]/publication/page'

const open = (page: typeof Calendar, search: Record<string, string> = {}) =>
  page({ params: Promise.resolve({ id: 'site-1' }), searchParams: Promise.resolve(search) })

describe('the addresses « Pages » took over', () => {
  it.each([
    ['the calendar opens the month', Calendar, {}, '/sites/site-1/pages?vue=calendrier'],
    ['the publication queue opens the list', Publication, {}, '/sites/site-1/pages'],
    ['what was written opens the list', Publication, { canal: 'generation' }, '/sites/site-1/pages'],
    ['the posts of the Google profile open theirs', Publication, { canal: 'fiche' }, '/sites/site-1/pages?vue=fiche'],
    ['the pages found on the site keep their search', Existing, { q: 'devis' }, '/sites/site-1/pages?q=devis&vue=site'],
  ])('%s', async (_name, page, search, address) => {
    await expect(open(page, search)).rejects.toThrow(new Error(`redirect ${address}`))
  })
})
