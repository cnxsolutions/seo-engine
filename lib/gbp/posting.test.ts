import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OnlinePost } from '@/src/core/domain/gbp/posting'
import type { PostBrowser } from './browser'
import type { Post, PostingProfile, PostStore } from './post-store'
import type { PostFacts, WrittenPost } from './post-writer'
import { runPosting, settleDoubt, startSending, writePost, type PostingDeps } from './posting'

/** Tuesday 22 December 2026, 9:30 in Paris. */
const NOW = new Date('2026-12-22T08:30:00Z')
const PAGE = { url: 'https://exemple.test/fuite', title: 'Fuite', content: '', generationId: 'g1', isNew: true }
const TEXT = 'Une fuite ne prévient jamais : coupez l’eau au compteur avant notre arrivée.'

const profile = (overrides: Partial<PostingProfile> = {}): PostingProfile & { site_id: string } => ({
  id: 'p1', listing: '1000000000000000011', business_name: 'Plomberie Martin', address_line: null, verified: true, posting: 'review', posting_every_days: 7, ...overrides, site_id: 's1',
})
const post = (overrides: Partial<Post> = {}): Post => ({
  id: 'a', source: 'engine', angle: 'service', summary: TEXT, cta_url: PAGE.url, status: 'generated', remote_state: null, error_message: null,
  approved_at: null, sending_at: null, published_at: null, created_at: '2026-12-22T08:00:00Z', ...overrides,
})
const shown = (overrides: Partial<OnlinePost> = {}): OnlinePost => ({ id: '77', text: TEXT, state: 'online', ...overrides })

interface World {
  posts?: Post[]
  profiles?: PostingProfile[]
  /** What Google lists before the form, and after it. */
  before?: OnlinePost[]
  after?: OnlinePost[]
  listed?: Awaited<ReturnType<PostBrowser['posts']>>['outcome']
  published?: Partial<Awaited<ReturnType<PostBrowser['publish']>>>
  blocked?: boolean
  off?: boolean
  free?: boolean
  written?: WrittenPost
}

function setUp({ posts = [], profiles = [profile()], before = [], after = [shown()], listed = 'ok', published = {}, blocked = false, off = false, free = true, written }: World = {}) {
  const rows = posts.map((row) => ({ ...row }))
  const row = (id: string) => rows.find((candidate) => candidate.id === id)
  const store = {
    linked: vi.fn<PostStore['linked']>(async () => profiles),
    postsOf: vi.fn<PostStore['postsOf']>(async () => rows.map((entry) => ({ ...entry }))),
    add: vi.fn<PostStore['add']>(async (_profile, { angle, summary, link, approvedAt }) => { rows.unshift(post({ id: 'new', angle, summary, cta_url: link, approved_at: approvedAt })) }),
    claimSending: vi.fn<PostStore['claimSending']>(async (id, now) => {
      const taken = free ? row(id) : undefined
      if (!taken) return null
      Object.assign(taken, { status: 'publishing', sending_at: now.toISOString(), approved_at: now.toISOString() })
      return { summary: taken.summary, cta_url: taken.cta_url }
    }),
    settle: vi.fn<PostStore['settle']>(async (id, change) => { Object.assign(row(id) ?? {}, change) }),
    mirror: vi.fn<PostStore['mirror']>(async () => {}),
  }
  const browser = {
    posts: vi.fn<PostBrowser['posts']>(async () => ({ outcome: listed, detail: listed === 'ok' ? null : 'écran', posts: listed === 'ok' ? before : [] })),
    publish: vi.fn<PostBrowser['publish']>(async () => ({ outcome: 'ok', detail: null, posts: after, clicked: true, ...published })),
  }
  const session = { session: async () => ({ status: blocked ? ('login_required' as const) : ('ok' as const), detail: null, changed_at: '' }), blockSession: vi.fn(async () => {}) }
  const write = vi.fn<PostingDeps['write']>(async () => written ?? { plan: { angle: 'faq', page: PAGE }, text: TEXT })
  const deps: PostingDeps = { store, browser: off ? null : browser, session, write, facts: async () => ({}) as PostFacts, now: () => NOW, pause: async () => {} }
  return { deps, store, browser, session, write, row: (id = 'a') => row(id) }
}

async function send(world: ReturnType<typeof setUp>, id = 'a') {
  const started = await startSending(profile(), id, world.deps)
  if ('refusal' in started) throw new Error(`refused: ${started.refusal}`)
  return started.run()
}

beforeEach(() => {
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {})
})

