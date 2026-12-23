// ─────────────────────────────────────────────────────────────────────────────
// Brief plan — the whole flow, model and inventory simulated
// SEO Engine - Planning
// ─────────────────────────────────────────────────────────────────────────────
//
// brief-plan.test.ts locks the pure pieces (decision, prompt, normalisation).
// This file locks how generateBriefPlanWithSignals ASSEMBLES them: what is read
// once, which subjects reach the model, in which order, and what comes back.
// Written before the L4 extraction (docs/cadrage.md § 3.4) so that moving the
// orchestration around cannot change a plan without a test saying so.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GscPlanningSignals } from '@/lib/google/performance'
import type { SerpEvidence } from '@/lib/serp'
import type { QuerySuggestions } from '@/lib/serp/suggest'
import type { InventoryEntry, SiteInventory } from '@/src/core/domain/existing/inventory'
import type { Campaign, PlanItemBrief } from '@/lib/types'

vi.mock('@/lib/ai/provider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai/provider')>()),
  generateJson: vi.fn(),
}))
vi.mock('@/lib/existing/inventory', () => ({ loadSiteInventory: vi.fn() }))
vi.mock('@/lib/keyword-requests/repository', () => ({ listWaitingRequests: vi.fn() }))
vi.mock('@/lib/offer/repository', () => ({ getValidatedOffer: vi.fn() }))

import { generateJson } from '@/lib/ai/provider'
import { loadSiteInventory } from '@/lib/existing/inventory'
import { listWaitingRequests } from '@/lib/keyword-requests/repository'
import { getValidatedOffer } from '@/lib/offer/repository'
import { normalizeOfferFields } from '@/src/core/domain/offer/profile'
import { generateBriefPlanWithSignals } from './brief-plan'

const campaign = {
  id: 'campaign-1',
  site_id: 'site-1',
  name: 'Plomberie',
  business_type: 'plombier',
  business_name: 'Plomberie Dupont',
  keywords: ['plombier', 'debouchage canalisation', 'chauffe-eau'],
  department: 'Aube',
  communes: ['Troyes', 'Sainte-Savine'],
  page_types: ['pillar', 'child'],
  schedule_frequency: 'every_2_days',
  target_length: 900,
  site: { url: 'https://exemple.fr' },
} as unknown as Campaign

function entry(overrides: Partial<InventoryEntry> = {}): InventoryEntry {
  return {
    path: '/plombier-troyes',
    url: 'https://exemple.fr/plombier-troyes',
    title: 'Plombier a Troyes',
    metaDescription: 'Plombier a Troyes, intervention rapide 7j/7.',
    focusKeyword: 'plombier troyes',
    canonicalPath: null,
    noindex: false,
    body: 'Un corps de page deja en ligne.',
    bodyIsExcerpt: true,
    origin: 'crawl',
    coversTopic: true,
    observedAt: '2026-11-20T00:00:00.000Z',
    ...overrides,
  }
}

const site: SiteInventory = {
  siteId: 'site-1',
  entries: [entry()],
  takenPaths: new Set(['/plombier-troyes']),
  freshness: { state: 'fresh', lastCrawledAt: '2026-11-20T00:00:00.000Z', ageDays: 6 },
  crawledCount: 1,
  publishedCount: 0,
  truncated: false,
}

const signals: GscPlanningSignals = {
  available: true,
  windowStart: '2026-08-28',
  windowEnd: '2026-11-25',
  strikingDistance: [],
  lowCtrPages: [],
  deadPages: [],
  cannibalized: [],
  // The chauffe-eau slot is already won (the seed is compared, without its town):
  // it must never reach the model.
  blockedQueries: ['chauffe-eau'],
}

const serpEvidence: SerpEvidence[] = [{
  query: 'plombier troyes',
  fetchedAt: '2026-11-25T08:00:00.000Z',
  competitors: [{
    url: 'https://concurrent.test/plombier-troyes',
    host: 'concurrent.test',
    position: 1,
    wordCount: 1100,
    title: 'Plombier Troyes',
    h1: 'Plombier a Troyes',
    h2s: ['Nos tarifs', 'Zone d intervention'],
    hasFaq: true,
    hasSchema: false,
  }],
  peopleAlsoAsk: ['Combien coute un debouchage de canalisation ?'],
  relatedSearches: ['plombier troyes pas cher'],
  medianWordCount: 1100,
  commonSections: ['Nos tarifs'],
  faqShare: 1,
}]

// What people really type (TYP-7): each keyword the model answers below is one
// of them, so the plan keeps them; a keyword absent from every list is dropped.
const suggestions: QuerySuggestions[] = [{
  query: 'debouchage canalisation troyes',
  google: ['debouchage canalisation troyes prix', 'plombier troyes urgence nuit', 'plombier troyes'],
  bing: ['debouchage canalisation sainte savine'],
  fetchedAt: '2026-11-25T08:00:00.000Z',
}]

