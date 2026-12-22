// ─────────────────────────────────────────────────────────────────────────────
// Sujet de remplacement, le service — tests (L13)
// SEO Engine - Planning
// ─────────────────────────────────────────────────────────────────────────────
//
// La decision et les gardes sont reelles (decideForSlot, replacementCandidates) ;
// le plan, la connaissance du site, le modele et l'ecriture en base sont des
// doublures. La fonction SQL elle-meme est prouvee contre le Supabase local
// (db/replace-slot-subject.db.test.ts).

import { describe, expect, it } from 'vitest'
import type { PlanningKnowledge, PlannedSubject } from '@/lib/planning/brief-plan'
import type { ReplaceSlotSubjectParams, ReplaceSlotSubjectOutcome } from '@/lib/scheduler/editorial'
import type { Campaign, PlanItemBrief, ReplacedSubject } from '@/lib/types'
import type { InventoryEntry, SiteInventory } from '@/src/core/domain/existing/inventory'
import {
  MAX_BRIEFS_PER_REPLACEMENT,
  replaceTakenSubject,
  subjectTakenBeforeWriting,
  type ReplacementDeps,
  type ReplaceTakenSubjectInput,
} from './replacement'
import type { TakenSubject } from './replacement-subject'

// ─── Fixtures ───────────────────────────────────────────────────────────────

const campaign = {
  id: 'campaign-cnx',
  site_id: 'site-cnx',
  name: 'Leads artisans',
  business_type: 'agence web',
  business_name: 'CNX Solutions',
  keywords: ['génération de leads artisans', 'site internet artisan'],
  department: '',
  communes: [],
  current_cycle_id: 'plan-1',
  target_length: 1200,
  site: { url: 'https://cnx-solutions.fr' },
} as unknown as Campaign

function entry(overrides: Partial<InventoryEntry>): InventoryEntry {
  return {
    path: '/x',
    url: 'https://cnx-solutions.fr/x',
    title: null,
    metaDescription: null,
    focusKeyword: null,
    canonicalPath: null,
    noindex: false,
    body: '',
    bodyIsExcerpt: true,
    origin: 'engine',
    coversTopic: true,
    observedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  }
}

const SITE: SiteInventory = (() => {
  const entries = [
    entry({ path: '/generation-leads-artisans-strategies', title: 'Génération de leads pour artisans : stratégies efficaces', focusKeyword: 'génération leads artisans' }),
    entry({ path: '/obtenir-leads-travaux-qualifies', title: 'Obtenir des leads travaux qualifiés', focusKeyword: 'obtenir leads travaux qualifiés' }),
  ]
  return {
    siteId: 'site-cnx',
    entries,
    takenPaths: new Set(entries.map(item => item.path)),
    freshness: { state: 'fresh', lastCrawledAt: '2026-12-10T00:00:00.000Z', ageDays: 1 },
    crawledCount: entries.length,
    publishedCount: 0,
    truncated: false,
  }
})()

function knowledge(): PlanningKnowledge {
  return {
    campaign,
    inventory: SITE,
    takenPaths: new Set(SITE.takenPaths),
    existingSlugs: SITE.entries.map(item => item.path.slice(1)),
    existingKeywords: SITE.entries.map(item => (item.focusKeyword ?? '').toLowerCase()),
    signals: null,
    serpEvidence: [],
    suggestions: [],
    cityTokens: [],
    departments: new Map(),
    offer: null,
  }
}

const REFUSED: PlanItemBrief = {
  id: 'item-refused',
  scheduled_date: '2026-12-11',
  page_type: 'child',
  priority: 'medium',
  target_city: '',
  target_keyword: 'génération de leads pour artisans du bâtiment',
  secondary_keywords: [],
  search_intent: 'informationnelle',
  proposed_title: 'Génération de leads pour artisans du bâtiment',
  proposed_slug: 'generation-leads-artisans-batiment',
  page_goal: '',
  outline: [],
  seo_rules: [],
  required_entities: [],
  internal_link_targets: [],
  competitor_insights: [],
  estimated_word_count: 1200,
  rationale: '',
}

