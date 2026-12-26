// ─────────────────────────────────────────────────────────────────────────────
// F1 — the Google profiles, against the LOCAL Supabase (migration 049): what the
// account shows, one profile per site, a reading kept whole, what is refused to
// the public key. The rules of the maps and of the posts, which the same script
// brings, are proved here too: their base is ready before their screens.
//
// Its own sites and its own profiles; everything is deleted in afterAll.
// ─────────────────────────────────────────────────────────────────────────────

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import { followKeywords, keywordsOf, mapsProfileOfSite, measuresOf, saveArea, storeProposals, supabasePositionStore as places } from '@/lib/gbp/maps-store'
import { changePost, savePosting, supabasePostStore as posts, type PostingProfile } from '@/lib/gbp/post-store'
import { countAwaited, latestMeasure, linkProfile, listProfiles, profileOfSite, reviewsOf, setReviewAside, supabaseProfileStore as store } from '@/lib/gbp/profile-store'
import type { ListedProfile, ProfileReading, ReadReview } from '@/src/core/domain/gbp/profile'
import { connect } from '../scripts/db-connect.mjs'

const STAMP = Date.now().toString()
const NOW = new Date('2026-12-22T08:00:00Z')

const listed = (last: number, overrides: Partial<ListedProfile> = {}): ListedProfile => ({
  listing: `${STAMP}${last}`, feature: `9${STAMP}${last}`, name: `Fiche ${last} ${STAMP}`, address: 'Troyes', verified: true, ...overrides,
})
const review = (key: string, overrides: Partial<ReadReview> = {}): ReadReview => ({ key, author: 'Client', rating: 5, text: null, reviewedOn: '2026-12-20', replied: false, ...overrides })
const reading = (reviews: ReadReview[], overrides: Partial<ProfileReading> = {}): ProfileReading => ({
  rating: 4.5, reviewCount: reviews.length, reviews, period: { from: '2026-07', to: '2026-11' }, views: { value: 7335, change: -1.6 }, interactions: null,
  calls: 0, directions: null, websiteClicks: null, months: [{ month: '2026-11', interactions: 12 }], searches: [{ term: 'plombier', count: 15, under: true }], searchesTotal: null, ...overrides,
})

let db: Client
let site: string
let other: string
let first: string
let second: string

const one = async (sql: string, values: unknown[]): Promise<string> => (await db.query<{ id: string }>(sql, values)).rows[0].id
const newSite = (name: string) => one(`insert into public.sites (name, url, type) values ($1, $2, 'wordpress') returning id`, [`${name} ${STAMP}`, `https://${name}-${STAMP}.test`])
const profileId = (last: number) => one('select id from public.gbp_profiles where listing = $1', [`${STAMP}${last}`])
const codeOf = (gesture: Promise<unknown>) => gesture.then(() => null, (error: { code?: string }) => error.code)

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  ;[site, other] = [await newSite('fiche'), await newSite('voisin')]
  await store.saveListed([listed(1), listed(2)], NOW)
  ;[first, second] = [await profileId(1), await profileId(2)]
})

afterAll(async () => {
  if (!db) return
  await db.query('delete from public.gbp_profiles where listing like $1', [`${STAMP}%`])
  await db.query('delete from public.sites where id = any($1::uuid[])', [[site, other]])
  await db.end()
})