/** The model's answer, one item per subject it was sent. */
const answer = {
  items: [
    {
      target_keyword: 'plombier troyes urgence nuit',
      proposed_title: 'Plombier a Troyes la nuit : intervention d urgence',
      proposed_slug: 'plombier-troyes-urgence-nuit',
      outline: ['H2: Quand appeler', 'H2: Tarifs de nuit'],
      estimated_word_count: 1200,
    },
    {
      // Slot 2 is in Sainte-Savine: the town changes at every slot (lib/scheduler/editorial.ts).
      target_keyword: 'debouchage canalisation sainte-savine',
      proposed_title: 'Debouchage de canalisation a Sainte-Savine',
      proposed_slug: 'debouchage-canalisation-sainte-savine',
      outline: ['H2: Les signes', 'H2: Le prix'],
    },
    {
      // Reuses the existing page's keyword: dropped after writing, with its reason.
      target_keyword: 'plombier troyes',
      proposed_title: 'Plombier a Troyes',
      proposed_slug: 'plombier-a-troyes',
    },
  ],
}

/** What does not depend on randomness: ids are UUIDs drawn at each run. */
function stable(items: PlanItemBrief[]) {
  return items.map(({ id, ...rest }) => ({ hasId: typeof id === 'string' && id.length > 0, ...rest }))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-26T10:00:00'))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.mocked(loadSiteInventory).mockResolvedValue(site)
  vi.mocked(generateJson).mockResolvedValue(JSON.stringify(answer))
  // No request waiting: the plans below are those of a campaign nobody asked anything of.
  vi.mocked(listWaitingRequests).mockResolvedValue([])
  // No validated offer sheet: the prompt is the one frozen before M1.
  vi.mocked(getValidatedOffer).mockResolvedValue(null)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.mocked(generateJson).mockReset()
  vi.mocked(loadSiteInventory).mockReset()
  vi.mocked(listWaitingRequests).mockReset()
  vi.mocked(getValidatedOffer).mockReset()
})

