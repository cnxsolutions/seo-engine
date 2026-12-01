// « Relancer » (01/12/2026) — a failed page slot goes back to the planner,
// never one whose page is online, and only through a compare-and-swap.

import { beforeEach, describe, expect, it, vi } from 'vitest'

interface Reply { data: unknown; error: { message: string } | null }

const db = vi.hoisted(() => ({
  slot: null as Record<string, unknown> | null,
  generation: null as Record<string, unknown> | null,
  updated: [{ id: 'slot-1' }] as unknown[],
  updates: [] as Array<{ values: Record<string, unknown>; filters: Array<[string, unknown]> }>,
}))

function table(name: string) {
  const filters: Array<[string, unknown]> = []
  let values: Record<string, unknown> | null = null
  const builder: Record<string, unknown> = {
    select: () => builder,
    update: (next: Record<string, unknown>) => {
      values = next
      return builder
    },
    eq: (column: string, value: unknown) => {
      filters.push([column, value])
      return builder
    },
    maybeSingle: async (): Promise<Reply> => ({ data: name === 'generations' ? db.generation : db.slot, error: null }),
    then: (resolve: (reply: Reply) => unknown) => {
      if (values) db.updates.push({ values, filters })
      return resolve({ data: db.updated, error: null })
    },
  }
  return builder
}

vi.mock('@/lib/supabase', () => ({ createServiceClient: () => ({ from: table }) }))
vi.mock('@/lib/db', () => ({ SITE_SAFE_COLUMNS: 'id' }))

import { retryFailedSlot } from './editorial'

beforeEach(() => {
  db.slot = { id: 'slot-1', status: 'failed', artifact_kind: 'page', generation_id: 'gen-1' }
  db.generation = { status: 'failed', published_url: null }
  db.updated = [{ id: 'slot-1' }]
  db.updates = []
})

describe('retryFailedSlot', () => {
  it('remet le créneau au planificateur, budget neuf, sans pointer vers l’essai raté', async () => {
    expect(await retryFailedSlot('slot-1')).toBe('retried')
    expect(db.updates).toHaveLength(1)
    expect(db.updates[0].values).toMatchObject({ status: 'planned', attempt_count: 0, error_message: null, generation_id: null })
    // Compare-and-swap : seul un créneau encore en échec bascule.
    expect(db.updates[0].filters).toEqual([['id', 'slot-1'], ['status', 'failed']])
  })

  it('refuse un créneau dont la page est en ligne', async () => {
    db.generation = { status: 'failed', published_url: 'https://exemple.fr/page' }
    expect(await retryFailedSlot('slot-1')).toBe('published')
    db.generation = { status: 'published', published_url: null }
    expect(await retryFailedSlot('slot-1')).toBe('published')
    expect(db.updates).toHaveLength(0)
  })

  it('refuse ce qui n’est pas un créneau de page en échec', async () => {
    db.slot = null
    expect(await retryFailedSlot('slot-1')).toBe('not_found')
    db.slot = { id: 'slot-1', status: 'planned', artifact_kind: 'page', generation_id: null }
    expect(await retryFailedSlot('slot-1')).toBe('not_failed')
    db.slot = { id: 'slot-1', status: 'failed', artifact_kind: 'gbp_post', generation_id: null }
    expect(await retryFailedSlot('slot-1')).toBe('not_a_page')
    expect(db.updates).toHaveLength(0)
  })

  it('dit « plus en échec » quand quelqu’un l’a repris entre la lecture et l’écriture', async () => {
    db.updated = []
    expect(await retryFailedSlot('slot-1')).toBe('not_failed')
  })
})
