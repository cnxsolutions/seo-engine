import { describe, expect, it } from 'vitest'
import type { PlanItemBrief } from '@/lib/types'
import { plansUnchosenPage } from './old-plan'

const item = (overrides: Partial<PlanItemBrief>) => overrides as PlanItemBrief

describe('plansUnchosenPage', () => {
  it('recognises a plan written before the subjects, verdicts or not', () => {
    expect(plansUnchosenPage([item({ target_keyword: 'plombier' })])).toBe(true)
    expect(plansUnchosenPage([item({ subject_id: 's1' }), item({ action: { kind: 'create', slug: { status: 'free' } } as PlanItemBrief['action'] })])).toBe(true)
  })

  it('leaves alone a plan made of subjects, client requests and pages set aside', () => {
    expect(plansUnchosenPage([
      item({ subject_id: 's1' }),
      item({ client_request_id: 'r1' }),
      item({ action: { kind: 'skip', reasons: ['adresse prise'] } }),
    ])).toBe(false)
    expect(plansUnchosenPage([])).toBe(false)
  })
})
