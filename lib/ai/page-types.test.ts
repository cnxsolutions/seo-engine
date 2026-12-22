// ─────────────────────────────────────────────────────────────────────────────
// Page Types Tests
// SEO Engine - Prompt construction, search intent and response normalization
// ─────────────────────────────────────────────────────────────────────────────

import { describe, it, expect } from 'vitest'
import { normalizeOfferFields } from '@/src/core/domain/offer/profile'
import {
  AiOutputError,
  buildLengthPlan,
  buildSearchResearchBlock,
  resolveGenerationLength,
  buildSystemPrompt,
  buildUserPrompt,
  hasBlockingAnomaly,
  normalizeResponse,
  resolveSearchIntent,
  usableExternalLinks,
  type PageTypeGenerateOptions,
} from './page-types'
import { frenchLongDate } from './openai'
import type { PlanItemBrief } from '@/lib/types'
import type { SearchResearch } from '@/src/core/domain/serp/research'

const baseOptions: PageTypeGenerateOptions = {
  pageType: 'child',
  city: 'Troyes',
  department: 'Aube',
  businessType: 'plombier',
  businessName: 'Plomberie Martin',
  keywords: ['plombier troyes', 'depannage plomberie'],
  siteUrl: 'https://example.fr',
  targetLength: 800,
  enableRag: false,
  // The address is now an INPUT, reserved against the existing site before the
  // first token is spent. These four fields are required precisely so no caller
  // can generate blind again.
  reservedSlug: 'adresse-reservee-plombier-troyes',
  inventoryNeighbours: [],
  action: { kind: 'create' },
  inventoryFreshness: { state: 'fresh', lastCrawledAt: '2026-07-30T00:00:00.000Z', ageDays: 1 },
}

function buildPrompt(overrides: Partial<Parameters<typeof buildUserPrompt>[0]> = {}) {
  return buildUserPrompt({
    pageType: 'child',
    city: 'Troyes',
    department: 'Aube',
    businessType: 'plombier',
    businessName: 'Plomberie Martin',
    keywords: ['plombier troyes'],
    siteUrl: 'https://example.fr',
    adjustedLength: 1200,
    enableExternalLinks: true,
    externalLinkCount: 3,
    minFaq: 3,
    requiredSections: ['hero', 'content', 'parent_link', 'faq', 'cta'],
    competitorNames: [],
    alternativeNames: [],
    // Rendered by lib/existing/prompt-block.ts and inserted verbatim. Empty
    // here: what this suite checks is the rest of the prompt, and the awareness
    // block has its own contract.
    existingAwareness: '',
    searchIntent: 'transactionnelle',
    today: '2026-07-31',
    ...overrides,
  })
}

describe('resolveSearchIntent()', () => {
  it('uses the intent declared in the plan brief', () => {
    expect(resolveSearchIntent('transactionnelle', 'comment reparer une fuite', 'pillar')).toBe('transactionnelle')
    expect(resolveSearchIntent('Commerciale / investigation', 'plombier troyes', 'pillar')).toBe('commerciale')
    expect(resolveSearchIntent('informational', 'devis plombier', 'local_pack')).toBe('informationnelle')
  })

  it('deduces the intent from the target query when the brief says nothing', () => {
    expect(resolveSearchIntent(undefined, 'devis plombier troyes', 'child')).toBe('transactionnelle')
    expect(resolveSearchIntent(undefined, 'meilleur plombier troyes', 'child')).toBe('commerciale')
    expect(resolveSearchIntent(undefined, 'comment reparer une fuite', 'child')).toBe('informationnelle')
    expect(resolveSearchIntent(undefined, 'horaires plombier troyes', 'child')).toBe('navigationnelle')
  })

  it('falls back to the page type default for a neutral query', () => {
    expect(resolveSearchIntent(undefined, 'plombier troyes', 'local_pack')).toBe('transactionnelle')
    expect(resolveSearchIntent(undefined, 'plombier troyes', 'comparative')).toBe('commerciale')
    expect(resolveSearchIntent(undefined, 'plombier troyes', 'pillar')).toBe('informationnelle')
  })

  it('ignores an unreadable declared intent', () => {
    expect(resolveSearchIntent('???', 'devis plombier troyes', 'child')).toBe('transactionnelle')
  })
})

