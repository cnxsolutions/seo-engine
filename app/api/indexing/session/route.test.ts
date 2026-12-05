// ─────────────────────────────────────────────────────────────────────────────
// POST /api/indexing/session — « Reprendre » apres une session Google arretee
// ─────────────────────────────────────────────────────────────────────────────

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/indexing/request-store', () => ({ supabaseIndexRequestStore: { resumeSession: vi.fn() } }))

const { supabaseIndexRequestStore } = await import('@/lib/indexing/request-store')
const { POST } = await import('./route')

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/indexing/session', () => {
  it('remet la session en service', async () => {
    const res = await POST()

    expect(res.status).toBe(200)
    expect(supabaseIndexRequestStore.resumeSession).toHaveBeenCalledTimes(1)
  })

  it('dit l echec sans rien exposer de la base', async () => {
    vi.mocked(supabaseIndexRequestStore.resumeSession).mockRejectedValue(new Error('index_request_session : écriture refusée (permission denied)'))

    const res = await POST()
    const body = (await res.json()) as { error: string }

    expect(res.status).toBe(500)
    expect(body.error).not.toMatch(/index_request_session|permission/)
  })
})
