import { describe, expect, it } from 'vitest'
import type { Post, PostStatus } from './post-store'
import { awaitedPost, linkLabel, openView, pastPosts, postsSentence, rhythmLabel } from './posts-state'

const NOW = new Date('2026-12-22T08:30:00Z')
const post = (overrides: Partial<Post> = {}): Post => ({
  id: 'a', source: 'engine', angle: 'service', summary: 'Texte', cta_url: 'https://exemple.test/fuite', status: 'generated', remote_state: null, error_message: null,
  approved_at: null, sending_at: null, published_at: null, created_at: '2026-12-22T08:00:00Z', ...overrides,
})
const online = (day: string, overrides: Partial<Post> = {}) => post({ id: day, status: 'published', published_at: `${day}T08:30:00Z`, ...overrides })
const PROFILE = { posting: 'review', posting_every_days: 7, verified: true } as const

describe('the post that asks something', () => {
  it('to be read, or leaving by itself', () => {
    expect(openView([post()], NOW)).toMatchObject({ kind: 'ready', note: 'Il ne part pas sans votre accord.', problem: null })
    expect(openView([post({ approved_at: '2026-12-22T08:00:00Z' })], NOW)).toMatchObject({ note: 'Il part tout seul au prochain passage, à 9 h 30 ou à 16 h 45.' })
    expect(openView([online('2026-12-20')], NOW)).toEqual({ kind: 'none' })
  })

  it('on its way, then in doubt', () => {
    expect(openView([post({ status: 'publishing', sending_at: '2026-12-22T08:29:00Z' })], NOW)).toEqual({ kind: 'sending' })
    expect(openView([post({ status: 'publishing', sending_at: '2026-12-22T08:00:00Z' })], NOW)).toMatchObject({ kind: 'doubt', text: expect.stringContaining('sans réponse') })
    expect(openView([post({ status: 'incertain', remote_state: 'waiting' })], NOW)).toMatchObject({ kind: 'doubt', text: expect.stringContaining('ne le montre pas encore') })
  })

  it.each([
    ['busy', 'repart tout seul'], ['login_required', 'se reconnecter'], ['refused', 'a refusé'], ['absent', 'n’est pas parti'], ['nouveau-code', 'n’a pas montré l’écran'],
  ])('%s: says why it did not leave', (state, words) => {
    expect(openView([post({ remote_state: state, status: state === 'refused' ? 'failed' : 'generated' })], NOW)).toMatchObject({ kind: 'ready', problem: expect.stringContaining(words) })
  })
})

describe('what the home page asks (F4)', () => {
  const asked = (overrides: Partial<Post>) => awaitedPost([post(overrides)], NOW)
  it('to read it, or to look why it stopped', () => {
    expect(asked({})).toBe('to-read')
    expect(asked({ status: 'failed', remote_state: 'refused' })).toBe('stopped')
    expect(asked({ remote_state: 'failed' })).toBe('stopped')
  })

  it('nothing when it leaves, or settles, by itself', () => {
    expect(awaitedPost([], NOW)).toBeNull()
    expect(asked({ approved_at: '2026-12-22T08:00:00Z' })).toBeNull()
    expect(asked({ approved_at: '2026-12-22T08:00:00Z', remote_state: 'busy' })).toBeNull()
    expect(asked({ status: 'publishing', sending_at: '2026-12-22T08:29:00Z' })).toBeNull()
    expect(asked({ status: 'incertain', remote_state: 'waiting' })).toBeNull()
    expect(asked({ status: 'published' })).toBeNull()
  })
})

describe('what is online', () => {
  it('the most recent first, the owner’s own named as such, without a date nobody knows', () => {
    const past = pastPosts([post({ id: 'remote', source: 'remote', angle: null, status: 'published', cta_url: null }), online('2026-12-10'), online('2026-12-20', { angle: 'faq' }), post({ status: 'discarded' }), post({ status: 'failed' })])
    expect(past.map(({ title, day }) => [title, day?.slice(0, 10) ?? null])).toEqual([['Une question de client', '2026-12-20'], ['Un service', '2026-12-10'], ['Écrit par vous sur Google', null]])
  })

  it('names the page it leads to', () => {
    expect(linkLabel('https://exemple.test/services/toiture')).toBe('/services/toiture')
    expect(linkLabel('https://exemple.test/')).toBe('la page d’accueil')
    expect(linkLabel('exemple')).toBe('exemple')
  })
})

describe('who writes the next one', () => {
  it('nobody, someone who reads it, or the tool alone', () => {
    expect(rhythmLabel({ ...PROFILE, posting: 'off' }, [], NOW)).toContain('n’en écrit pas de lui-même')
    expect(rhythmLabel(PROFILE, [], NOW)).toBe('Un post s’écrit chaque semaine, et attend votre accord. Le prochain, au prochain passage, à 9 h 30 ou à 16 h 45.')
    expect(rhythmLabel({ ...PROFILE, posting: 'auto', posting_every_days: 14 }, [online('2026-12-20')], NOW)).toBe('Un post part tous les 14 jours, sans relecture. Le prochain, le dimanche 3 janvier.')
    expect(rhythmLabel(PROFILE, [online('2026-12-10')], NOW)).toContain('au prochain passage')
  })

  it('counts from the posts of the tool, not from the owner’s', () => {
    expect(rhythmLabel(PROFILE, [online('2026-12-21', { source: 'remote' })], NOW)).toContain('au prochain passage')
  })

  it('a profile Google has not verified shows none', () => expect(rhythmLabel({ ...PROFILE, verified: false }, [], NOW)).toContain('valide cette fiche'))
})

describe('the line of « Pages »', () => {
  const line = (status: PostStatus, overrides: Partial<Post> = {}) => postsSentence([post({ status, ...overrides })], NOW)
  it('says the one thing to know', () => {
    expect(postsSentence([], NOW)).toContain('Aucun post écrit')
    expect(line('generated')).toContain('relisez-le')
    expect(line('generated', { approved_at: '2026-12-22T08:00:00Z' })).toContain('part au prochain passage')
    expect(line('failed', { remote_state: 'refused' })).toContain('n’est pas parti')
    expect(line('incertain')).toContain('à vérifier')
    expect(line('publishing', { sending_at: '2026-12-22T08:29:00Z' })).toContain('en ce moment')
    expect(postsSentence([online('2026-12-20')], NOW)).toMatch(/^Dernier post en ligne .+\.$/)
  })
})