const TAKEN: TakenSubject = {
  keyword: REFUSED.target_keyword,
  codes: ['TITLE_NEAR_DUPLICATE'],
  pages: ['/generation-leads-artisans-strategies'],
  research: {
    relatedSearches: ['acheter des leads travaux', 'comment trouver des chantiers artisan'],
    suggestions: [],
    questions: [],
  },
}

const NOW = new Date('2026-12-11T11:40:00.000Z')

/** Le brief que le modele rendrait : le sujet seme, ou ce que `answer` impose. */
function briefFor(subject: PlannedSubject, answer: Partial<PlanItemBrief> = {}): PlanItemBrief {
  return {
    ...REFUSED,
    id: `item-${subject.seedKeyword}`,
    target_keyword: subject.seedKeyword,
    proposed_slug: subject.seedKeyword.replace(/\s+/g, '-'),
    action: { kind: 'create', slug: { status: 'free', slug: subject.seedKeyword.replace(/\s+/g, '-') } } as PlanItemBrief['action'],
    ...answer,
  }
}

interface Recorder extends ReplacementDeps {
  briefs: PlannedSubject[]
  replaced: ReplaceSlotSubjectParams[]
  plans: number
}

function deps(options: {
  plan?: PlanItemBrief[] | null
  brief?: (subject: PlannedSubject, call: number) => PlanItemBrief | null | Promise<PlanItemBrief | null>
  replace?: (params: ReplaceSlotSubjectParams, call: number) => ReplaceSlotSubjectOutcome | Promise<ReplaceSlotSubjectOutcome>
} = {}): Recorder {
  const recorder: Recorder = {
    briefs: [],
    replaced: [],
    plans: 0,
    getPlan: async (planId) => {
      recorder.plans++
      return options.plan === null ? null : { id: planId, cycle_ends_at: null, items: options.plan ?? [REFUSED] }
    },
    loadKnowledge: async () => knowledge(),
    writeBrief: async (_knowledge, subject) => {
      recorder.briefs.push(subject)
      return options.brief ? options.brief(subject, recorder.briefs.length) : briefFor(subject)
    },
    replace: async (params) => {
      recorder.replaced.push(params)
      return options.replace ? options.replace(params, recorder.replaced.length) : 'replaced'
    },
    now: () => NOW,
  }
  return recorder
}

function input(overrides: Partial<ReplaceTakenSubjectInput> = {}): ReplaceTakenSubjectInput {
  return {
    campaign,
    slot: { id: 'slot-1', plan_item_id: 'item-refused', scheduled_date: '2026-12-11', page_type: 'child', target_city: '', generation_id: 'gen-refused' },
    refusedBrief: REFUSED,
    taken: TAKEN,
    expectedStatus: 'failed',
    generationId: 'gen-refused',
    ...overrides,
  }
}

// ─── Le chemin heureux ──────────────────────────────────────────────────────

