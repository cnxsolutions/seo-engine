import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Post } from './post-store'
import { buildPostPrompt, planPost, writePostText, type PostFacts, type PostPage } from './post-writer'

const NOW = new Date('2026-12-22T08:30:00Z')
const page = (path: string, overrides: Partial<PostPage> = {}): PostPage => ({ url: `https://exemple.test${path}`, title: `Page ${path}`, content: 'Recherche de fuite sans casse, réparation dans la journée.', generationId: null, isNew: false, ...overrides })
const facts = (overrides: Partial<PostFacts> = {}): PostFacts => ({
  businessName: 'Plomberie Martin', town: 'Troyes', services: ['Recherche de fuite : sans casse', 'Entretien de chaudière'], areas: ['Troyes', 'Creney'], approach: 'Un seul interlocuteur.',
  praise: ['Rapide', 'Soigné', 'Ponctuel'], pages: [page('/fuite', { isNew: true, generationId: 'g1' }), page('/chaudiere')], ...overrides,
})
const said = (angle: Post['angle'], link: string | null, summary = 'Un ancien post.') => ({ angle, cta_url: link, summary }) as Post
const GOOD = 'Une fuite sous l’évier ne prévient jamais. Coupez l’eau au compteur, puis épongez ce qui a coulé : le parquet vous dira merci.\n\nNous cherchons d’où vient l’eau sans casser, puis nous réparons dans la journée.'
const answers = (...posts: unknown[]) => {
  const generate = vi.fn<Parameters<typeof writePostText>[3] & object>()
  for (const post of posts) generate.mockResolvedValueOnce(JSON.stringify({ post }))
  return generate
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('what it is about', () => {
  it('a new page first, then each subject in turn', () => {
    expect(planPost(facts(), [])).toMatchObject({ angle: 'nouvelle-page', page: { url: 'https://exemple.test/fuite' } })
    // Announced once: it is news no more, and the button leads elsewhere.
    expect(planPost(facts(), [said('nouvelle-page', 'https://exemple.test/fuite')])).toMatchObject({ angle: 'service', page: { url: 'https://exemple.test/chaudiere' } })
  })

  it('only what the tool has something to say about', () => {
    const angles = (overrides: Partial<PostFacts>) => {
      const past: Post[] = []
      for (let turn = 0; turn < 6; turn++) past.unshift(said(planPost(facts({ pages: [page('/a')], ...overrides }), past)?.angle ?? null, null))
      return [...new Set(past.map(({ angle }) => angle))].sort()
    }
    expect(angles({})).toEqual(['avis', 'faq', 'saison', 'service', 'zone'])
    expect(angles({ praise: ['Rapide'], areas: ['Troyes'], services: [] })).toEqual(['faq', 'saison'])
  })

  it('nothing without a page to lead to', () => expect(planPost(facts({ pages: [] }), [])).toBeNull())
})

describe('what the model is told', () => {
  const plan = (angle: 'avis' | 'service') => ({ angle, page: page('/fuite') })
  it('the facts, what was said, and what customers wrote only when the post is about them', () => {
    const { userPrompt } = buildPostPrompt({ facts: facts(), plan: plan('service'), past: ['Un ancien\npost.'], problems: [], today: '22 décembre 2026' })
    expect(userPrompt).toContain('Plomberie Martin, a Troyes')
    expect(userPrompt).toContain('- Recherche de fuite : sans casse')
    expect(userPrompt).toContain('- Un ancien post.')
    expect(userPrompt).not.toContain('Ponctuel')
    expect(buildPostPrompt({ facts: facts(), plan: plan('avis'), past: [], problems: [], today: '' }).userPrompt).toContain('- Ponctuel')
  })
})

describe('writing', () => {
  it('keeps a good text, and says where it leads', async () => {
    const generate = answers(GOOD)
    expect(await writePostText(facts(), [], NOW, generate)).toMatchObject({ text: GOOD, plan: { angle: 'nouvelle-page', page: { generationId: 'g1' } } })
    expect(generate.mock.calls[0][0]).toMatchObject({ model: 'claude-sonnet' })
    expect(generate.mock.calls[0][0].userPrompt).toContain('22 décembre 2026')
  })

  it('gives it one second try, told what was wrong', async () => {
    const generate = answers(`${GOOD} Dès 49 €.`, GOOD)
    expect(await writePostText(facts(), [], NOW, generate)).toMatchObject({ text: GOOD })
    expect(generate.mock.calls[0][0].userPrompt).not.toContain('premier essai')
    expect(generate.mock.calls[1][0].userPrompt).toContain('il annoncait un prix')
  })

  it('then gives up: nothing unfit is kept', async () => {
    const generate = answers(42, 'Trop court.')
    expect(await writePostText(facts(), [], NOW, generate)).toEqual({ refusal: 'unfit' })
    expect(generate).toHaveBeenCalledTimes(2)
  })

  it('does not say again what was said', async () => {
    expect(await writePostText(facts(), [said('faq', null, GOOD)], NOW, answers(GOOD, GOOD))).toEqual({ refusal: 'unfit' })
  })

  it('asks nothing when there is nothing to say', async () => {
    const generate = answers()
    expect(await writePostText(facts({ pages: [] }), [], NOW, generate)).toEqual({ refusal: 'nothing_to_say' })
    expect(generate).not.toHaveBeenCalled()
  })
})
