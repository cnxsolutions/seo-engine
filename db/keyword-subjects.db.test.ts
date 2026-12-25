// ─────────────────────────────────────────────────────────────────────────────
// M4 — les sujets d'une campagne against the LOCAL Supabase (migrations 042 to 044)
//
// The store's queries and the SQL functions on real rows: a research asked and
// written in one transaction, the operator's decisions kept by the next one,
// R3 between two campaigns of a site, merges, and the rights: nothing for the
// public keys. Two campaigns of the test's own under Plomberie Martin, removed
// in afterAll with everything that hangs from them.
// ─────────────────────────────────────────────────────────────────────────────

import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Client } from 'pg'
import {
  BuildInProgressError,
  decideSubjects,
  latestResearch,
  listDiscardedKeywords,
  mergeSubjects,
  readKeywordBoard,
  readCampaignKeywords,
  retryFailedSearches,
  supabaseCampaignResearchStore as store,
  type StoredSubject,
} from '@/lib/keywords/campaign-store'
import type { KeywordPayload, ResearchPayload, SubjectPayload } from '@/lib/keywords/subjects'
import { connect } from '../scripts/db-connect.mjs'
import { MARTIN } from './request-fixtures.db'

const STAMP = Date.now().toString(36)
const NOW = new Date()
const FIRST = randomUUID()
const SECOND = randomUUID()
const key = (word: string) => `${word} ${STAMP}`

let db: Client

const subject = (word: string, extra: Partial<SubjectPayload> = {}): SubjectPayload => ({
  key: key(word), main_keyword: key(word), intent: 'local', parent_key: null, volume_low: 10, volume_high: 100, volume_source: 'google_ads',
  competition: 'high', bid_high: 4.5, score: 40,
  score_parts: { volume: 32, intentWeight: 1, bidFactor: 1, zoneFactor: 1, chances: 1, reasons: [] },
  status: 'proposed', covered_by: null, coverage_evidence: [], ...extra,
})
const keyword = (word: string, subjectWord: string | null, extra: Partial<KeywordPayload> = {}): KeywordPayload => ({
  keyword: key(word), keyword_normalized: key(word), origin: 'google_ads', subject_key: subjectWord && key(subjectWord),
  status: 'kept', reason: null, detail: null, volume_low: 10, volume_high: 100, volume_source: 'google_ads', ...extra,
})

/** One research of `campaign`, from its creation to its subjects. */
async function build(campaign: string, payload: Omit<ResearchPayload, 'summary'>) {
  const id = await start(campaign)
  expect(await store.claimBuilding(id, NOW)).toBe(true)
  return store.save(id, { ...payload, summary: { found: 9, studied: 4, discarded: {} } })
}

async function start(campaign: string, ask: string[][] = []): Promise<string> {
  const id = await store.startResearch({ campaignId: campaign, siteId: MARTIN, seeds: [{ keyword: key('graine'), origin: 'seed' }], reuse: [], ask })
  if (!id) throw new Error('une recherche est deja en cours')
  return id
}

async function subjectsOf(campaign: string): Promise<Record<string, StoredSubject>> {
  const { subjects } = await readKeywordBoard(campaign)
  return Object.fromEntries(subjects.map((row) => [row.main_keyword.replace(` ${STAMP}`, ''), row]))
}

/** The campaign's line in the site's « Mots-clés » tab. */
const lineOf = async (campaign: string) => (await readCampaignKeywords(MARTIN)).find((row) => row.id === campaign)

async function keptBy(campaign: string): Promise<string[]> {
  const { rows } = await db.query<{ keyword_normalized: string }>(
    "select keyword_normalized from public.campaign_keywords where campaign_id = $1 and status = 'kept' order by 1", [campaign])
  return rows.map((row) => row.keyword_normalized.replace(` ${STAMP}`, ''))
}

