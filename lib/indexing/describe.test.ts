import { describe, it, expect, vi } from 'vitest'
import { describeIndexState } from './describe'

vi.mock('@/lib/supabase', () => ({ createServiceClient: () => { throw new Error('no database in tests') } }))

const NOW = new Date('2026-12-25T20:00:00Z')
const base = {
  url: 'https://www.example.fr/a/',
  indexing_state: null,
  page_fetch_state: null,
  google_canonical: null,
  user_canonical: null,
  index_requested_at: null,
  index_request_outcome: null,
}

describe('describeIndexState', () => {
  it('names the instruction that hides a page, and where to remove it', () => {
    const text = describeIndexState({ ...base, state: 'blocked', indexing_state: 'BLOCKED_BY_META_TAG' }, NOW)
    expect(text).toMatchObject({ label: 'Bloquée', tone: 'critical' })
    expect(text.problem).toContain('noindex')
    expect(text.action).toContain('réglages SEO')
    expect(describeIndexState({ ...base, state: 'blocked', indexing_state: 'BLOCKED_BY_ROBOTS_TXT' }, NOW).problem).toContain('robots.txt')
  })

  it('names the error rather than a generic failure', () => {
    expect(describeIndexState({ ...base, state: 'fetch_error', page_fetch_state: 'NOT_FOUND' }, NOW).problem).toContain('404')
    expect(describeIndexState({ ...base, state: 'fetch_error', page_fetch_state: 'REDIRECT_ERROR' }, NOW).action).toContain('page finale')
    expect(describeIndexState({ ...base, state: 'fetch_error', page_fetch_state: 'NEW_AT_GOOGLE' }, NOW).action).toContain('Search Console')
  })

  it('leaves to the tool a page Google has not read, and says when it told Google', () => {
    expect(describeIndexState({ ...base, state: 'not_discovered', index_requested_at: '2026-12-21T09:22:35Z' }, NOW).action)
      .toBe('Rien à faire : l’outil l’a signalée à Google le 21 décembre.')
    expect(describeIndexState({ ...base, state: 'not_discovered' }, NOW).action).toMatch(/^Rien à faire : l’outil la signale/)
  })

  it('stops promising to tell Google about a page that keeps it out', () => {
    const refused = describeIndexState({ ...base, state: 'not_discovered', index_request_outcome: 'not_offered' }, NOW)
    expect(refused.problem).toBe('Google ne l’a pas lue, et n’accepte pas qu’on la lui signale.')
    expect(refused.action).toContain('noindex')
    expect(refused.action).not.toContain('l’outil la signale')
    expect(describeIndexState({ ...base, state: 'indexed', index_request_outcome: 'not_offered' }, NOW).action).toBe('Rien à faire.')
  })

  it('separates another page chosen by the page itself from one Google picked', () => {
    const declared = describeIndexState({ ...base, state: 'canonical_elsewhere', user_canonical: 'https://www.example.fr/b/' }, NOW)
    const picked = describeIndexState(
      { ...base, state: 'canonical_elsewhere', user_canonical: 'https://example.fr/a', google_canonical: 'https://www.example.fr/b/' },
      NOW
    )
    expect(declared.problem).toContain('désigne elle-même')
    expect(picked.problem).toBe('Google montre une autre page à sa place : https://www.example.fr/b/.')
  })
})
