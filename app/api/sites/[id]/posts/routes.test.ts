import { beforeEach, describe, expect, it, vi } from 'vitest'

const after = vi.hoisted(() => vi.fn())
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after }))
vi.mock('@/lib/gbp/post-store', () => ({ supabasePostStore: { linked: vi.fn() }, changePost: vi.fn() }))
vi.mock('@/lib/gbp/posting', () => ({ writePost: vi.fn(), settleDoubt: vi.fn(), startSending: vi.fn() }))

const { changePost, supabasePostStore } = await import('@/lib/gbp/post-store')
const { settleDoubt, startSending, writePost } = await import('@/lib/gbp/posting')
const { AiOutputError } = await import('@/lib/ai/openai')
const write = (await import('./route')).POST
const verify = (await import('./verification/route')).POST
const { DELETE, PUT } = await import('./[postId]/route')
const publish = (await import('./[postId]/publication/route')).POST

const SITE = '11111111-1111-4111-8111-111111111111'
const POST = '22222222-2222-4222-8222-222222222222'
const asked = (body: unknown = {}) => new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body) })
const at = (id = SITE, postId = POST) => ({ params: Promise.resolve({ id, postId }) })
const errorOf = async (response: Response) => [response.status, ((await response.json()) as { error?: string }).error ?? null]

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(supabasePostStore.linked).mockResolvedValue([{ id: 'p1', site_id: SITE }] as never)
  vi.mocked(changePost).mockResolvedValue(true)
})

describe('a profile of this site is needed', () => {
  it('to write, to verify, to send', async () => {
    const elsewhere = '33333333-3333-4333-8333-333333333333'
    for (const id of [elsewhere, 'x']) {
      expect((await write(asked(), at(id))).status).toBe(404)
      expect((await verify(asked(), at(id))).status).toBe(404)
      expect((await publish(asked({ text: 'Un post' }), at(id))).status).toBe(404)
    }
    expect(startSending).not.toHaveBeenCalled()
    expect(changePost).not.toHaveBeenCalled()
  })
})

describe('writing one', () => {
  it('says what came of it', async () => {
    vi.mocked(writePost).mockResolvedValueOnce('written')
    expect((await write(asked(), at())).status).toBe(200)
    vi.mocked(writePost).mockResolvedValueOnce('waiting')
    expect(await errorOf(await write(asked(), at()))).toEqual([409, expect.stringContaining('attend déjà')])
    vi.mocked(writePost).mockResolvedValueOnce('nothing_to_say')
    expect(await errorOf(await write(asked(), at()))).toEqual([422, expect.stringContaining('aucune page')])
    vi.mocked(writePost).mockRejectedValueOnce(new AiOutputError('empty', 'post', 'vide'))
    expect((await write(asked(), at())).status).toBe(502)
    vi.mocked(writePost).mockRejectedValueOnce(new Error('gbp_posts'))
    expect(await errorOf(await write(asked(), at()))).toEqual([500, expect.not.stringContaining('gbp_posts')])
  })
})

describe('changing one', () => {
  it('keeps the text as typed, or sets it aside', async () => {
    expect((await PUT(asked({ text: ' Un post \n' }), at())).status).toBe(200)
    expect(changePost).toHaveBeenCalledWith(SITE, POST, { summary: 'Un post' })
    expect((await DELETE(asked(), at())).status).toBe(200)
    expect(changePost).toHaveBeenLastCalledWith(SITE, POST, { status: 'discarded' })
  })

  it('refuses what Google would, and a post that left meanwhile', async () => {
    expect(await errorOf(await PUT(asked({ text: ' ' }), at()))).toEqual([422, expect.stringContaining('vide')])
    expect(await errorOf(await PUT(asked({ text: 'a'.repeat(1_501) }), at()))).toEqual([422, expect.stringContaining('trop long')])
    expect((await PUT(asked({}), at())).status).toBe(422)
    expect((await PUT(asked({ text: 'Un post' }), at(SITE, 'x'))).status).toBe(404)
    expect(changePost).not.toHaveBeenCalled()
    vi.mocked(changePost).mockResolvedValue(false)
    expect((await DELETE(asked(), at())).status).toBe(409)
  })
})

describe('sending one', () => {
  it('sends the text on the screen, behind the answer', async () => {
    const run = vi.fn(async () => 'published' as const)
    vi.mocked(startSending).mockResolvedValue({ run })
    expect((await publish(asked({ text: 'Un post relu' }), at())).status).toBe(202)
    expect(changePost).toHaveBeenCalledWith(SITE, POST, { summary: 'Un post relu' })
    expect(startSending).toHaveBeenCalledWith(expect.objectContaining({ id: 'p1' }), POST)
    expect(run).not.toHaveBeenCalled()
    expect(after).toHaveBeenCalledWith(run)
  })

  it.each([['off', 'production'], ['stopped', 'se reconnecter'], ['week_full', 'Deux posts'], ['doubt', 'déjà en route'], ['moved', 'Rechargez'], ['unverified', 'valide']] as const)('%s: says why it does not leave', async (refusal, words) => {
    vi.mocked(startSending).mockResolvedValue({ refusal })
    expect(await errorOf(await publish(asked({ text: 'Un post' }), at()))).toEqual([409, expect.stringContaining(words)])
    expect(after).not.toHaveBeenCalled()
  })

  it('starts nothing for a post that moved', async () => {
    vi.mocked(changePost).mockResolvedValue(false)
    expect((await publish(asked({ text: 'Un post' }), at())).status).toBe(409)
    expect(startSending).not.toHaveBeenCalled()
  })
})

describe('verifying one', () => {
  it('is done when the doubt is gone, whatever it became', async () => {
    for (const outcome of ['published', 'refused', 'nothing'] as const) {
      vi.mocked(settleDoubt).mockResolvedValueOnce(outcome)
      expect((await verify(asked(), at())).status).toBe(200)
    }
  })

  it.each([['in_doubt', 'toujours pas'], ['stopped', 'se reconnecter'], ['busy', 'quelques minutes'], ['failed', 'écran attendu']] as const)('%s: says so', async (outcome, words) => {
    vi.mocked(settleDoubt).mockResolvedValue(outcome)
    expect(await errorOf(await verify(asked(), at()))).toEqual([503, expect.stringContaining(words)])
  })
})
