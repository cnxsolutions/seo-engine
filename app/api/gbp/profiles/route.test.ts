import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('@/lib/gbp/profiles', () => ({ refreshProfiles: vi.fn() }))

const { refreshProfiles } = await import('@/lib/gbp/profiles')
const { POST } = await import('./route')

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

it('answers once the list is up to date', async () => {
  vi.mocked(refreshProfiles).mockResolvedValue('ok')
  expect((await POST()).status).toBe(200)
})

it.each([['off', 'pas installé'], ['stopped', 'se reconnecter'], ['busy', 'dans quelques minutes'], ['failed', 'Rien n’a été changé']] as const)('%s: says why in words', async (outcome, words) => {
  vi.mocked(refreshProfiles).mockResolvedValue(outcome)
  const res = await POST()
  expect(res.status).toBe(503)
  expect((await res.json()).error).toContain(words)
})

it('keeps a breakdown out of its answer', async () => {
  vi.mocked(refreshProfiles).mockRejectedValue(new Error('relation "gbp_profiles" does not exist'))
  const res = await POST()
  expect(res.status).toBe(500)
  expect(await res.text()).not.toContain('gbp_profiles')
})