describe('les fiches du compte', () => {
  it('se relisent sans doublon, et suivent ce que Google en dit', async () => {
    await store.saveListed([listed(1, { name: `Nouveau nom ${STAMP}`, verified: false })], NOW)
    const mine = (await listProfiles()).filter(({ listing }) => listing.startsWith(STAMP))
    expect(mine.map(({ id, business_name, verified, site_id }) => ({ id, business_name, verified, site_id }))).toEqual([
      { id: second, business_name: `Fiche 2 ${STAMP}`, verified: true, site_id: null },
      { id: first, business_name: `Nouveau nom ${STAMP}`, verified: false, site_id: null },
    ])
  })

  it('vont a un site chacune, et un site n’en a qu’une', async () => {
    expect(await linkProfile(site, first)).toBeNull()
    expect(await linkProfile(other, first)).toBe('taken')
    expect(await linkProfile(site, '00000000-0000-4000-8000-000000000000')).toBe('unknown')
    expect((await profileOfSite(site))?.id).toBe(first)

    await db.query(`update public.gbp_profiles set posting = 'auto' where id = $1`, [first])
    expect(await linkProfile(site, second)).toBeNull()
    expect((await profileOfSite(site))?.id).toBe(second)
    // The one let go posts nothing any more.
    expect((await db.query('select site_id, posting from public.gbp_profiles where id = $1', [first])).rows).toEqual([{ site_id: null, posting: 'off' }])

    expect(await linkProfile(site, null)).toBeNull()
    expect(await profileOfSite(site)).toBeNull()
    expect(await linkProfile(site, first)).toBeNull()
    expect((await store.linked()).filter(({ listing }) => listing.startsWith(STAMP)).map(({ id }) => id)).toEqual([first])
  })
})

describe('une lecture', () => {
  it('se garde entiere, un jour apres l’autre', async () => {
    await store.storeReading(first, '2026-12-22', reading([review('a'), review('b', { rating: 1 })]), NOW)
    // Read twice in a day: the last one stands.
    await store.storeReading(first, '2026-12-22', reading([review('a'), review('b', { rating: 1 })], { calls: 3 }), NOW)
    expect(await latestMeasure(first)).toMatchObject({
      measured_on: '2026-12-22', rating: 4.5, review_count: 2, views: 7335, views_change: -1.6, interactions: null, calls: 3, directions: null,
      period_from: '2026-07-01', period_to: '2026-11-30', months: [{ month: '2026-11', interactions: 12 }], searches: [{ term: 'plombier', count: 15, under: true }],
    })
    expect(await profileOfSite(site)).toMatchObject({ read_outcome: 'ok', read_detail: null, last_synced_at: expect.stringContaining('2026-12-22') })
  })

  it('garde la premiere date d’un avis, et oublie celui que Google ne montre plus', async () => {
    await store.storeReading(first, '2026-12-29', reading([review('a', { reviewedOn: '2026-12-15', replied: true })]), new Date('2026-12-29T08:00:00Z'))
    expect((await reviewsOf(first, '2026-12-29')).map(({ reviewed_on, replied }) => ({ reviewed_on, replied }))).toEqual([{ reviewed_on: '2026-12-20', replied: true }])
    expect(await reviewsOf(first, '2026-12-22')).toHaveLength(2)
    expect((await latestMeasure(first))?.measured_on).toBe('2026-12-29')
  })

  it('un avis laisse sans reponse ne s’attend plus, et la lecture suivante ne l’oublie pas', async () => {
    const day = new Date('2026-12-30T08:00:00Z')
    const again = () => store.storeReading(first, '2026-12-30', reading([review('a', { rating: 2, replied: true }), review('low', { rating: 3 }), review('good', { rating: 4 })]), day)
    const awaited = async () => (await countAwaited([{ id: first, last_synced_at: day.toISOString() }], 3)).get(first) ?? 0
    await again()
    // « b », one star, is no longer on the profile: Google did not show it that day.
    expect(await awaited()).toBe(1)
    const low = (await reviewsOf(first, '2026-12-30')).find(({ rating }) => rating === 3)
    if (!low) throw new Error('avis absent')
    expect(await setReviewAside(other, low.id, day)).toBe(false)
    expect(await awaited()).toBe(1)
    expect(await setReviewAside(site, low.id, day)).toBe(true)
    await again()
    expect(await awaited()).toBe(0)
    expect(await setReviewAside(site, low.id, null)).toBe(true)
    expect(await awaited()).toBe(1)
    await db.query(`delete from public.gbp_measures where profile_id = $1 and measured_on = '2026-12-30'`, [first])
    await db.query(`update public.gbp_profiles set last_synced_at = '2026-12-29T08:00:00Z' where id = $1`, [first])
  })

  it('en echec, ne touche pas aux chiffres d’avant', async () => {
    await store.noteFailure(first, 'no_access', 'accès refusé', new Date('2027-01-05T08:00:00Z'))
    expect(await profileOfSite(site)).toMatchObject({ read_outcome: 'no_access', read_detail: 'accès refusé', last_synced_at: expect.stringContaining('2026-12-29') })
    expect((await latestMeasure(first))?.measured_on).toBe('2026-12-29')
  })

  it('refusee par la base, n’enregistre rien', async () => {
    await expect(store.storeReading(first, '2027-01-06', reading([review('c', { rating: 9 })]), NOW)).rejects.toThrow('mesure non enregistrée')
    expect((await latestMeasure(first))?.measured_on).toBe('2026-12-29')
  })
})