describe('replaceTakenSubject', () => {
  it('pose un brief neuf sur la premiere requete libre, avec la trace du sujet abandonne', async () => {
    const stub = deps()
    const outcome = await replaceTakenSubject(input(), stub)

    expect(outcome).toEqual({
      kind: 'replaced',
      keyword: 'acheter des leads travaux',
      source: 'recherche',
      note: 'Sujet remplacé : « génération de leads pour artisans du bâtiment » est déjà couvert par ' +
        '/generation-leads-artisans-strategies (titre quasi identique). Nouvelle requête : « acheter des leads travaux ».',
    })
    expect(stub.briefs).toHaveLength(1)
    // Le brief est ecrit contre la page qui a bloque : le modele la voit, comme un angle distinct du plan.
    expect(stub.briefs[0].avoid?.path).toBe('/generation-leads-artisans-strategies')

    expect(stub.replaced).toHaveLength(1)
    const [call] = stub.replaced
    expect(call).toMatchObject({
      planId: 'plan-1',
      slotId: 'slot-1',
      oldItemId: 'item-refused',
      expectedStatus: 'failed',
      generationId: 'gen-refused',
    })
    expect(call.newItem).toMatchObject({ target_keyword: 'acheter des leads travaux', scheduled_date: '2026-12-11' })
    expect(call.newItem.replaced_subjects).toEqual<ReplacedSubject[]>([{
      keyword: 'génération de leads pour artisans du bâtiment',
      reason: '« génération de leads pour artisans du bâtiment » est déjà couvert par /generation-leads-artisans-strategies (titre quasi identique).',
      replaced_at: NOW.toISOString(),
    }])
  })

  it('avant redaction : le creneau tout juste reclame, sans generation', async () => {
    const stub = deps()
    await replaceTakenSubject(input({ expectedStatus: 'generating', generationId: null, taken: { ...TAKEN, research: undefined } }), stub)
    // Sans fiche de recherche ni suggestion, rien a proposer : aucun brief n'est paye.
    expect(stub.briefs).toHaveLength(0)
    expect(stub.replaced).toHaveLength(0)
  })

  it('un brief que les gardes ecartent passe a la requete suivante', async () => {
    const stub = deps({
      brief: (subject, call) => call === 1
        ? briefFor(subject, { action: { kind: 'skip', reasons: ['angle non distinct'] } })
        : briefFor(subject),
    })
    const outcome = await replaceTakenSubject(input(), stub)
    expect(outcome).toMatchObject({ kind: 'replaced', keyword: 'comment trouver des chantiers artisan' })
  })

  it('un modele injoignable ne fait pas tomber le remplacement : requete suivante', async () => {
    const stub = deps({
      brief: (subject, call) => {
        if (call === 1) throw new Error('OpenAI 429')
        return briefFor(subject)
      },
    })
    expect(await replaceTakenSubject(input(), stub)).toMatchObject({ kind: 'replaced', keyword: 'comment trouver des chantiers artisan' })
  })

  it(`paie au plus ${MAX_BRIEFS_PER_REPLACEMENT} briefs, puis garde le sujet`, async () => {
    const stub = deps({ brief: (subject) => briefFor(subject, { action: { kind: 'skip', reasons: ['non'] } }) })
    const outcome = await replaceTakenSubject(input({
      taken: { ...TAKEN, research: { relatedSearches: ['acheter des leads travaux', 'comment trouver des chantiers artisan', 'devis site internet artisan'], suggestions: [], questions: [] } },
    }), stub)
    expect(outcome).toEqual({ kind: 'kept', reason: 'NO_BRIEF' })
    expect(stub.briefs).toHaveLength(MAX_BRIEFS_PER_REPLACEMENT)
    expect(stub.replaced).toHaveLength(0)
  })

  it('un autre creneau a pris ce mot-cle entre-temps : requete suivante', async () => {
    const stub = deps({ replace: (_params, call) => (call === 1 ? 'keyword_taken' : 'replaced') })
    expect(await replaceTakenSubject(input(), stub)).toMatchObject({ kind: 'replaced', keyword: 'comment trouver des chantiers artisan' })
  })

  it("l'operateur a relance le creneau pendant la redaction : son geste l'emporte", async () => {
    const stub = deps({ replace: () => 'slot_moved' })
    expect(await replaceTakenSubject(input(), stub)).toEqual({ kind: 'kept', reason: 'SLOT_MOVED' })
    expect(stub.replaced).toHaveLength(1)
  })
})

// ─── Ce qui garde le sujet, sans rien payer ─────────────────────────────────

