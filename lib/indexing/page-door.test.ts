import { beforeEach, describe, expect, it, vi } from 'vitest'
import { guardedFetch, type GuardedResponse } from '@/src/adapters/infrastructure/http/guarded-fetch'
import { isClosedToGoogle } from './page-door'

vi.mock('@/src/adapters/infrastructure/http/guarded-fetch', () => ({ guardedFetch: vi.fn() }))

const URL_READ = 'https://www.example.fr/panier/'
const answers = (status: number, head = '') =>
  vi.mocked(guardedFetch).mockResolvedValue({
    url: URL_READ, status, contentType: 'text/html', body: `<html><head>${head}</head><body>Panier</body></html>`, truncated: false,
  } satisfies GuardedResponse)

describe('isClosedToGoogle', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  it('leaves an open page to Google', async () => {
    answers(200, '<meta name="robots" content="index, follow">')
    expect(await isClosedToGoogle(URL_READ)).toBe(false)
    expect(guardedFetch).toHaveBeenCalledWith(URL_READ, expect.objectContaining({ timeoutMs: 15_000 }))
  })

  it('sees a page marked noindex, however the tag is written', async () => {
    answers(200, "<meta name='robots' content='noindex, follow' />")
    expect(await isClosedToGoogle(URL_READ)).toBe(true)
    answers(200, '<meta content="noindex" name="robots"/>')
    expect(await isClosedToGoogle(URL_READ)).toBe(true)
  })

  it('sees a page that is gone', async () => {
    answers(404)
    expect(await isClosedToGoogle(URL_READ)).toBe(true)
  })

  it('does not take a firewall for the page', async () => {
    answers(403, '<meta name="robots" content="noindex,nofollow">')
    expect(await isClosedToGoogle(URL_READ)).toBe(false)
  })

  it('leaves to Google a page it cannot read, and says so', async () => {
    vi.mocked(guardedFetch).mockRejectedValue(new Error('délai dépassé'))
    expect(await isClosedToGoogle(URL_READ)).toBe(false)
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('délai dépassé'))
  })
})