beforeAll(async () => {
  db = await connect({ allow: ['local'], argv: [], quiet: true })
  for (const [id, name] of [[FIRST, 'A'], [SECOND, 'B']]) {
    await db.query(
      `insert into public.campaigns (id, site_id, name, business_type, business_name, keywords, department, communes, page_types, is_active)
       values ($1, $2, $3, 'plombier', 'Plomberie Martin', array['plombier'], 'Aube', array['Troyes'], array['pillar'], false)`,
      [id, MARTIN, `Mots-cles ${name} ${STAMP}`],
    )
  }
})

afterAll(async () => {
  if (!db) return
  await db.query('delete from public.campaigns where id = any($1::uuid[])', [[FIRST, SECOND]])
  await db.end()
})

describe('une recherche', () => {
  it('s ecrit en une fois : sujets, parent, mots-cles, bilan', async () => {
    const written = await build(FIRST, {
      subjects: [subject('plombier', { score: 80 }), subject('chaudiere', { parent_key: key('plombier') }), subject('fuite', { status: 'covered', covered_by: '/fuite', coverage_evidence: ['preuve'] })],
      keywords: [keyword('plombier', 'plombier'), keyword('artisan plombier', 'plombier'), keyword('chaudiere', 'chaudiere'), keyword('fuite', 'fuite', { status: 'covered' }),
        keyword('leroy', null, { status: 'discarded', reason: 'marque' })],
    })
    expect(written).toEqual({ subjects: 3, keywords: 5 })

    const board = await readKeywordBoard(FIRST)
    const subjects = await subjectsOf(FIRST)
    expect(board.subjects[0].main_keyword).toBe(key('plombier'))
    expect(board.keywords).toHaveLength(4)
    expect(subjects.chaudiere.parent_id).toBe(subjects.plombier.id)
    expect(subjects.plombier).toMatchObject({ bid_high: 4.5, competition: 'high', volume_source: 'google_ads' })
    expect(subjects.fuite).toMatchObject({ status: 'covered', covered_by: '/fuite', coverage_evidence: ['preuve'] })
    expect(await latestResearch(FIRST)).toMatchObject({ status: 'built', subjects_count: 3, summary: { found: 9, studied: 4 } })
    expect((await listDiscardedKeywords(FIRST, 'marque', 0)).map((row) => row.keyword)).toEqual([key('leroy')])
    expect(await listDiscardedKeywords(FIRST, 'marque', 100)).toEqual([])

    expect(await lineOf(FIRST)).toMatchObject({
      active: false, offerValidated: false, research: { status: 'built', subjects_count: 3 },
      searches: { total: 0, waiting: 0, place: null }, subjects: { proposed: 2, validated: 0, published: 0 },
    })
    expect(await lineOf(SECOND)).toMatchObject({ research: null, subjects: { proposed: 0, validated: 0, published: 0 } })
  })

  it('une seule a la fois par campagne, et prise par un seul passage', async () => {
    const id = await start(SECOND, [[key('couvreur'), key('toiture')], [key('zinguerie')]])
    expect(await store.hasActiveResearch(SECOND)).toBe(true)
    expect(await store.startResearch({ campaignId: SECOND, siteId: MARTIN, seeds: [], reuse: [], ask: [[key('double')]] })).toBeNull()
    const { rows: queued } = await db.query<{ id: string; seeds: string[] }>(
      'select id, seeds from public.keyword_research_runs where campaign_id = $1 order by requested_at', [SECOND])
    expect(queued.map((run) => run.seeds)).toEqual([[key('couvreur'), key('toiture')], [key('zinguerie')]])
    expect((await latestResearch(SECOND))?.run_ids.sort()).toEqual(queued.map((run) => run.id).sort())
    expect(await lineOf(SECOND)).toMatchObject({ research: { status: 'searching' }, searches: { total: 2, waiting: 2, retrying: 0, failed: 0 } })

    // One search given up, the other asked again: the operator puts the first back in the queue, once.
    await db.query("update public.keyword_research_runs set status = 'failed', outcome = 'failed', detail = 'x', finished_at = now() where id = $1", [queued[0].id])
    await db.query("update public.keyword_research_runs set outcome = 'failed' where id = $1", [queued[1].id])
    expect((await readKeywordBoard(SECOND)).searches).toMatchObject({ total: 2, waiting: 1, retrying: 1, failed: 1, place: { rank: expect.any(Number), ready: { day: expect.any(String) } } })
    expect(await retryFailedSearches(SECOND)).toBe(1)
    expect(await retryFailedSearches(SECOND)).toBe(0)
    expect((await readKeywordBoard(SECOND)).searches).toMatchObject({ waiting: 2, retrying: 1, failed: 0 })

    const claims = await Promise.all([store.claimBuilding(id, NOW), store.claimBuilding(id, NOW)])
    expect(claims.filter(Boolean)).toHaveLength(1)
    await store.failResearch(id, 'test')
    await db.query('delete from public.keyword_research_runs where campaign_id = $1', [SECOND])
    expect(await store.hasActiveResearch(SECOND)).toBe(false)
  })

  it('coupee par un redemarrage, elle est fermee en echec', async () => {
    await store.claimBuilding(await start(SECOND), new Date(NOW.getTime() - 3_600_000))
    expect(await store.failStaleBuilds(new Date(NOW.getTime() - 900_000), 'interrompue')).toBeGreaterThanOrEqual(1)
    expect(await latestResearch(SECOND)).toMatchObject({ status: 'failed', detail: 'interrompue' })
  })
})