describe('la place sur Google Maps', () => {
  const texts = async (tracked: boolean) => (await keywordsOf(first)).filter((keyword) => keyword.tracked === tracked).map(({ keyword }) => keyword)
  const idOf = async (text: string) => {
    const found = (await keywordsOf(first)).find(({ keyword }) => keyword === text)
    if (!found) throw new Error(`mot-clé absent : ${text}`)
    return found.id
  }

  it('une nouvelle proposition remplace l’ancienne, jamais ce qui est suivi', async () => {
    await storeProposals(first, [{ keyword: 'agence web', service: 'Sites' }, { keyword: 'agence seo', service: 'Référencement' }])
    expect(await followKeywords(first, [await idOf('agence web')], ['Création de logo'])).toBeNull()
    await storeProposals(first, [{ keyword: 'Agence Web', service: 'Sites internet' }, { keyword: 'graphiste', service: 'Image' }])
    expect((await texts(true)).sort()).toEqual(['Création de logo', expect.stringMatching(/^agence web$/i)])
    expect(await texts(false)).toEqual(['graphiste'])
    // Typed twice, it is still one keyword.
    expect(await followKeywords(first, [await idOf('graphiste')], ['création de LOGO'])).toBeNull()
    expect((await texts(true)).sort()).toEqual(['Création de logo', 'graphiste'])
  })

  it('refuse le onzieme, et garde le choix d’avant', async () => {
    expect(await followKeywords(first, [], Array.from({ length: 11 }, (_, index) => `metier ${index}`))).toBe('too_many')
    expect(await texts(true)).toHaveLength(2)
  })

  it('une seule mesure a la fois, sauf si la premiere est perdue', async () => {
    const at = new Date('2026-12-22T15:00:00Z')
    expect((await places.followed()).filter(({ id }) => id === first)).toHaveLength(1)
    expect(await places.claim(first, at)).toBe(true)
    expect(await places.claim(first, new Date('2026-12-22T15:05:00Z'))).toBe(false)
    expect(await places.claim(first, new Date('2026-12-22T15:20:00Z'))).toBe(true)
    await places.finish(first, 'ok', null)
    expect(await places.claim(first, new Date('2026-12-22T15:21:00Z'))).toBe(true)
    await places.finish(first, 'ok', null)
    expect(await mapsProfileOfSite(site)).toMatchObject({ ranked_outcome: 'ok', ranked_detail: null })
  })

  it('un essai illisible n’efface pas la place lue le meme jour', async () => {
    const keywordId = await idOf('graphiste')
    const read = { keywordId, keyword: 'graphiste', outcome: 'found' as const, rank: 4, read: 56, leaders: ['Alpha', 'Beta', 'Gamma'] }
    const missed = { keywordId, keyword: 'graphiste', outcome: 'unreadable' as const, rank: null, read: 0, leaders: [] }
    await places.savePositions('2026-12-22', [read])
    await places.savePositions('2026-12-22', [missed])
    await places.savePositions('2026-12-29', [missed])
    await places.savePositions('2026-12-29', [{ ...read, rank: 2 }])
    expect((await measuresOf([keywordId], '2026-12-01')).get(keywordId)).toEqual([
      { measured_on: '2026-12-29', outcome: 'found', rank: 2, results_read: 56, leaders: ['Alpha', 'Beta', 'Gamma'] },
      { measured_on: '2026-12-22', outcome: 'found', rank: 4, results_read: 56, leaders: ['Alpha', 'Beta', 'Gamma'] },
    ])
    expect((await measuresOf([keywordId], '2026-12-25')).get(keywordId)).toHaveLength(1)
  })

  it('une autre ville oublie le centre de la premiere', async () => {
    await places.savePoint(first, '10000 Troyes', { lat: 48.2973, lng: 4.0744 })
    expect(await mapsProfileOfSite(site)).toMatchObject({ search_area: '10000 Troyes', search_lat: 48.2973, search_lng: 4.0744 })
    await saveArea(first, '51100 Reims')
    expect(await mapsProfileOfSite(site)).toMatchObject({ search_area: '51100 Reims', search_lat: null, search_lng: null })
  })
})