describe('buildLengthPlan()', () => {
  const sections = ['hero', 'introduction', 'context', 'detailed_sections', 'child_links', 'faq', 'cta']

  it('splits the target across the sections', () => {
    const plan = buildLengthPlan(2000, sections)
    const total = plan.reduce((sum, entry) => sum + entry.words, 0)

    expect(plan).toHaveLength(sections.length)
    expect(total).toBeGreaterThanOrEqual(2000 * 0.85)
    expect(total).toBeLessThanOrEqual(2000 * 1.05)
  })

  it('gives the core section the largest budget and never leaves one empty', () => {
    const plan = buildLengthPlan(2000, sections)
    const byName = Object.fromEntries(plan.map((entry) => [entry.section, entry.words]))

    expect(byName.detailed_sections).toBeGreaterThan(byName.hero)
    expect(byName.detailed_sections).toBeGreaterThan(byName.cta)
    for (const entry of plan) {
      expect(entry.words).toBeGreaterThanOrEqual(40)
    }
  })

  it('handles an empty section list', () => {
    expect(buildLengthPlan(1000, [])).toEqual([])
  })
})

describe('buildSystemPrompt()', () => {
  it('carries the factual integrity rules', () => {
    const prompt = buildSystemPrompt('local_pack', 'extra', 'transactionnelle')

    expect(prompt).toContain('INTEGRITE FACTUELLE')
    expect(prompt).toContain('aggregateRating')
    expect(prompt).toMatch(/INTERDICTION d'inventer/)
  })

  it('no longer asks for invented figures or social proof', () => {
    const prompt = buildSystemPrompt('pillar', 'extra', 'informationnelle')

    expect(prompt).not.toContain('Integre des preuves sociales (avis, temoignages, chiffres)')
    expect(prompt).not.toContain('Utilise des donnees concretes, des chiffres')
  })

  it('injects the directives of the qualified intent', () => {
    expect(buildSystemPrompt('child', 'extra', 'transactionnelle')).toContain('INTENTION : TRANSACTIONNELLE')
    expect(buildSystemPrompt('child', 'extra', 'commerciale')).toContain('INTENTION : COMMERCIALE')
    expect(buildSystemPrompt('child', 'extra', 'navigationnelle')).toContain('INTENTION : NAVIGATIONNELLE')
    expect(buildSystemPrompt('child', 'extra', 'informationnelle')).toContain('INTENTION : INFORMATIONNELLE')
  })
})

describe('buildUserPrompt()', () => {
  it('demands a self-contained direct answer right after the H1', () => {
    const prompt = buildPrompt()

    expect(prompt).toContain('BLOC DE REPONSE DIRECTE')
    expect(prompt).toContain('40 a 60 mots')
    expect(prompt).toContain('reponse-directe')
    expect(prompt).toContain('"directAnswer"')
  })

  it('asks for an author entity and publication dates', () => {
    const prompt = buildPrompt()

    expect(prompt).toContain('E-E-A-T')
    expect(prompt).toContain('Plomberie Martin')
    expect(prompt).toContain('2026-07-31')
    expect(prompt).toContain('schemaArticle')
    expect(prompt).toMatch(/N'INVENTE JAMAIS de nom de personne/)
  })

  it('states the qualified intent', () => {
    expect(buildPrompt({ searchIntent: 'commerciale' })).toContain('Intention de recherche qualifiee : commerciale')
  })

  it('budgets the length section by section and repeats the target at the very end', () => {
    const prompt = buildPrompt({ adjustedLength: 1200 })

    expect(prompt).toContain('BUDGET DE LONGUEUR PAR SECTION')
    expect(prompt).toMatch(/- hero : ~\d+ mots/)
    expect(prompt).toContain('RAPPEL FINAL')
    // 70 % of 1200 — the floor the check before publication enforces (GEN-3).
    expect(prompt).toContain('840 mots')

    // The end of a prompt weighs more: the reminder must sit in its last quarter.
    const reminderPosition = prompt.indexOf('RAPPEL FINAL')
    expect(reminderPosition).toBeGreaterThan(prompt.length * 0.75)
  })

  it('forbids NAP data when no Google Business Profile is connected', () => {
    const prompt = buildPrompt()

    expect(prompt).toContain('DONNEES GOOGLE BUSINESS PROFILE: AUCUNE')
    expect(prompt).toMatch(/Aucune adresse, aucun telephone/)
  })

  it('appends the refusal reasons of the previous attempt, last, as a correction list', () => {
    const prompt = buildPrompt({
      revisionFeedback: [
        'FAQ_MINIMUM: 2 question(s) de FAQ (minimum 3 pour une page child) : ajouter des questions.',
        '  ',
        'SCANNABLE: Aucune liste ni tableau dans le contenu : ajouter une liste.',
      ],
    })

    const block = prompt.indexOf('VERSION PRÉCÉDENTE REFUSÉE — CORRIGE IMPÉRATIVEMENT :')
    expect(block).toBeGreaterThan(prompt.indexOf('RAPPEL FINAL'))
    expect(prompt).toContain('- FAQ_MINIMUM: 2 question(s) de FAQ')
    expect(prompt).toContain('- SCANNABLE: Aucune liste ni tableau')
    // Blank lines are not turned into empty bullets.
    expect(prompt).not.toMatch(/\n- \s*\n/)
    expect(prompt).toContain("Ne change ni l'adresse ni le mot-clé principal.")
  })

  it('leaves the prompt untouched when there is nothing to correct', () => {
    expect(buildPrompt({ revisionFeedback: [] })).toBe(buildPrompt())
    expect(buildPrompt()).not.toContain('VERSION PRÉCÉDENTE REFUSÉE')
  })
})

describe('normalizeResponse()', () => {
  const validPayload = {
    title: 'Depannage plomberie urgence a Troyes',
    metaDescription: 'Depannage plomberie a Troyes : intervention rapide par Plomberie Martin.',
    slug: 'depannage-plomberie-urgence-fuite-eau-troyes-centre',
    directAnswer: 'Un plombier intervient a Troyes pour une fuite ou une canalisation bouchee. '
      + 'La prise de contact declenche un diagnostic sur place, puis une reparation immediate '
      + 'quand la piece necessaire est disponible, sinon une mise en securite du logement avant '
      + 'le retour du technicien.',
    htmlContent: '<h1>Plombier Troyes</h1><p>Contenu de la page avec suffisamment de mots pour compter.</p>',
    secondaryKeywords: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
    faqItems: [{ q: 'a', a: 'b' }, { q: 'c', a: 'd' }, { q: 'e', a: 'f' }],
    internalLinks: [{ anchor: 'plomberie', suggestion: 'plomberie-troyes' }],
    schemaLocalBusiness: '{"@type":"LocalBusiness"}',
    schemaFaqPage: '{"@type":"FAQPage"}',
    schemaBreadcrumb: '{"@type":"BreadcrumbList"}',
    schemaArticle: '{"@type":"Article"}',
  }

  it('returns a clean page with no anomaly when everything is there', () => {
    const page = normalizeResponse(validPayload, baseOptions, 800, 'transactionnelle')

    expect(page.anomalies).toEqual([])
    expect(hasBlockingAnomaly(page)).toBe(false)
    expect(page.searchIntent).toBe('transactionnelle')
    expect(page.directAnswer).toContain('Un plombier intervient')
    expect(page.author).toBe('Plomberie Martin')
    expect(page.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(page.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('refuses a response with no article body instead of publishing an empty page', () => {
    expect(() => normalizeResponse({ ...validPayload, htmlContent: '' }, baseOptions, 800, 'transactionnelle'))
      .toThrow(AiOutputError)
    expect(() => normalizeResponse({ title: 'x' }, baseOptions, 800, 'transactionnelle'))
      .toThrow(/htmlContent/)
  })

  it('reports a missing meta description instead of shipping an empty one', () => {
    const page = normalizeResponse({ ...validPayload, metaDescription: '' }, baseOptions, 800, 'transactionnelle')

    expect(page.metaDescription).not.toBe('')
    expect(hasBlockingAnomaly(page)).toBe(true)
    expect(page.anomalies).toContainEqual(
      expect.objectContaining({ field: 'metaDescription', severity: 'blocking' })
    )
  })

  it('reports a missing direct answer as blocking', () => {
    const page = normalizeResponse({ ...validPayload, directAnswer: '' }, baseOptions, 800, 'transactionnelle')

    expect(page.directAnswer).toBeUndefined()
    expect(page.anomalies).toContainEqual(
      expect.objectContaining({ field: 'directAnswer', severity: 'blocking' })
    )
  })

  it('warns when the direct answer is off-target or refers to the rest of the page', () => {
    const short = normalizeResponse({ ...validPayload, directAnswer: 'Trop court.' }, baseOptions, 800, 'transactionnelle')
    expect(short.anomalies).toContainEqual(
      expect.objectContaining({ field: 'directAnswer', severity: 'warning' })
    )

    const referring = normalizeResponse(
      { ...validPayload, directAnswer: `${validPayload.directAnswer} Voir ci-dessous.` },
      baseOptions,
      800,
      'transactionnelle'
    )
    expect(referring.anomalies.some((anomaly) => /autosuffisante/.test(anomaly.reason))).toBe(true)
  })

  it('warns on a thin FAQ, a thin keyword set, missing internal links and missing schemas', () => {
    const page = normalizeResponse(
      {
        ...validPayload,
        faqItems: [],
        secondaryKeywords: ['a'],
        internalLinks: [],
        schemaFaqPage: '',
        schemaArticle: '',
      },
      baseOptions,
      800,
      'transactionnelle'
    )
    const fields = page.anomalies.map((anomaly) => anomaly.field)

    expect(fields).toContain('faqItems')
    expect(fields).toContain('secondaryKeywords')
    expect(fields).toContain('internalLinks')
    expect(fields).toContain('schemaFaqPage')
    expect(fields).toContain('schemaArticle')
    expect(hasBlockingAnomaly(page)).toBe(false)
  })

  it('measures the word count instead of trusting the model', () => {
    const page = normalizeResponse(
      { ...validPayload, estimatedWordCount: 99999 },
      baseOptions,
      800,
      'transactionnelle'
    )

    expect(page.estimatedWordCount).toBe(12)
    expect(page.readingTimeMinutes).toBe(1)
  })

  it('publishes at the RESERVED address, not the one the model or the brief proposed', () => {
    // The regression this locks, and the reason the rule was inverted: the slug
    // used to be rebuilt from whatever came back, AFTER the page was paid for.
    // Three sources disagree here on purpose — the payload says
    // `depannage-plomberie-urgence-fuite-eau-troyes-centre`, the brief says
    // `slug-du-plan-...`, and only `reservedSlug` was checked against the site's
    // existing pages and written to `generations.slug`. Publishing at either of
    // the other two would put this page on top of an address nobody arbitrated.
    const page = normalizeResponse(validPayload, {
      ...baseOptions,
      planBrief: {
        id: 'p1',
        scheduled_date: '2026-07-31',
        page_type: 'child',
        priority: 'high',
        target_city: 'Troyes',
        target_keyword: 'depannage plomberie troyes',
        secondary_keywords: [],
        search_intent: 'transactionnelle',
        proposed_title: 'Titre du plan',
        proposed_slug: 'slug-du-plan-depannage-plomberie-troyes',
        page_goal: 'convertir',
        outline: [],
        seo_rules: [],
        required_entities: [],
        internal_link_targets: [],
        competitor_insights: [],
        estimated_word_count: 800,
        rationale: '',
      },
    }, 800, 'transactionnelle')

    expect(page.slug).toBe(baseOptions.reservedSlug)
    expect(page.slug).not.toBe(validPayload.slug)
    expect(page.slug).not.toBe('slug-du-plan-depannage-plomberie-troyes')
    // The focus keyword still comes from the brief: only the ADDRESS moved.
    expect(page.focusKeyword).toBe('depannage plomberie troyes')
  })
})

// ─── Generation length ───────────────────────────────────────────────────────

describe('resolveGenerationLength', () => {
  it('honours the brief, because that figure is a SERP measurement', () => {
    // The regression this locks: a query whose ranking pages run ~1 100 words
    // produced a 2 692-word page, because 800 x 2.5 overrode the measurement.
    expect(resolveGenerationLength(1100, 800, 1.0, 'child')).toBe(1100)
  })

  it('falls back to campaign x page-type multiplier without a brief', () => {
    // Manual runs and sites with no SERP evidence: a pillar page genuinely
    // warrants more room than a child one.
    expect(resolveGenerationLength(undefined, 800, 2.5, 'pillar')).toBe(2000)
    expect(resolveGenerationLength(undefined, 800, 1.0, 'child')).toBe(800)
  })

  it('ignores an implausibly small brief figure', () => {
    // A malformed plan item or a SERP of directory one-liners must not order a
    // page too thin to rank — exactly what the quality gate exists to stop.
    expect(resolveGenerationLength(120, 800, 1.5, 'comparative')).toBe(1200)
  })

  it('keeps a brief figure at the credibility floor, raised to the type minimum', () => {
    // 300 is still the brief's figure (the campaign would give 1 500), but no
    // child page is ordered under 600 words.
    expect(resolveGenerationLength(300, 2000, 1.0, 'child')).toBe(600)
  })

  it('keeps a brief planned before the bounds within its page type (GEN-3)', () => {
    // 07-08/12/2026: 2 800 to 3 500 words asked, ≈ 1 700 written, page refused.
    expect(resolveGenerationLength(3500, 800, 1.0, 'child')).toBe(1500)
    expect(resolveGenerationLength(2800, 800, 2.5, 'pillar')).toBe(2500)
    expect(resolveGenerationLength(undefined, 1000, 2.5, 'pillar')).toBe(2500)
    expect(resolveGenerationLength(undefined, 300, 1.2, 'local_pack')).toBe(500)
  })

  it('rounds to whole words', () => {
    expect(resolveGenerationLength(undefined, 850, 1.8, 'comparative')).toBe(1530)
    expect(Number.isInteger(resolveGenerationLength(1100.6, 800, 2.5, 'child'))).toBe(true)
  })
})

// The page reported on 2026-10-21 quoted the site's Search Console to the
// visitor, pasted queries unaccented, called itself « cette page pilier » and
// opened its sections with « Réponse courte : ». Each test pins one instruction
// that produced a defect, gone, and the one that replaced it.
describe('reader-first prompt', () => {
  const brief: PlanItemBrief = {
    id: 'p1',
    scheduled_date: '2026-07-31',
    page_type: 'pillar',
    priority: 'high',
    target_city: 'Troyes',
    target_keyword: 'strategie referencement pme troyes',
    secondary_keywords: [],
    search_intent: 'informationnelle',
    proposed_title: 'Stratégie de référencement pour PME à Troyes',
    proposed_slug: 'strategie-referencement-pme-troyes',
    page_goal: 'informer',
    outline: ['H2: Pourquoi travailler le référencement ?', 'H3: Maillage interne vers les services clés'],
    seo_rules: [],
    required_entities: [],
    internal_link_targets: [],
    competitor_insights: [],
    estimated_word_count: 1800,
    rationale: '',
  }

  it('casts a writer who knows SEO, not an SEO bot, and carries the reader-first rules', () => {
    const prompt = buildSystemPrompt('pillar', 'extra', 'informationnelle')
    expect(prompt).toContain('ECRITURE — POUR LE LECTEUR, PAS POUR GOOGLE')
    expect(prompt).toContain('"Réponse courte :"')
    expect(prompt).toContain('"création de site internet", "référencement", "SEO", "IA"')
    expect(prompt).not.toContain('Google Certified Partner')
    expect(prompt).not.toContain('RankMath')
  })

  it('hands Search Console queries over as internal data, filtered to the page, never to integrate', () => {
    const prompt = buildPrompt({
      googleContext: {
        gsc: { topQueries: [{ query: 'consultant seo reims', position: 8.2, clicks: 3 }], topPages: [], averagePosition: 8.2 },
      },
    })
    expect(prompt).toContain('"consultant seo reims" (pos 8.2)')
    expect(prompt).toContain("elles ne s'ecrivent JAMAIS dans la page")
    expect(prompt).toContain('ignore les autres')
    expect(prompt).not.toContain('Integrer naturellement ces requetes')
  })

  it('no longer asks for « pres de moi », streets, NLP entities or a question-shaped title', () => {
    const prompt = buildPrompt()
    expect(prompt).not.toContain('formulations "pres de moi"')
    expect(prompt).not.toContain('Entites NLP')
    expect(prompt).not.toContain('format QUESTION')
    expect(prompt).toContain('SANS etiquette ("Réponse courte :" est interdit)')
    expect(prompt).toContain('4. ECRITE POUR LE LECTEUR')
  })

  it('applies the SEO tasks of an outline as links instead of writing them as sections', () => {
    const prompt = buildPrompt({ planBrief: brief, searchIntent: 'informationnelle' })
    expect(prompt).toContain('H3: Maillage interne vers les services clés')
    expect(prompt).toContain("n'est pas une section")
    expect(prompt).toContain('Regles SEO (a appliquer, jamais a ecrire dans la page)')
    expect(prompt).toContain('Intention de recherche qualifiee : informationnelle (usage interne')
  })

  it('writes the author line in French, with a date a visitor reads', () => {
    const prompt = buildPrompt()
    expect(prompt).toContain('Publié par Plomberie Martin — mis à jour le')
    expect(prompt).toContain('<time datetime="2026-07-31">31 juillet 2026</time>')
  })
})

describe('frenchLongDate()', () => {
  it('prints the date a French reader expects, « 1er » included', () => {
    expect(frenchLongDate('2026-10-21')).toBe('21 octobre 2026')
    expect(frenchLongDate('2026-01-01')).toBe('1er janvier 2026')
  })

  it('returns an unreadable value unchanged rather than « Invalid Date »', () => {
    expect(frenchLongDate('pas une date')).toBe('pas une date')
  })
})

// A business that sells nationwide has no town: the prompt says « toute la
// France » instead of « Ville cible :  () », and outranks the page type's own
// local-anchoring lines.
describe('national scope (no town)', () => {
  it('states the whole country instead of an empty town', () => {
    const prompt = buildPrompt({ city: '', department: '' })
    expect(prompt).toContain('- Zone : toute la France (activite nationale)')
    expect(prompt).not.toContain('Ville cible')
    expect(prompt).toContain("La page s'adresse a toute la France")
    expect(prompt).not.toContain("2 'pres de moi/a proximite'")
  })

  it('keeps the town, and drops an empty department, on a local page', () => {
    expect(buildPrompt()).toContain('- Ville cible : Troyes (Aube)')
    expect(buildPrompt({ department: '' })).toContain('- Ville cible : Troyes\n')
  })

  it('adds the national rule to the system prompt only when there is no town', () => {
    expect(buildSystemPrompt('pillar', 'Ancrage local: la ville', 'informationnelle', true)).toContain('PORTEE NATIONALE')
    expect(buildSystemPrompt('pillar', 'Ancrage local: la ville', 'informationnelle')).not.toContain('PORTEE NATIONALE')
  })

  it('never falls back to « a  . » in a meta description', () => {
    const page = normalizeResponse(
      { htmlContent: '<h1>Agenda en ligne</h1><p>Texte.</p>', title: 'Agenda en ligne pour indépendants' },
      { ...baseOptions, city: '', department: '' },
      800,
      'informationnelle',
    )
    expect(page.metaDescription).toBe('Agenda en ligne pour indépendants — Plomberie Martin.')
  })
})

describe('aucune photo', () => {
  // Removed on 2026-11-26: each generated photo was paid for, and the article is the product.
  it('ne demande au modele ni photo ni description de photo', () => {
    const prompt = buildPrompt()
    expect(prompt).not.toMatch(/imagePrompt|IMAGES:|photo/i)
  })
})

// ─── GEN-2 : sources du modèle ───────────────────────────────────────────────

describe('usableExternalLinks()', () => {
  const source = { url: 'https://www.service-public.fr/particuliers', anchor: 'droits du consommateur', domain: 'service-public.fr', relevance: 'Source officielle' }

  it('garde une source à l adresse http(s) et au texte d ancre présents', () => {
    expect(usableExternalLinks([source])).toEqual([source])
  })

  it('écarte une source sans ancre, sans adresse ou à l adresse inutilisable', () => {
    expect(usableExternalLinks([
      { ...source, anchor: '  ' },
      { ...source, url: '' },
      { ...source, url: '#' },
      { ...source, url: '/particuliers' },
      { ...source, url: 'javascript:alert(1)' },
      { ...source, url: 'https://localhost/' },
      null,
      'https://www.service-public.fr/',
    ])).toEqual([])
  })

  it('nettoie les espaces et déduit le domaine absent', () => {
    expect(usableExternalLinks([{ url: ' https://www.legifrance.gouv.fr/ ', anchor: ' code civil ' }])).toEqual([
      { url: 'https://www.legifrance.gouv.fr/', anchor: 'code civil', domain: 'legifrance.gouv.fr', relevance: '' },
    ])
  })

  it('rend une liste vide pour une réponse qui n en a pas', () => {
    expect(usableExternalLinks(undefined)).toEqual([])
    expect(usableExternalLinks({})).toEqual([])
  })
})

// ─── L12a : ce que les gens cherchent, sur le mot-clé de la page ────────────

const research: SearchResearch = {
  query: 'plombier urgence Troyes',
  readAt: '2026-12-08T07:00:00.000Z',
  google: { engine: 'google', fetchedAt: '2026-12-08T07:00:00.000Z', questions: [], relatedSearches: [], topResults: [] },
  bing: { engine: 'bing', fetchedAt: '2026-12-08T07:00:00.000Z', questions: [], relatedSearches: [], topResults: [] },
  competitors: [{ url: 'https://un.example/', position: 1, words: 950 }],
  medianWordCount: 950,
  questions: [
    { text: 'Combien coûte un plombier en urgence ?', engine: 'google' },
    { text: 'Un plombier vient-il la nuit ?', engine: 'bing' },
  ],
  relatedSearches: ['plombier urgence troyes dimanche'],
  suggestions: ['plombier urgence troyes pas cher'],
  vocabulary: ["fuite d'eau", 'chauffe-eau'],
  failures: [],
}

describe('buildSearchResearchBlock (SERP-4)', () => {
  it('donne les vraies questions, à traiter en titres ou en FAQ, réponse en tête', () => {
    const block = buildSearchResearchBlock(research)
    expect(block).toContain('CE QUE LES GENS CHERCHENT — lu sur Google et Bing pour « plombier urgence Troyes »')
    expect(block).toContain('1. Combien coûte un plombier en urgence ?')
    expect(block).toContain('2. Un plombier vient-il la nuit ?')
    expect(block).toContain('titre H2 ou H3')
    expect(block).toContain("La FAQ part de ces questions avant d'en inventer d'autres.")
    // Une question sur un prix ne s'invente pas : elle s'écarte, avec son motif.
    expect(block).toContain('jamais invente')
    expect(block).toContain('questionCoverage')
  })

  it('les recherches et suggestions se reformulent, le vocabulaire s’emploie sans liste', () => {
    const block = buildSearchResearchBlock(research)
    expect(block).toContain('plombier urgence troyes dimanche')
    expect(block).toContain('jamais recopies tels quels')
    expect(block).toContain('plombier urgence troyes pas cher')
    expect(block).toContain("fuite d'eau, chauffe-eau")
    expect(block).toContain('jamais en liste ni en bloc')
  })

  it('ne nomme que le moteur lu', () => {
    expect(buildSearchResearchBlock({ ...research, bing: null })).toContain('lu sur Google pour')
  })

  it('sans page de résultats lue, les suggestions seules, et la source le dit', () => {
    const block = buildSearchResearchBlock({
      ...research,
      google: null,
      bing: null,
      questions: [],
      relatedSearches: [],
      vocabulary: [],
    })
    expect(block).toContain('suggestions de saisie de Google et Bing')
    expect(block).not.toContain('Questions que les internautes posent')
  })

  it('une fiche vide ou absente ne change rien au prompt', () => {
    expect(buildSearchResearchBlock(undefined)).toBe('')
    expect(
      buildSearchResearchBlock({ ...research, questions: [], relatedSearches: [], suggestions: [], vocabulary: [] })
    ).toBe('')
  })
})

describe('buildUserPrompt avec une fiche de recherche', () => {
  it('place le bloc et demande la couverture question par question', () => {
    const prompt = buildPrompt({ searchResearch: research })
    expect(prompt).toContain('CE QUE LES GENS CHERCHENT')
    expect(prompt).toContain('"questionCoverage"')
    expect(prompt).toContain('les 2)')
  })

  it('sans fiche, ni bloc ni champ de couverture', () => {
    const prompt = buildPrompt()
    expect(prompt).not.toContain('CE QUE LES GENS CHERCHENT')
    expect(prompt).not.toContain('questionCoverage')
  })
})

describe('buildUserPrompt avec une fiche offre (M1, OFF-3)', () => {
  const offer = normalizeOfferFields({
    services: [{ name: 'Débouchage de canalisations', description: 'Intervention au furet', audience: 'particuliers' }],
    proofs: ['Artisan installé depuis 2011'],
    exclusions: ['Chauffage'],
  })

  it('donne au redacteur la fiche validee comme seule source de faits', () => {
    const prompt = buildPrompt({ offer })
    expect(prompt).toContain('FICHE OFFRE VALIDEE')
    expect(prompt).toContain('- Débouchage de canalisations : Intervention au furet (pour : particuliers)')
    expect(prompt).toContain('- Artisan installé depuis 2011')
    expect(prompt).toContain('- Chauffage')
  })

  it('sans fiche validee, le prompt est exactement celui d avant M1', () => {
    expect(buildPrompt({ offer: null })).toBe(buildPrompt())
    expect(buildPrompt()).not.toContain('FICHE OFFRE')
  })
})

describe('normalizeResponse avec une fiche de recherche', () => {
  const payload = {
    title: 'Plombier en urgence à Troyes',
    metaDescription: 'Plombier en urgence à Troyes : intervention rapide par Plomberie Martin.',
    directAnswer: 'Un plombier intervient à Troyes pour une fuite ou une canalisation bouchée. '
      + 'La prise de contact déclenche un diagnostic sur place, puis une réparation immédiate '
      + 'quand la pièce nécessaire est disponible, sinon une mise en sécurité du logement avant '
      + 'le retour du technicien.',
    htmlContent: '<h1>Plombier Troyes</h1><p>Contenu.</p>',
    secondaryKeywords: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
    faqItems: [{ q: 'a', a: 'b' }, { q: 'c', a: 'd' }, { q: 'e', a: 'f' }],
    internalLinks: [{ anchor: 'plomberie', suggestion: 'plomberie-troyes' }],
    schemaLocalBusiness: '{"@type":"LocalBusiness"}',
    schemaFaqPage: '{"@type":"FAQPage"}',
    schemaBreadcrumb: '{"@type":"BreadcrumbList"}',
    schemaArticle: '{"@type":"Article"}',
  }
  const options = { ...baseOptions, searchResearch: research }

  it('range la fiche et la couverture déclarée avec la page', () => {
    const page = normalizeResponse(
      {
        ...payload,
        questionCoverage: [
          { question: 'Combien coûte un plombier en urgence ?', heading: '', skippedBecause: 'Aucun tarif fourni.' },
          { question: 'Un plombier vient-il la nuit ?', heading: 'Un plombier peut-il venir la nuit ?', skippedBecause: '' },
        ],
      },
      options,
      950,
      'transactionnelle'
    )

    expect(page.searchResearch).toBe(research)
    expect(page.questionCoverage).toEqual([
      { question: 'Combien coûte un plombier en urgence ?', heading: null, skippedBecause: 'Aucun tarif fourni.' },
      { question: 'Un plombier vient-il la nuit ?', heading: 'Un plombier peut-il venir la nuit ?', skippedBecause: null },
    ])
    expect(page.anomalies).toEqual([])
  })

  it('une couverture non rendue est signalée, sans bloquer', () => {
    const page = normalizeResponse(payload, options, 950, 'transactionnelle')
    expect(page.questionCoverage?.every((entry) => !entry.heading && !entry.skippedBecause)).toBe(true)
    expect(page.anomalies).toEqual([expect.objectContaining({ field: 'questionCoverage', severity: 'warning' })])
    expect(hasBlockingAnomaly(page)).toBe(false)
  })

  it('sans fiche, la page ne porte ni fiche ni couverture', () => {
    const page = normalizeResponse(payload, baseOptions, 800, 'transactionnelle')
    expect(page).not.toHaveProperty('searchResearch')
    expect(page).not.toHaveProperty('questionCoverage')
  })
})

describe('resolveGenerationLength — la médiane des concurrents de la page (L12a, § 3.9)', () => {
  it('l’emporte sur le brief et sur la campagne, dans les bornes du type', () => {
    expect(resolveGenerationLength(1500, 800, 1.0, 'child', 950)).toBe(950)
    expect(resolveGenerationLength(undefined, 800, 2.5, 'pillar', 900)).toBe(1200)
    expect(resolveGenerationLength(1100, 800, 1.0, 'child', 4000)).toBe(1500)
  })

  it('sans mesure, la règle d’avant', () => {
    expect(resolveGenerationLength(1100, 800, 1.0, 'child', null)).toBe(1100)
    expect(resolveGenerationLength(1100, 800, 1.0, 'child', 0)).toBe(1100)
  })
})
