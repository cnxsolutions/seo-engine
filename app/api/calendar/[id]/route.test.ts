import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/pages/planned', () => ({ movePlannedPage: vi.fn(), cancelPlannedPage: vi.fn() }))

const { cancelPlannedPage, movePlannedPage } = await import('@/lib/pages/planned')
const { DELETE, PATCH } = await import('./route')

const ID = '11111111-1111-4111-8111-111111111111'
const params = (id: string) => ({ params: Promise.resolve({ id }) })
const move = (body: unknown, id = ID) => PATCH(new Request('http://localhost/x', { method: 'PATCH', body: JSON.stringify(body) }), params(id))
const cancel = (id = ID) => DELETE(new Request('http://localhost/x', { method: 'DELETE' }), params(id))

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  // 23:30 in Paris: the day changes there before it does in UTC.
  vi.useFakeTimers({ now: new Date('2026-12-26T22:30:00Z'), toFake: ['Date'] })
})

describe('PATCH: another day', () => {
  it('moves a planned page, today included', async () => {
    vi.mocked(movePlannedPage).mockResolvedValue('moved')
    const res = await move({ scheduled_date: '2026-12-26' })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ day: '2026-12-26' })
    expect(movePlannedPage).toHaveBeenCalledWith(ID, '2026-12-26')
  })

  it('never back in the past, by the day of Paris', async () => {
    expect((await (await move({ scheduled_date: '2026-12-25' })).json()).error).toContain('passée')
    vi.setSystemTime(new Date('2026-12-26T23:30:00Z'))
    expect((await move({ scheduled_date: '2026-12-26' })).status).toBe(400)
    expect(movePlannedPage).not.toHaveBeenCalled()
  })

  it.each([
    ['no date', {}],
    ['not a date', { scheduled_date: 'demain' }],
    ['a day that does not exist', { scheduled_date: '2027-02-30' }],
    ['anything else of the day', { scheduled_date: '2027-01-05', status: 'published' }],
  ])('refuses %s', async (_name, body) => {
    expect((await move(body)).status).toBe(400)
    expect(movePlannedPage).not.toHaveBeenCalled()
  })
})

describe('DELETE: cancelling', () => {
  it('cancels', async () => {
    vi.mocked(cancelPlannedPage).mockResolvedValue('cancelled')
    expect(await (await cancel()).json()).toEqual({ cancelled: true })
  })

  it.each([
    ['not_found', 404, 'introuvable'],
    ['not_planned', 409, 'n’attend plus sa date'],
    ['from_client', 409, 'Demandes'],
    ['busy', 409, 'dans quelques minutes'],
  ] as const)('%s: refuses in words that say what to do', async (kind, status, words) => {
    vi.mocked(cancelPlannedPage).mockResolvedValue(kind)
    const res = await cancel()
    expect(res.status).toBe(status)
    expect((await res.json()).error).toContain(words)
  })

  it('refuses what is not an id, and keeps the breakdown out of its answer', async () => {
    expect((await cancel('page-1')).status).toBe(404)
    expect((await move({ scheduled_date: '2027-01-05' }, 'page-1')).status).toBe(404)
    expect(cancelPlannedPage).not.toHaveBeenCalled()
    vi.mocked(cancelPlannedPage).mockRejectedValue(new Error('relation "editorial_calendar" does not exist'))
    const res = await cancel()
    expect(res.status).toBe(500)
    expect(await res.text()).not.toContain('editorial_calendar')
  })
})