describe('ce que la base refuse', () => {
  it('plus de dix mots-cles suivis, et une place sans rang', async () => {
    await db.query('select public.local_store_keywords($1, $2)', [first, JSON.stringify(Array.from({ length: 11 }, (_, index) => ({ keyword: `mot ${index}`, keyword_key: `mot ${index}` })))])
    const ids = (await db.query<{ id: string }>('select id from public.local_keywords where profile_id = $1', [first])).rows.map(({ id }) => id)
    expect(await codeOf(db.query('select public.local_track_keywords($1, $2::uuid[])', [first, ids]))).toBe('23514')
    expect((await db.query<{ count: number }>('select public.local_track_keywords($1, $2::uuid[]) as count', [first, ids.slice(0, 10)])).rows[0].count).toBe(10)
    expect(await codeOf(db.query(`insert into public.local_rankings (keyword_id, measured_on, outcome) values ($1, '2026-12-22', 'found')`, [ids[0]]))).toBe('23514')
  })

  it('un second envoi tant qu’on ne sait pas si le premier est parti', async () => {
    const post = (status: string) =>
      db.query(
        `insert into public.gbp_posts (site_id, profile_id, angle, summary, summary_fingerprint, status, cta_action_type) values ($1, $2, 'service', 'texte', $3, $4, 'CALL')`,
        [site, first, `${status}${STAMP}`, status],
      )
    await post('incertain')
    expect(await codeOf(post('publishing'))).toBe('23505')
    await post('generated')
  })
})

