// ─────────────────────────────────────────────────────────────────────────────
// Sujet de remplacement, le service — tests (L13, PLAN-6)
// SEO Engine - Planning
// ─────────────────────────────────────────────────────────────────────────────
//
// Le choix du sujet et ses gardes sont reels (chooseSubjects, planningReader) ;
// le plan, la file, la connaissance du site, le modele et l'ecriture en base
// sont des doublures. La fonction SQL est prouvee contre le Supabase local
// (db/replace-slot-subject.db.test.ts, db/plan-from-subjects.db.test.ts).

import { describe, expect, it } from 'vitest'
import type { ReplaceSlotSubjectOutcome, ReplaceSlotSubjectParams } from '@/lib/scheduler/editorial'
import type { Campaign, PlanItemBrief, ReplacedSubject } from '@/lib/types'
import { CAMPAIGN, briefItem, knowledgeOf, pageEntry, siteWith, subject } from './planning.fixture'
import {
  MAX_BRIEFS_PER_REPLACEMENT,
  replaceTakenSubject,
  subjectTakenBeforeWriting,
  type ReplacementDeps,
  type ReplaceTakenSubjectInput,
} from './replacement'
import type { TakenSubject } from './replacement-subject'
import type { PlannableSubject } from './subject-queue'
import type { PlannedPage } from './brief-plan'

const NOW = new Date('2026-12-28T11:40:00.000Z')
const REFUSED = briefItem('plombier urgence troyes', { id: 'item-refused', subject_id: 'subject-refused' })
const TAKEN: TakenSubject = { keyword: REFUSED.target_keyword, codes: ['TITLE_NEAR_DUPLICATE'], pages: ['/plombier-troyes'] }
const REASON = '« plombier urgence troyes » est déjà couvert par /plombier-troyes (titre quasi identique).'
const QUEUE = [subject('fuite eau troyes'), subject('chauffe eau troyes'), subject('robinet troyes')]

interface Recorder extends ReplacementDeps {
  pages: PlannedPage[]
  replaced: ReplaceSlotSubjectParams[]
  covered: Array<{ subjectId: string; path: string | null; evidence: readonly string[] }>
  knowledgeReads: number
}

function deps(options: {
  plan?: PlanItemBrief[] | null
  queue?: PlannableSubject[]
  brief?: (page: PlannedPage, call: number) => PlanItemBrief | null
  replace?: (params: ReplaceSlotSubjectParams, call: number) => ReplaceSlotSubjectOutcome
} = {}): Recorder {
  const recorder: Recorder = {
    pages: [],
    replaced: [],
    covered: [],
    knowledgeReads: 0,
    getPlan: async (planId) => (options.plan === null ? null : { id: planId, cycle_ends_at: null, items: options.plan ?? [REFUSED] }),
    loadQueue: async () => options.queue ?? QUEUE,
    loadKnowledge: async () => {
      recorder.knowledgeReads++
      return knowledgeOf()
    },
    writeBrief: async (_knowledge, page) => {
      recorder.pages.push(page)
      if (options.brief) return options.brief(page, recorder.pages.length)
      return briefItem(page.keyword, { scheduled_date: page.day, subject_id: page.subject?.id })
    },
    replace: async (params) => {
      recorder.replaced.push(params)
      return options.replace ? options.replace(params, recorder.replaced.length) : 'replaced'
    },
    cover: async (_campaignId, subjectId, path, evidence) => {
      recorder.covered.push({ subjectId, path, evidence })
    },
    now: () => NOW,
  }
  return recorder
}

function input(overrides: Partial<ReplaceTakenSubjectInput> = {}): ReplaceTakenSubjectInput {
  return {
    campaign: CAMPAIGN,
    slot: { id: 'slot-1', plan_item_id: 'item-refused', scheduled_date: '2026-12-28', subject_id: 'subject-refused' },
    refusedBrief: REFUSED,
    taken: TAKEN,
    expectedStatus: 'failed',
    generationId: 'gen-refused',
    ...overrides,
  }
}

