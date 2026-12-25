// Coming back from Google: whatever it answers, the operator lands on the site the connection was asked for.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/server', async (load) => ({ ...(await load<typeof import('next/server')>()), after: vi.fn() }))
vi.mock('@/lib/google/auth', () => ({ exchangeCode: vi.fn(), getGoogleUserEmail: vi.fn() }))
vi.mock('@/lib/google/client', () => ({ upsertGoogleConnection: vi.fn() }))
vi.mock('@/lib/google/sync', () => ({ triggerGscSyncOnConnect: vi.fn() }))

import { NextRequest } from 'next/server'
import { exchangeCode, getGoogleUserEmail } from '@/lib/google/auth'
import { GET } from './route'

async function back(query: string): Promise<{ path: string; error: string | null }> {
  const response = await GET(new NextRequest(`http://localhost:3000/api/google/callback?${query}`))
  const { pathname, searchParams } = new URL(response.headers.get('location') as string)
  return { path: pathname, error: searchParams.get('error') }
}

beforeEach(() => vi.resetAllMocks())

describe('GET /api/google/callback', () => {
  it('goes on to the choice of what to read', async () => {
    vi.mocked(exchangeCode).mockResolvedValue({ access_token: 'a', refresh_token: 'r', expires_in: 60, scope: 'x y' } as Awaited<ReturnType<typeof exchangeCode>>)
    vi.mocked(getGoogleUserEmail).mockResolvedValue('test@exemple.test')
    expect(await back('code=c&state=s1')).toEqual({ path: '/sites/s1/google/select', error: null })
  })

  it('says in the settings of the site why it was not made', async () => {
    expect(await back('error=access_denied&state=s1')).toEqual({ path: '/sites/s1/reglages', error: 'L’accès n’a pas été accordé sur la page de Google.' })
    expect((await back('state=s1')).path).toBe('/sites/s1/reglages')
    vi.mocked(exchangeCode).mockRejectedValue(new Error('jeton refusé'))
    expect(await back('code=c&state=s1')).toEqual({ path: '/sites/s1/reglages', error: 'jeton refusé' })
  })

  it('opens the home page without a site to go back to, and never leaves the site paths', async () => {
    expect((await back('error=access_denied')).path).toBe('/dashboard')
    expect((await back(`error=x&state=${encodeURIComponent('../../evil')}`)).path).toBe('/sites/..%2F..%2Fevil/reglages')
  })
})