describe('replaceTakenSubject — sorties sans depense', () => {
  it(`deux remplacements au plus par creneau (decision du 11/12)`, async () => {
    const previous: ReplacedSubject[] = [
      { keyword: 'a b', reason: 'r', replaced_at: '2026-12-10T00:00:00.000Z' },
      { keyword: 'c d', reason: 'r', replaced_at: '2026-12-10T01:00:00.000Z' },
    ]
    const stub = deps()
    expect(await replaceTakenSubject(input({ refusedBrief: { ...REFUSED, replaced_subjects: previous } }), stub))
      .toEqual({ kind: 'kept', reason: 'CAP_REACHED' })
    expect(stub.plans).toBe(0)
  })

  it('le second remplacement garde la trace du premier, et ne revient pas a son sujet', async () => {
    const first: ReplacedSubject = { keyword: 'acheter des leads travaux', reason: 'r', replaced_at: '2026-12-10T00:00:00.000Z' }
    const stub = deps()
    const outcome = await replaceTakenSubject(input({ refusedBrief: { ...REFUSED, replaced_subjects: [first] } }), stub)
    expect(outcome).toMatchObject({ kind: 'replaced', keyword: 'comment trouver des chantiers artisan' })
    expect(stub.replaced[0].newItem.replaced_subjects).toHaveLength(2)
    expect(stub.replaced[0].newItem.replaced_subjects?.[0]).toEqual(first)
  })

  it("le sujet d'une demande de client ne se remplace pas sans lui", async () => {
    const stub = deps()
    expect(await replaceTakenSubject(input({ refusedBrief: { ...REFUSED, client_request_id: 'req-1' } }), stub))
      .toEqual({ kind: 'kept', reason: 'CLIENT_REQUEST' })
    expect(stub.plans).toBe(0)
  })

  it('sans cycle en cours, ou sans item de plan, rien a remplacer', async () => {
    expect(await replaceTakenSubject(input({ campaign: { ...campaign, current_cycle_id: undefined } as Campaign }), deps()))
      .toEqual({ kind: 'kept', reason: 'NO_CYCLE' })
    expect(await replaceTakenSubject(input({ slot: { ...input().slot, plan_item_id: undefined } }), deps()))
      .toEqual({ kind: 'kept', reason: 'NO_CYCLE' })
    expect(await replaceTakenSubject(input(), deps({ plan: null }))).toEqual({ kind: 'kept', reason: 'NO_CYCLE' })
  })

  it('aucune requete libre du metier : aucun brief paye', async () => {
    const stub = deps()
    const outcome = await replaceTakenSubject(input({
      taken: { ...TAKEN, research: { relatedSearches: ['meteo paris', 'leads artisans btp'], suggestions: [], questions: [] } },
    }), stub)
    expect(outcome).toEqual({ kind: 'kept', reason: 'NO_CANDIDATE' })
    expect(stub.briefs).toHaveLength(0)
  })

  it('une requete deja visee par un autre creneau du cycle n est pas proposee', async () => {
    const sibling: PlanItemBrief = { ...REFUSED, id: 'item-sibling', target_keyword: 'acheter des leads travaux', proposed_slug: 'acheter-leads-travaux' }
    const stub = deps({ plan: [REFUSED, sibling] })
    expect(await replaceTakenSubject(input(), stub)).toMatchObject({ kind: 'replaced', keyword: 'comment trouver des chantiers artisan' })
  })
})

describe('un remplacement a la fois par campagne', () => {
  it('le second relit le plan APRES l ecriture du premier', async () => {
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
  it('voit le sujet deja couvert, sur l inventaire deja lu', () => {
    const brief = { ...REFUSED, target_keyword: 'obtenir des leads travaux qualifiés' }
    expect(subjectTakenBeforeWriting(campaign, brief, SITE, null)).toMatchObject({
      codes: ['CANNIBALIZATION'],
      pages: ['/obtenir-leads-travaux-qualifies'],
    })
  })

  it('laisse passer un sujet libre', () => {
    expect(subjectTakenBeforeWriting(campaign, { ...REFUSED, target_keyword: 'acheter des leads travaux' }, SITE, null)).toBeNull()
  })
})