describe('replaceTakenSubject', () => {
  it('gives the slot the best validated subject that is free, with the trace of the one it leaves', async () => {
    const stub = deps()
    expect(await replaceTakenSubject(input(), stub)).toEqual({
      kind: 'replaced',
      keyword: 'fuite eau troyes',
      note: `Sujet remplacé : ${REASON} Nouvelle requête : « fuite eau troyes ».`,
    })
    expect(stub.replaced).toEqual([
      {
        planId: 'plan-1',
        slotId: 'slot-1',
        oldItemId: 'item-refused',
        expectedStatus: 'failed',
        generationId: 'gen-refused',
        note: expect.any(String),
        newItem: expect.objectContaining({
          target_keyword: 'fuite eau troyes',
          scheduled_date: '2026-12-28',
          subject_id: 'subject-fuite eau troyes',
          replaced_subjects: [{ keyword: TAKEN.keyword, reason: REASON, replaced_at: NOW.toISOString() }],
        }),
      },
    ])
  })

  it('the subject it leaves is covered: the queue will not offer it again', async () => {
    const stub = deps()
    await replaceTakenSubject(input(), stub)
    expect(stub.covered).toEqual([{ subjectId: 'subject-refused', path: '/plombier-troyes', evidence: [REASON] }])
  })

  it('a subject another page of the cycle aims at is not proposed', async () => {
    const stub = deps({ plan: [REFUSED, briefItem('fuites eau troyes')] })
    expect(await replaceTakenSubject(input(), stub)).toMatchObject({ keyword: 'chauffe eau troyes' })
  })

  it('a subject the site carries since its validation leaves the queue on the way', async () => {
    const stub = deps({ queue: [subject('plombier troyes'), ...QUEUE] })
    expect(await replaceTakenSubject(input(), stub)).toMatchObject({ keyword: 'fuite eau troyes' })
    expect(stub.covered.map(({ subjectId }) => subjectId)).toEqual(['subject-refused', 'subject-plombier troyes'])
  })

  it('a model out of reach, or a refused brief: the next subject', async () => {
    for (const first of [() => { throw new Error('OpenAI 429') }, () => briefItem('x', { action: { kind: 'skip', reasons: ['adresse prise'] } }), () => null]) {
      const stub = deps({ brief: (page, call) => (call === 1 ? first() : briefItem(page.keyword)) })
      expect(await replaceTakenSubject(input(), stub)).toMatchObject({ kind: 'replaced', keyword: 'chauffe eau troyes' })
    }
  })

  it(`pays for ${MAX_BRIEFS_PER_REPLACEMENT} briefs at most`, async () => {
    const stub = deps({ brief: () => null })
    expect(await replaceTakenSubject(input(), stub)).toEqual({ kind: 'kept', reason: 'NO_BRIEF' })
    expect(stub.pages).toHaveLength(MAX_BRIEFS_PER_REPLACEMENT)
  })

  it('another slot took this subject meanwhile: the next one', async () => {
    const stub = deps({ replace: (_params, call) => (call === 1 ? 'keyword_taken' : 'replaced') })
    expect(await replaceTakenSubject(input(), stub)).toMatchObject({ kind: 'replaced', keyword: 'chauffe eau troyes' })
  })

  it('the operator moved the slot meanwhile: his gesture wins', async () => {
    const stub = deps({ replace: () => 'slot_moved' })
    expect(await replaceTakenSubject(input(), stub)).toEqual({ kind: 'kept', reason: 'SLOT_MOVED' })
    expect(stub.replaced).toHaveLength(1)
  })
})