describe('writing one', () => {
  it('keeps it for the owner to read, or approves it when the profile posts alone', async () => {
    const reviewed = setUp()
    expect(await writePost(profile(), reviewed.deps)).toBe('written')
    expect(reviewed.store.add).toHaveBeenCalledWith(expect.anything(), { angle: 'faq', summary: TEXT, link: PAGE.url, generationId: 'g1', model: 'claude-sonnet', approvedAt: null })
    const alone = setUp()
    await writePost(profile({ posting: 'auto' }), alone.deps)
    expect(alone.store.add.mock.calls[0][1].approvedAt).toBe(NOW.toISOString())
  })

  it.each(['generated', 'failed', 'publishing', 'incertain'] as const)('one at a time: not while another is %s', async (status) => {
    const world = setUp({ posts: [post({ status })] })
    expect(await writePost(profile(), world.deps)).toBe('waiting')
    expect(world.write).not.toHaveBeenCalled()
  })

  it('shows the writer what was said, set aside included, and stores nothing unfit', async () => {
    const world = setUp({ posts: [post({ status: 'discarded' }), post({ id: 'b', status: 'published' })], written: { refusal: 'unfit' } })
    expect(await writePost(profile(), world.deps)).toBe('unfit')
    expect(world.write.mock.calls[0][1]).toHaveLength(2)
    expect(world.store.add).not.toHaveBeenCalled()
  })
})

describe('starting to send', () => {
  const refusal = async (world: ReturnType<typeof setUp>, target = profile(), id = 'a') => {
    const started = await startSending(target, id, world.deps)
    expect(world.browser.publish).not.toHaveBeenCalled()
    return 'refusal' in started ? started.refusal : null
  }

  it('says why it cannot', async () => {
    expect(await refusal(setUp({ posts: [post()], off: true }))).toBe('off')
    expect(await refusal(setUp({ posts: [post()], blocked: true }))).toBe('stopped')
    expect(await refusal(setUp({ posts: [post()] }), profile({ verified: false }))).toBe('unverified')
    expect(await refusal(setUp({ posts: [post({ status: 'published' })] }))).toBe('moved')
    expect(await refusal(setUp({ posts: [post()] }), profile(), 'another')).toBe('moved')
    expect(await refusal(setUp({ posts: [post(), post({ id: 'b', status: 'incertain' })] }))).toBe('doubt')
    expect(await refusal(setUp({ posts: [post()], free: false }))).toBe('doubt')
  })

  it('two a week at most, the owner’s own posts aside', async () => {
    const done = (id: string, overrides: Partial<Post> = {}) => post({ id, status: 'published', published_at: '2026-12-20T08:00:00Z', ...overrides })
    expect(await refusal(setUp({ posts: [post(), done('b'), done('c')] }))).toBe('week_full')
    expect(await refusal(setUp({ posts: [post(), done('b'), done('c', { source: 'remote' })] }))).toBeNull()
  })

  it('a second click finds it already on its way', async () => {
    const world = setUp({ posts: [post()] })
    expect('run' in (await startSending(profile(), 'a', world.deps))).toBe(true)
    expect(await startSending(profile(), 'a', world.deps)).toEqual({ refusal: 'doubt' })
  })
})

describe('sending', () => {
  it('is online once Google shows it', async () => {
    const world = setUp({ posts: [post()] })
    expect(await send(world)).toBe('published')
    expect(world.browser.publish).toHaveBeenCalledWith('1000000000000000011', { text: TEXT, link: PAGE.url })
    expect(world.row()).toMatchObject({ status: 'published', published_at: NOW.toISOString(), remote_name: '77', remote_state: null })
  })

  it('never sends what is already there', async () => {
    const world = setUp({ posts: [post()], before: [shown({ id: '55' }), shown({ id: '56', text: 'Écrit à la main par le propriétaire.' })] })
    expect(await send(world)).toBe('published')
    expect(world.browser.publish).not.toHaveBeenCalled()
    expect(world.row()).toMatchObject({ status: 'published', remote_name: '55' })
    expect(world.store.mirror.mock.calls[0][1]).toEqual([shown({ id: '56', text: 'Écrit à la main par le propriétaire.' })])
  })

  it('stays in doubt when the click got no clear answer', async () => {
    const lost = setUp({ posts: [post()], published: { outcome: 'failed', detail: 'coupé', posts: [] } })
    expect(await send(lost)).toBe('in_doubt')
    expect(lost.row()).toMatchObject({ status: 'incertain', remote_state: 'unknown', error_message: 'coupé' })
    const held = setUp({ posts: [post()], after: [shown({ state: 'pending' })] })
    expect(await send(held)).toBe('in_doubt')
    expect(held.row()).toMatchObject({ status: 'incertain', remote_state: 'waiting' })
  })

  it('says when Google refuses it', async () => {
    const world = setUp({ posts: [post()], after: [shown({ state: 'refused' })] })
    expect(await send(world)).toBe('refused')
    expect(world.row()).toMatchObject({ status: 'failed', remote_state: 'refused', approved_at: null })
  })

  it('goes back in line when nothing was clicked: by itself if Chrome was taken, with a new agreement otherwise', async () => {
    const taken = setUp({ posts: [post()], listed: 'busy' })
    expect(await send(taken)).toBe('not_sent')
    expect(taken.browser.publish).not.toHaveBeenCalled()
    expect(taken.row()).toMatchObject({ status: 'generated', remote_state: 'busy', approved_at: NOW.toISOString() })

    const lost = setUp({ posts: [post()], published: { outcome: 'failed', detail: 'formulaire inconnu', clicked: false, posts: [] } })
    expect(await send(lost)).toBe('not_sent')
    expect(lost.row()).toMatchObject({ status: 'generated', remote_state: 'failed', approved_at: null })
  })

  it('stops everything when Google wants someone, even after the click', async () => {
    const before = setUp({ posts: [post()], listed: 'login_required' })
    expect(await send(before)).toBe('not_sent')
    expect(before.session.blockSession).toHaveBeenCalledWith('login_required', 'écran', NOW)
    const after = setUp({ posts: [post()], published: { outcome: 'challenge', detail: 'robot', posts: [], clicked: true } })
    expect(await send(after)).toBe('in_doubt')
    expect(after.session.blockSession).toHaveBeenCalledTimes(1)
  })

  it('a base that breaks in the middle leaves a doubt, not a lost post', async () => {
    const world = setUp({ posts: [post()] })
    world.store.mirror.mockRejectedValueOnce(new Error('réseau'))
    expect(await send(world)).toBe('in_doubt')
    expect(world.row()).toMatchObject({ status: 'incertain' })
  })
})

