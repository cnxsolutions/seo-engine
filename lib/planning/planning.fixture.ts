// ─────────────────────────────────────────────────────────────────────────────
// What the planning tests share: a plumber of Troyes, his site, his subjects
// SEO Engine - Planning — tests only
// ─────────────────────────────────────────────────────────────────────────────

import { townsOf } from '@/src/core/domain/keywords/towns'
import type { InventoryEntry, SiteInventory } from '@/src/core/domain/existing/inventory'
import type { Campaign, PlanItemBrief } from '@/lib/types'
import type { PlanningKnowledge } from './brief-plan'
import type { PlannableSubject } from './subject-queue'

export const CAMPAIGN = {
  id: 'campaign-1',
  site_id: 'site-1',
  name: 'Plomberie',
  business_type: 'plombier',
  business_name: 'Plomberie Dupont',
  keywords: ['plombier'],
  department: 'Aube',
  communes: ['Troyes', 'Sainte-Savine'],
  schedule_frequency: 'every_2_days',
  target_length: 900,
  current_cycle_id: 'plan-1',
  site: { url: 'https://exemple.fr' },
} as unknown as Campaign

export function pageEntry(overrides: Partial<InventoryEntry> = {}): InventoryEntry {
  return {
    path: '/plombier-troyes',
    url: 'https://exemple.fr/plombier-troyes',
    title: 'Plombier à Troyes',
    metaDescription: null,
    focusKeyword: 'plombier troyes',
    canonicalPath: null,
    noindex: false,
    body: '',
    bodyIsExcerpt: true,
    origin: 'crawl',
    coversTopic: true,
    observedAt: '2026-12-20T00:00:00.000Z',
    ...overrides,
  }
}

export function siteWith(entries: readonly InventoryEntry[]): SiteInventory {
  return {
    siteId: 'site-1',
    entries,
    takenPaths: new Set(entries.map((entry) => entry.path)),
    freshness: { state: 'fresh', lastCrawledAt: '2026-12-20T00:00:00.000Z', ageDays: 1 },
    crawledCount: entries.length,
    publishedCount: 0,
    truncated: false,
  }
}

export function subject(main_keyword: string, overrides: Partial<PlannableSubject> = {}): PlannableSubject {
  return {
    id: `subject-${main_keyword}`,
    main_keyword,
    intent: 'transactional',
    volume_low: 100,
    volume_high: 1000,
    volume_source: 'google_ads',
    score: 60,
    variants: [],
    validated: true,
    ...overrides,
  }
}

export function knowledgeOf(overrides: Partial<PlanningKnowledge> = {}): PlanningKnowledge {
  const inventory = overrides.inventory ?? siteWith([pageEntry()])
  return {
    campaign: CAMPAIGN,
    inventory,
    stats: [],
    towns: townsOf(['Troyes', 'Sainte-Savine', 'Reims']),
    cities: ['Troyes', 'Sainte-Savine'],
    offer: null,
    takenPaths: new Set(inventory.takenPaths),
    takenKeywords: [],
    ...overrides,
  }
}

export function briefItem(target_keyword: string, overrides: Partial<PlanItemBrief> = {}): PlanItemBrief {
  return {
    id: `item-${target_keyword}`,
    scheduled_date: '2026-12-28',
    page_type: 'child',
    priority: 'medium',
    target_city: 'Troyes',
    target_keyword,
    secondary_keywords: [],
    search_intent: 'transactionnelle',
    proposed_title: target_keyword,
    proposed_slug: target_keyword.replace(/\s+/g, '-'),
    page_goal: '',
    outline: [],
    seo_rules: [],
    required_entities: [],
    internal_link_targets: [],
    competitor_insights: [],
    estimated_word_count: 900,
    rationale: '',
    action: { kind: 'create', slug: { status: 'free' } },
    ...overrides,
  }
}