describe('les posts de la fiche', () => {
  // The profile of the site is `first`; what the base refuses left it two posts, cleared here.
  const SENT = new Date('2026-12-29T08:30:00Z')
  const linked = async (): Promise<PostingProfile> => {
    const found = (await posts.linked()).find(({ id }) => id === first)
    if (!found) throw new Error('fiche absente')
    return found
  }
  const add = async (summary: string, approvedAt: string | null = null) => {
    await posts.add(await linked(), { angle: 'service', summary: `${summary} ${STAMP}`, link: 'https://exemple.test/fuite', generationId: null, model: 'claude-sonnet', approvedAt })
    const added = (await posts.postsOf(first)).find((post) => post.summary === `${summary} ${STAMP}`)
    if (!added) throw new Error('post absent')
    return added.id
  }
  const statusOf = async (id: string) => (await posts.postsOf(first)).find((post) => post.id === id)?.status

  beforeAll(() => db.query('delete from public.gbp_posts where profile_id = $1', [first]))

  it('le rythme se garde, et quitter l’automatique retire l’accord donne d’avance', async () => {
    await savePosting(first, 'auto', 14)
    expect(await linked()).toMatchObject({ posting: 'auto', posting_every_days: 14 })
    const id = await add('Accord d’avance', SENT.toISOString())
    await savePosting(first, 'review', 7)
    expect((await posts.postsOf(first)).find((post) => post.id === id)?.approved_at).toBeNull()
    expect(await changePost(site, id, { status: 'discarded' })).toBe(true)
  })

  it('un seul envoi a la fois : le second clic ne prend rien, un autre post non plus', async () => {
    const [one, two] = [await add('Premier'), await add('Second')]
    expect(await posts.claimSending(one, SENT)).toEqual({ summary: `Premier ${STAMP}`, cta_url: 'https://exemple.test/fuite' })
    expect(await posts.claimSending(one, SENT)).toBeNull()
    expect(await posts.claimSending(two, SENT)).toBeNull()
    // On its way, it can neither be changed nor set aside.
    expect(await changePost(site, one, { summary: 'autre texte' })).toBe(false)
    expect(await changePost(site, one, { status: 'discarded' })).toBe(false)

    await posts.settle(one, { status: 'incertain', remote_state: 'unknown' })
    expect(await posts.claimSending(two, SENT)).toBeNull()
    await posts.settle(one, { status: 'published', published_at: SENT.toISOString(), remote_name: `${STAMP}1`, remote_state: null })
    expect(await posts.claimSending(two, SENT)).not.toBeNull()
    await posts.settle(two, { status: 'failed', remote_state: 'refused', approved_at: null })
    expect([await statusOf(one), await statusOf(two)]).toEqual(['published', 'failed'])
  })

  it('les posts ecrits a la main entrent une fois, jamais les notres', async () => {
    const seen = [{ id: `${STAMP}1`, text: `Premier ${STAMP}`, state: 'online' as const }, { id: `${STAMP}2`, text: `Écrit à la main ${STAMP}`, state: 'online' as const }, { id: `${STAMP}3`, text: `En attente ${STAMP}`, state: 'pending' as const }]
    await posts.mirror(await linked(), seen)
    await posts.mirror(await linked(), seen)
    expect((await posts.postsOf(first)).filter(({ source }) => source === 'remote').map(({ summary, status }) => [summary, status])).toEqual([[`Écrit à la main ${STAMP}`, 'published']])
  })

  it('un post ne se change que depuis son site', async () => {
    const id = await add('Troisième')
    expect(await changePost(other, id, { status: 'discarded' })).toBe(false)
    expect(await changePost(site, id, { summary: 'Texte relu' })).toBe(true)
    expect((await posts.postsOf(first)).find((post) => post.id === id)?.summary).toBe('Texte relu')
  })
})

describe('acces', () => {
  it('rien n’est lisible ni executable avec la cle publique', async () => {
    const tables = await db.query(
      `select tbl, role, privilege
         from unnest(array['public.gbp_profiles', 'public.gbp_posts', 'public.gbp_measures', 'public.gbp_reviews', 'public.local_keywords', 'public.local_rankings']) as tbl,
              unnest(array['anon', 'authenticated']) as role,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
        where has_table_privilege(role, tbl, privilege)`,
    )
    expect(tables.rows).toEqual([])
    const functions = await db.query(
      `select fn, role from unnest(array['public.gbp_link_profile(uuid, uuid)', 'public.gbp_store_reading(uuid, date, jsonb, jsonb, timestamptz)',
                                         'public.local_store_keywords(uuid, jsonb)', 'public.local_track_keywords(uuid, uuid[])']) as fn,
              unnest(array['anon', 'authenticated']) as role
        where has_function_privilege(role, fn, 'EXECUTE')`,
    )
    expect(functions.rows).toEqual([])
  })
})

it('tout s’efface avec le site, les noms des clients compris', async () => {
  await db.query('delete from public.sites where id = $1', [site])
  const left = await db.query(
    `select (select count(*) from public.gbp_profiles where id = $1)::int as profiles, (select count(*) from public.gbp_reviews where profile_id = $1)::int as reviews,
            (select count(*) from public.gbp_measures where profile_id = $1)::int as measures, (select count(*) from public.local_keywords where profile_id = $1)::int as keywords`,
    [first],
  )
  expect(left.rows).toEqual([{ profiles: 0, reviews: 0, measures: 0, keywords: 0 }])
})