describe('replaceTakenSubject — the slot keeps its subject, and nothing is paid', () => {
  const previous: ReplacedSubject[] = ['a b', 'c d'].map((keyword) => ({ keyword, reason: 'r', replaced_at: '2026-12-10T00:00:00.000Z' }))

  it('an empty queue: no subject is made up, and the site is not even read', async () => {
    for (const queue of [[], [subject('fuite eau troyes', { validated: false })]]) {
      const stub = deps({ queue })
      expect(await replaceTakenSubject(input(), stub)).toEqual({ kind: 'kept', reason: 'NO_SUBJECT' })
      expect(stub.knowledgeReads).toBe(0)
      expect(stub.pages).toHaveLength(0)
    }
  })

  it('two replacements per slot at most (decision of 11/12)', async () => {
    const stub = deps()
    const outcome = await replaceTakenSubject(input({ refusedBrief: { ...REFUSED, replaced_subjects: previous } }), stub)
    expect(outcome).toEqual({ kind: 'kept', reason: 'CAP_REACHED' })
    expect(stub.pages).toHaveLength(0)
    // The subject is taken all the same.
    expect(stub.covered).toHaveLength(1)
  })

  it('the second replacement keeps the trace of the first, and does not come back to it', async () => {
    const first = { ...previous[0], keyword: 'fuite eau troyes' }
    const stub = deps()
    const outcome = await replaceTakenSubject(input({ refusedBrief: { ...REFUSED, replaced_subjects: [first] } }), stub)
    expect(outcome).toMatchObject({ kind: 'replaced', keyword: 'chauffe eau troyes' })
    expect(stub.replaced[0].newItem.replaced_subjects).toEqual([first, expect.objectContaining({ keyword: TAKEN.keyword })])
  })

  it('the subject of a client request is not replaced without the client', async () => {
    const stub = deps()
    const outcome = await replaceTakenSubject(input({ refusedBrief: { ...REFUSED, client_request_id: 'request-1' } }), stub)
    expect(outcome).toEqual({ kind: 'kept', reason: 'CLIENT_REQUEST' })
    expect(stub.covered).toEqual([])
  })

  it('no running cycle, no plan item: nothing to replace', async () => {
    const noCycle = { kind: 'kept', reason: 'NO_CYCLE' }
    expect(await replaceTakenSubject(input({ campaign: { ...CAMPAIGN, current_cycle_id: undefined } as Campaign }), deps())).toEqual(noCycle)
    expect(await replaceTakenSubject(input({ slot: { ...input().slot, plan_item_id: undefined } }), deps())).toEqual(noCycle)
    expect(await replaceTakenSubject(input(), deps({ plan: null }))).toEqual(noCycle)
  })
})

describe('one replacement at a time per campaign', () => {
  it('the second reads the plan again AFTER the first has written', async () => {
    const order: string[] = []
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => { release = resolve })
    const stub = deps()
    const slow: ReplacementDeps = {
      ...stub,
      getPlan: async (planId) => { order.push('plan'); return stub.getPlan(planId) },
      replace: async (params) => {
        order.push(`replace:${params.slotId}`)
        if (params.slotId === 'slot-1') await gate
        return 'replaced'
      },
    }

    const first = replaceTakenSubject(input(), slow)
    const second = replaceTakenSubject(input({ slot: { ...input().slot, id: 'slot-2' } }), slow)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(order).toEqual(['plan', 'replace:slot-1'])
    release()
    await Promise.all([first, second])
    expect(order).toEqual(['plan', 'replace:slot-1', 'plan', 'replace:slot-2'])
  })
})

describe('subjectTakenBeforeWriting', () => {
  const site = siteWith([pageEntry()])

  it('sees a subject a page took since the plan, on the inventory already read', () => {
    expect(subjectTakenBeforeWriting(CAMPAIGN, briefItem('plombier'), site, null)).toMatchObject({
      codes: ['CANNIBALIZATION'],
      pages: ['/plombier-troyes'],
    })
  })

  it('lets a free subject through', () => {
    expect(subjectTakenBeforeWriting(CAMPAIGN, briefItem('fuite eau troyes'), site, null)).toBeNull()
  })
})
