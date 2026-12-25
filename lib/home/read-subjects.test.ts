// The queries run against the local Supabase (db/writing.db.test.ts).

import { describe, expect, it } from 'vitest'
import { briefItem } from '@/lib/planning/planning.fixture'
import { upcomingPages } from './read-subjects'

const slot = (extra: Partial<Parameters<typeof upcomingPages>[0][number]> = {}) => ({
  id: 's1', status: 'planned' as const, scheduled_date: '2026-12-26', target_keyword: 'plombier troyes', subject_id: 'sujet', plan_item_id: null, ...extra,
})

describe('upcomingPages', () => {
  it('says what the page will be', () => {
    const item = briefItem('plombier troyes', { id: 'item', proposed_title: 'Plombier à Troyes', proposed_slug: 'plombier-troyes', outline: ['H2: Tarifs'] })
    expect(upcomingPages([slot({ plan_item_id: 'item' })], [item], true)).toEqual([{
      id: 's1', keyword: 'plombier troyes', day: '2026-12-26', state: 'planned', fromClient: false,
      brief: { title: 'Plombier à Troyes', path: '/plombier-troyes', outline: ['H2: Tarifs'] },
    }])
    expect(upcomingPages([slot({ plan_item_id: 'parti' })], [item], true)[0].brief).toBeNull()
  })

  it('leaves out, once the campaign is paused, the pages nobody chose: resuming removes them', () => {
    const old = slot({ subject_id: null })
    expect(upcomingPages([old], [], true)).toHaveLength(1)
    expect(upcomingPages([old], [], false)).toEqual([])
    const asked = briefItem('plombier troyes', { id: 'item', client_request_id: 'demande' })
    expect(upcomingPages([{ ...old, plan_item_id: 'item' }], [asked], false)).toMatchObject([{ fromClient: true }])
  })

  it('has nothing to say of a page online or set aside', () => {
    expect(upcomingPages([slot({ status: 'published' }), slot({ status: 'skipped' })], [], true)).toEqual([])
  })
})