describe('les decisions', () => {
  it('survivent a la recherche suivante ; une proposition qui ne ressort pas disparait', async () => {
    const before = await subjectsOf(FIRST)
    expect(await decideSubjects(FIRST, [before.plombier.id], 'validated')).toEqual([before.plombier.id])
    expect(await decideSubjects(FIRST, [before.plombier.id], 'validated')).toEqual([])
    expect(await decideSubjects(FIRST, [before.fuite.id], 'validated')).toEqual([])
    expect(await decideSubjects(SECOND, [before.chaudiere.id], 'discarded')).toEqual([])

    await build(FIRST, { subjects: [subject('robinet')], keywords: [keyword('robinet', 'robinet')] })

    const after = await subjectsOf(FIRST)
    expect(Object.keys(after).sort()).toEqual(['plombier', 'robinet'])
    expect(after.plombier).toMatchObject({ id: before.plombier.id, status: 'validated' })
    expect(await lineOf(FIRST)).toMatchObject({ research: { status: 'built', subjects_count: 1 }, subjects: { proposed: 1, validated: 1 } })
    expect(await keptBy(FIRST)).toEqual(['artisan plombier', 'plombier', 'robinet'])
    expect((await store.decidedSubjects(FIRST))[0]).toMatchObject({ key: key('plombier'), keywords: expect.arrayContaining([key('artisan plombier')]) })
  })

  it('un sujet valide retrouve par une variante, puis traite par une page, garde et reserve tous ses mots-cles', async () => {
    await build(FIRST, {
      subjects: [subject('plombier', { status: 'covered', covered_by: '/plombier' }), subject('robinet')],
      keywords: [keyword('artisan plombier', 'plombier', { status: 'covered', volume_low: 500, volume_high: 500 }), keyword('robinet', 'robinet')],
    })
    expect(await keptBy(FIRST)).toEqual(['artisan plombier', 'plombier', 'robinet'])
    expect((await subjectsOf(FIRST)).plombier).toMatchObject({ status: 'validated', covered_by: '/plombier' })
    expect((await readKeywordBoard(FIRST)).keywords.find((row) => row.keyword === key('artisan plombier'))?.volume_high).toBe(500)
  })

  it('attendent la fin d un rangement, qui les effacerait', async () => {
    const { plombier, robinet } = await subjectsOf(FIRST)
    const id = await start(FIRST)
    expect(await decideSubjects(FIRST, [plombier.id], 'validated')).toEqual([])
    await store.claimBuilding(id, NOW)
    await expect(decideSubjects(FIRST, [robinet.id], 'discarded')).rejects.toBeInstanceOf(BuildInProgressError)
    await expect(mergeSubjects(FIRST, plombier.id, [robinet.id])).rejects.toBeInstanceOf(BuildInProgressError)
    await store.failResearch(id, 'test')
    expect((await readKeywordBoard(FIRST)).built?.id).not.toBe(id)
  })

  it('R3 : un mot-cle n est retenu que par une campagne du site, et se libere quand son sujet est ecarte', async () => {
    const payload = { subjects: [subject('plombier'), subject('debouchage')], keywords: [keyword('plombier', 'plombier'), keyword('debouchage', 'debouchage')] }
    await build(SECOND, payload)
    expect(await keptBy(SECOND)).toEqual(['debouchage'])
    expect((await store.keptElsewhere(MARTIN, SECOND)).map((row) => row.keyword)).toContain(key('plombier'))

    const { plombier } = await subjectsOf(FIRST)
    await decideSubjects(FIRST, [plombier.id], 'discarded')
    await build(SECOND, payload)
    expect(await keptBy(SECOND)).toEqual(['debouchage', 'plombier'])
    expect(await decideSubjects(FIRST, [plombier.id], 'proposed')).toEqual([])
    expect((await subjectsOf(FIRST)).plombier.status).toBe('discarded')
  })

  it('une fusion reunit les mots-cles, le meilleur volume et les sous-sujets', async () => {
    await build(SECOND, {
      subjects: [subject('douche', { score: 5 }), subject('salle de bain', { volume_low: 100, volume_high: 1000, score: 60 }), subject('baignoire', { parent_key: key('salle de bain') })],
      keywords: [keyword('douche', 'douche'), keyword('salle de bain', 'salle de bain'), keyword('baignoire', 'baignoire')],
    })
    const before = await subjectsOf(SECOND)
    expect(await mergeSubjects(FIRST, before.douche.id, [before['salle de bain'].id])).toBe(0)
    expect(await mergeSubjects(SECOND, before.douche.id, [before['salle de bain'].id])).toBe(1)

    const after = await subjectsOf(SECOND)
    expect(after['salle de bain']).toBeUndefined()
    expect(after.douche).toMatchObject({ volume_high: 1000, score: 60 })
    expect(after.baignoire.parent_id).toBe(after.douche.id)
    expect((await readKeywordBoard(SECOND)).keywords.filter((row) => row.subject_id === after.douche.id)).toHaveLength(2)

    // Merged is decided: still « à décider », but no research takes it apart.
    expect((await store.decidedSubjects(SECOND)).map((row) => row.key)).toContain(key('douche'))
    await build(SECOND, { subjects: [subject('evier')], keywords: [keyword('evier', 'evier')] })
    const later = await subjectsOf(SECOND)
    expect(later.douche).toMatchObject({ id: after.douche.id, status: 'proposed' })
    expect(await keptBy(SECOND)).toEqual(expect.arrayContaining(['douche', 'evier', 'salle de bain']))
  })
})

describe('droits', () => {
  it('ni les tables ni les fonctions ne s ouvrent aux cles publiques', async () => {
    const tables = await db.query(
      `select tbl, role, privilege
         from unnest(array['public.keyword_researches', 'public.keyword_subjects', 'public.campaign_keywords']) as tbl,
              unnest(array['anon', 'authenticated']) as role,
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as privilege
        where has_table_privilege(role, tbl, privilege)`,
    )
    expect(tables.rows).toEqual([])
    const functions = await db.query(
      `select fn, role from unnest(array['public.keyword_store_research(uuid, jsonb)', 'public.keyword_decide_subjects(uuid, uuid[], text)',
                                         'public.keyword_merge_subjects(uuid, uuid, uuid[])', 'public.keyword_refuse_while_building(uuid)',
                                         'public.keyword_start_research(uuid, uuid, jsonb, uuid[], jsonb, text, text)']) as fn,
              unnest(array['anon', 'authenticated']) as role
        where has_function_privilege(role, fn, 'EXECUTE')`,
    )
    expect(functions.rows).toEqual([])
  })
})
