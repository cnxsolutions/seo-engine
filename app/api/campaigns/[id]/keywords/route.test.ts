// ─────────────────────────────────────────────────────────────────────────────
// /api/campaigns/[id]/keywords — launch, decide (M4)
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_MERGED_SUBJECTS } from '@/lib/keywords/labels'

vi.mock('@/lib/keywords/campaign-research', () => ({ startCampaignResearch: vi.fn() }))
vi.mock('@/lib/keywords/campaign-store', () => ({
  decideSubjects: vi.fn(), mergeSubjects: vi.fn(), listDiscardedKeywords: vi.fn(), DISCARDED_PAGE_SIZE: 100,
  BuildInProgressError: class extends Error {},
}))

const { startCampaignResearch } = await import('@/lib/keywords/campaign-research')
const { BuildInProgressError, decideSubjects, listDiscardedKeywords, mergeSubjects } = await import('@/lib/keywords/campaign-store')
const { PATCH, POST } = await import('./route')
const { GET: GET_DISCARDED } = await import('./discarded/route')

const ID = '11111111-1111-4111-8111-111111111111'
const A = '22222222-2222-4222-8222-222222222222'
const B = '33333333-3333-4333-8333-333333333333'
const context = (id = ID) => ({ params: Promise.resolve({ id }) })
const request = (body?: unknown) =>
  new Request('http://localhost/x', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST', () => {
  it('says how many searches it asked for', async () => {
    vi.mocked(startCampaignResearch).mockResolvedValue({ kind: 'started', newSearches: 2, reusedSearches: 1 })
    const res = await POST(request(), context())
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ newSearches: 2, reusedSearches: 1 })
  })

  it.each([['not_found', 404], ['no_offer', 409], ['already_running', 409], ['no_seed', 409], ['queue_full', 429]] as const)('explains %s', async (kind, status) => {
    vi.mocked(startCampaignResearch).mockResolvedValue({ kind })
    const res = await POST(request(), context())
    expect(res.status).toBe(status)
    expect(((await res.json()) as { error: string }).error.length).toBeGreaterThan(10)
  })
})

describe('PATCH', () => {
  it('decides, and returns the subjects that changed', async () => {
    vi.mocked(decideSubjects).mockResolvedValue([A])
    const res = await PATCH(request({ decision: 'validated', subjectIds: [A, B] }), context())
    expect(await res.json()).toEqual({ changed: [A] })
    expect(decideSubjects).toHaveBeenCalledWith(ID, [A, B], 'validated')
  })

  it('merges', async () => {
    vi.mocked(mergeSubjects).mockResolvedValue(1)
    expect(await (await PATCH(request({ target: A, sources: [B] }), context())).json()).toEqual({ merged: 1 })
    expect(mergeSubjects).toHaveBeenCalledWith(ID, A, [B])
  })

  it('asks to wait while the subjects are being rebuilt', async () => {
    vi.mocked(decideSubjects).mockRejectedValue(new BuildInProgressError())
    vi.mocked(mergeSubjects).mockRejectedValue(new BuildInProgressError())
    for (const body of [{ decision: 'validated', subjectIds: [A] }, { target: A, sources: [B] }]) {
      const res = await PATCH(request(body), context())
      expect(res.status).toBe(409)
      expect(((await res.json()) as { error: string }).error).toContain('dans une minute')
    }
  })

  it.each([
    ['more subjects than a merge takes', { target: A, sources: Array(MAX_MERGED_SUBJECTS).fill(B) }],
    ['a status only the engine sets', { decision: 'published', subjectIds: [A] }],
    ['no subject', { decision: 'validated', subjectIds: [] }],
    ['an id that is not one', { decision: 'validated', subjectIds: ['x'] }],
    ['two actions at once', { decision: 'validated', subjectIds: [A], target: A, sources: [B] }],
    ['no JSON', 'oups'],
  ])('refuses %s', async (_label, body) => {
    expect((await PATCH(request(body), context())).status).toBe(400)
    expect(decideSubjects).not.toHaveBeenCalled()
    expect(mergeSubjects).not.toHaveBeenCalled()
  })
})

describe('GET discarded', () => {
  const ask = (query: string) => GET_DISCARDED(new Request(`http://localhost/x?${query}`), context())

  it('reads one page of one reason, and says whether more follow', async () => {
    vi.mocked(listDiscardedKeywords).mockResolvedValue(Array(100).fill({ keyword: 'leroy merlin' }))
    expect(await (await ask('reason=marque&offset=100')).json()).toMatchObject({ more: true })
    expect(listDiscardedKeywords).toHaveBeenCalledWith(ID, 'marque', 100)
  })

  it('refuses an unknown reason or a negative page', async () => {
    expect((await ask('reason=status')).status).toBe(400)
    expect((await ask('reason=marque&offset=-1')).status).toBe(400)
  })
})