describe('a post in doubt', () => {
  const doubt = post({ status: 'incertain', sending_at: '2026-12-22T07:00:00Z' })

  it('is read again, never sent again', async () => {
    const found = setUp({ posts: [doubt], before: [shown()] })
    expect(await settleDoubt(profile(), found.deps)).toBe('published')
    expect(found.row()).toMatchObject({ status: 'published', published_at: '2026-12-22T07:00:00Z' })
    const gone = setUp({ posts: [doubt] })
    expect(await settleDoubt(profile(), gone.deps)).toBe('refused')
    expect(gone.row()).toMatchObject({ status: 'failed', remote_state: 'absent' })
    for (const world of [found, gone]) expect(world.browser.publish).not.toHaveBeenCalled()
  })

  it('stays so when Google shows nothing', async () => {
    const world = setUp({ posts: [doubt], listed: 'failed' })
    expect(await settleDoubt(profile(), world.deps)).toBe('failed')
    expect(world.store.settle).not.toHaveBeenCalled()
    expect(await settleDoubt(profile(), setUp({ posts: [post()] }).deps)).toBe('nothing')
  })
})

describe('the pass', () => {
  it('writes the post that is due, and leaves it to be read', async () => {
    const world = setUp()
    expect(await runPosting(world.deps)).toEqual({ written: 1, sent: 0, notSent: 0 })
    expect(world.browser.publish).not.toHaveBeenCalled()
  })

  it('writes and sends for a profile that posts alone', async () => {
    const world = setUp({ profiles: [profile({ posting: 'auto' })] })
    expect(await runPosting(world.deps)).toEqual({ written: 1, sent: 1, notSent: 0 })
    expect(world.row('new')).toMatchObject({ status: 'published' })
  })

  it.each([
    ['a profile that asked for none', profile({ posting: 'off' }), []],
    ['a profile Google has not verified', profile({ verified: false }), []],
    ['a post of five days ago', profile(), [post({ status: 'published', published_at: '2026-12-17T08:00:00Z' })]],
    ['a post waiting to be read', profile(), [post()]],
    ['a post that was refused', profile(), [post({ status: 'failed' })]],
  ])('does nothing for %s', async (_what, target, posts) => {
    const world = setUp({ profiles: [target], posts })
    expect(await runPosting(world.deps)).toEqual({ written: 0, sent: 0, notSent: 0 })
    expect(world.write).not.toHaveBeenCalled()
    expect(world.browser.publish).not.toHaveBeenCalled()
  })

  it('sends what kept its agreement, even when the rhythm was turned off', async () => {
    const world = setUp({ profiles: [profile({ posting: 'off' })], posts: [post({ approved_at: '2026-12-21T08:00:00Z' })] })
    expect(await runPosting(world.deps)).toEqual({ written: 0, sent: 1, notSent: 0 })
  })

  it('settles the doubt first, and writes nothing while it lasts', async () => {
    const lasting = setUp({ profiles: [profile({ posting: 'auto' })], posts: [post({ status: 'incertain', sending_at: '2026-12-22T08:10:00Z' })] })
    expect(await runPosting(lasting.deps)).toEqual({ written: 0, sent: 0, notSent: 0 })
    expect(lasting.browser.posts).toHaveBeenCalledTimes(1)
    expect(lasting.write).not.toHaveBeenCalled()
  })

  it('one profile that breaks does not stop the next', async () => {
    const world = setUp({ profiles: [profile({ id: 'broken' }), profile()] })
    world.store.postsOf.mockRejectedValueOnce(new Error('base'))
    expect(await runPosting(world.deps)).toMatchObject({ written: 1 })
  })
})