describe('generateBriefPlanWithSignals — le plan entier', () => {
  it('lit l existant une fois, ne soumet au modele que les sujets a ecrire, et garde chaque decision', async () => {
    const result = await generateBriefPlanWithSignals({
      campaign,
      cycleDays: 8,
      gscSignals: signals,
      serpEvidence,
      searchSuggestions: suggestions,
    })

    expect(loadSiteInventory).toHaveBeenCalledTimes(1)
    expect(loadSiteInventory).toHaveBeenCalledWith('site-1')
    expect(listWaitingRequests).toHaveBeenCalledWith('campaign-1')
    expect(generateJson).toHaveBeenCalledTimes(1)

    // What the model was asked, and what the plan became: both frozen.
    const [request] = vi.mocked(generateJson).mock.calls[0]
    expect(request.userPrompt).toMatchSnapshot('prompt')
    expect(stable(result.items)).toMatchSnapshot('items')

    expect(result.signals).toBe(signals)
    expect(result.serpEvidence).toBe(serpEvidence)
    expect(result.suggestions).toBe(suggestions)
    expect(result.items.every((item) => item.id)).toBe(true)
  })

  it('lit la fiche offre validee de la campagne et la donne au modele (M1, OFF-3)', async () => {
    vi.mocked(getValidatedOffer).mockResolvedValue(normalizeOfferFields({
      services: [{ name: 'Débouchage de canalisations', audience: 'particuliers' }],
      exclusions: ['Chauffage'],
    }))

    await generateBriefPlanWithSignals({ campaign, cycleDays: 8, gscSignals: signals, serpEvidence, searchSuggestions: suggestions })

    expect(getValidatedOffer).toHaveBeenCalledWith('campaign-1')
    const [request] = vi.mocked(generateJson).mock.calls[0]
    expect(request.userPrompt).toContain('- Services : Débouchage de canalisations (pour : particuliers)')
    expect(request.userPrompt).toContain('- Ne fait pas : Chauffage')
  })

  it('n ouvre pas le modele quand tous les sujets sont ecartes', async () => {
    // An empty site: a page resembling the subject would turn it into a distinct angle, not a skip.
    vi.mocked(loadSiteInventory).mockResolvedValue({ ...site, entries: [], takenPaths: new Set() })
    const blocked: GscPlanningSignals = {
      ...signals,
      blockedQueries: ['plombier', 'debouchage canalisation', 'chauffe-eau'],
    }

    const result = await generateBriefPlanWithSignals({
      campaign,
      cycleDays: 8,
      gscSignals: blocked,
      serpEvidence: [],
      searchSuggestions: [],
    })

    expect(generateJson).not.toHaveBeenCalled()
    expect(result.items.length).toBeGreaterThan(0)
    expect(result.items.every((item) => item.action?.kind === 'skip')).toBe(true)
  })

  it('sans calendrier (frequence manuelle), ne lit ni ne paie rien de plus', async () => {
    const result = await generateBriefPlanWithSignals({
      campaign: { ...campaign, schedule_frequency: 'manual' } as Campaign,
      cycleDays: 8,
      gscSignals: null,
      serpEvidence: [],
      searchSuggestions: [],
    })

    expect(result.items).toEqual([])
    expect(generateJson).not.toHaveBeenCalled()
  })

  it('les demandes du client prennent les premiers creneaux, avant la rotation (§ 3.5)', async () => {
    vi.mocked(listWaitingRequests).mockResolvedValue([
      { id: 'req-fuite', keyword: 'recherche de fuite', city: null, desired_by: null, created_at: '2026-11-20T10:00:00Z', deferred_cycles: 0 },
      { id: 'req-adoucisseur', keyword: 'adoucisseur d eau', city: 'Sainte-Savine', desired_by: '2026-12-10', created_at: '2026-11-24T10:00:00Z', deferred_cycles: 1 },
    ])
    vi.mocked(generateJson).mockResolvedValue(JSON.stringify({
      // One answer per subject sent, in order: the request first, then the rotation.
      items: [
        { target_keyword: 'adoucisseur d eau sainte-savine', proposed_slug: 'adoucisseur-eau-sainte-savine' },
        { target_keyword: 'plombier troyes urgence nuit', proposed_slug: 'plombier-troyes-urgence-nuit' },
        { target_keyword: 'plombier sainte-savine depannage', proposed_slug: 'plombier-sainte-savine-depannage' },
      ],
    }))

    const result = await generateBriefPlanWithSignals({
      campaign,
      cycleDays: 8,
      gscSignals: signals,
      serpEvidence: [],
      searchSuggestions: [],
    })

    // 4 creneaux : une demande au plus (un tiers), sur le premier creneau — il n'y a plus de
    // pilier a garder (M2) — et la plus pressee d'abord (une date souhaitee passe avant l'anciennete).
    const [first, second] = result.items
    expect(second.client_request_id).toBeUndefined()
    expect(first).toMatchObject({
      client_request_id: 'req-adoucisseur',
      page_type: 'child',
      target_city: 'Sainte-Savine',
      target_keyword: 'adoucisseur d eau sainte-savine',
    })
    expect(result.items.filter((item) => item.client_request_id)).toHaveLength(1)

    // Le modele sait quel creneau vient du client, et qu'il doit en garder la recherche.
    const [request] = vi.mocked(generateJson).mock.calls[0]
    expect(request.userPrompt).toContain('"demande_client": true')
    expect(request.userPrompt).toContain('"target_keyword_seed": "adoucisseur d eau"')
    expect(request.userPrompt).toContain('Creneaux marques "demande_client"')
  })

  it('ecarte un mot-cle que personne ne tape, et dit d ou vient chaque mot-cle retenu (TYP-7)', async () => {
    vi.mocked(generateJson).mockResolvedValue(JSON.stringify({
      items: [
        { ...answer.items[0] },
        { ...answer.items[1], target_keyword: 'canalisation bouchee sainte-savine solutions', proposed_slug: 'canalisation-bouchee-solutions' },
      ],
    }))

    const result = await generateBriefPlanWithSignals({ campaign, cycleDays: 8, gscSignals: signals, serpEvidence, searchSuggestions: suggestions })
    const kept = result.items.find((item) => item.target_keyword === 'plombier troyes urgence nuit')
    const invented = result.items.find((item) => item.rationale.includes('canalisation bouchee'))

    expect(kept?.action?.kind).toBe('create')
    expect(kept?.rationale).toContain('Mot-clé avéré : suggestion de Google ou Bing « plombier troyes urgence nuit ».')
    expect(invented).toMatchObject({ action: { kind: 'skip' }, proposed_slug: '' })
    expect(invented?.rationale).toContain('Aucune recherche réelle ne porte « canalisation bouchee sainte-savine solutions »')
  })

  it('sans aucune recherche reelle lue, aucun creneau du calendrier n est paye ni retenu', async () => {
    const result = await generateBriefPlanWithSignals({
      campaign,
      cycleDays: 8,
      gscSignals: null,
      serpEvidence: [],
      searchSuggestions: [],
    })

    expect(generateJson).not.toHaveBeenCalled()
    expect(result.items.length).toBeGreaterThan(0)
    expect(result.items.every((item) => item.action?.kind === 'skip')).toBe(true)
    expect(result.items[0].rationale).toContain("Aucune recherche réelle n'a pu être lue pour ce plan")
  })

  it('une file illisible n empeche pas le plan : il s ecrit sans elle', async () => {
    vi.mocked(listWaitingRequests).mockRejectedValue(new Error('base injoignable'))
    const result = await generateBriefPlanWithSignals({ campaign, cycleDays: 8, gscSignals: signals, serpEvidence, searchSuggestions: suggestions })
    expect(result.items.length).toBe(4)
    expect(result.items.some((item) => item.client_request_id)).toBe(false)
  })
})
