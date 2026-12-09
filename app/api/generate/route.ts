// ─────────────────────────────────────────────────────────────────────────────
// Generations API — the production feed of the engine
// GET  /api/generate — what the engine really produced (table `generations`)
// POST /api/generate — run one campaign now, and record what it produced
// ─────────────────────────────────────────────────────────────────────────────
//
// WHY THIS ROUTE EXISTS
//
// Steps 4 and 5 of the workflow (/generate, /publish) used to read
// `GET /api/articles`, which serves rows of `articles` — a table nothing in this
// codebase has ever written to. Both pages then read `data.generations`, a key
// that response never contained, and fell back to `data.articles`: an empty
// array of an incompatible shape (no `city`, no `ai_model`, no `page_type`, and
// a `status` union that shares not one member with `GenerationStatus`). The two
// pages were empty by construction, whatever the engine had produced.
//
// Everything the engine produces lives in `generations`. This is the only route
// that serves it, and BOTH pages read it: /generate shows the whole production,
// /publish filters the same feed down to the publication queue. One query, one
// shape, no chance of the two views disagreeing about what exists.

import { NextRequest, NextResponse } from 'next/server'
import { getCampaignById } from '@/lib/db'
import { runCampaignNow } from '@/lib/scheduler/cron'
import { isRefusalKind } from '@/lib/publishing/refusal-labels'
import { createServiceClient } from '@/lib/supabase'
import type { GenerationStatus, PageType } from '@/lib/types'
import { toFeedResearch, type StoredResearchColumns } from '@/lib/serp/research-view'
import { parseDuplicateVerdict } from '@/src/core/domain/existing/verdict'
import type { FeedGeneration, GenerationCounts } from './feed-types'

// ─── Projection ──────────────────────────────────────────────────────────────

/** Every field of the contract that is a column here; the rest are embeds or built from aliases. */
type ProjectedColumn = Exclude<keyof FeedGeneration, 'site' | 'campaign' | 'research'>

/**
 * Every column the two views render, and nothing more.
 *
 * `content` (the full HTML page) and `page_payload` (the same page plus its
 * JSON-LD blocks) are deliberately absent: a feed of fifty pages would weigh
 * megabytes and neither view displays a single character of them.
 *
 * `duplicate_verdict` is here despite being jsonb, and it was measured before
 * being let in: a verdict holds a mode, a date, its reasons and its matches, and
 * the matches are bounded by the candidates the gate is given —
 * `MAX_PROMPT_NEIGHBOURS` is 8 (lib/existing/prompt-block.ts:47). At roughly
 * 200 bytes per match that is well under a kilobyte on a normal row and a few
 * kilobytes in the worst case, two orders of magnitude below the page bodies
 * kept out above. It also cannot be rebuilt client-side: it is the evidence of
 * a decision, not a derivation.
 *
 * `error_message` is the one that matters — it is where the quality gate writes
 * why a page was refused, and the only way to find out why something never
 * shipped. `tokens_used` is absent for a different reason again: no code path in
 * this repository has ever written it, so it is NULL on every row.
 *
 * ONE string literal, deliberately — neither an array joined at runtime nor a
 * concatenation of shorter literals. TypeScript widens both to `string`, and
 * supabase-js parses this argument AT THE TYPE LEVEL: a widened value makes that
 * parse fail and hands back rows typed `ParserError`, which nothing in a
 * `NextResponse.json()` call ever complains about.
 */
const FEED_COLUMNS =
  'id,campaign_id,site_id,city,slug,title,focus_keyword,page_type,status,published_url,published_at,publish_mode,publish_live,publish_notes,refusal_kind,ai_model,error_message,created_at,updated_at,intent,refresh_target_path,refresh_target_generation_id,duplicate_verdict'

/** `'a,b'` → `['a', 'b']`. The only way to check a projection that is a string. */
type SplitOnComma<S extends string> = S extends `${infer Head},${infer Rest}`
  ? [Head, ...SplitOnComma<Rest>]
  : [S]

/**
 * The trap this closes, in both directions.
 *
 * Declaring a field on `FeedGeneration` without adding it here compiles, renders
 * empty in both views, and raises no error anywhere — the column is simply never
 * asked of PostgREST. The reverse, a name misspelt above, costs a 400 from
 * PostgREST at runtime and an empty feed.
 *
 * Neither is left to a reviewer's eye: this alias resolves to `never` the moment
 * the two lists differ either way, and the assignment below stops compiling.
 */
type _ProjectionMatchesContract = [
  | Exclude<ProjectedColumn, SplitOnComma<typeof FEED_COLUMNS>[number]>
  | Exclude<SplitOnComma<typeof FEED_COLUMNS>[number], ProjectedColumn>,
] extends [never]
  ? true
  : never
const _projectionMatchesContract: _ProjectionMatchesContract = true
void _projectionMatchesContract

/**
 * Six scalars out of `page_payload`, never the page itself (SERP-7).
 *
 * The row needs « 5 questions sur 6 traitées » and the date of the reading; the
 * sheet behind them is read on demand, one page at a time, by
 * GET /api/generations/[id]/research. PostgREST extracts these inside Postgres,
 * so the page body above stays out of the response: measured on 60 production
 * rows (09/12/2026), 62 KB without them, 70 KB with them.
 *
 * Kept out of FEED_COLUMNS because they are aliases, not columns of the
 * contract; `toFeedGeneration` folds them into `research`.
 */
const RESEARCH_PROJECTION =
  'research_read_at:page_payload->searchResearch->>readAt,coverage_total:page_payload->coverageCheck->total,coverage_covered:page_payload->coverageCheck->covered,coverage_skipped:page_payload->coverageCheck->skipped,coverage_applies:page_payload->coverageCheck->applies,coverage_meets:page_payload->coverageCheck->meetsThreshold'

/** `'alias:page_payload->…'` → `'alias'`. */
type AliasOf<S extends string> = S extends `${infer Alias}:${string}` ? Alias : never
type ResearchAlias = AliasOf<SplitOnComma<typeof RESEARCH_PROJECTION>[number]>

/** Same guard, for the aliases: a misspelt one would reach `toFeedResearch` as undefined, and every row would lose its figure. */
type _ResearchAliasesMatchRow = [
  | Exclude<keyof StoredResearchColumns, ResearchAlias>
  | Exclude<ResearchAlias, keyof StoredResearchColumns>,
] extends [never]
  ? true
  : never
const _researchAliasesMatchRow: _ResearchAliasesMatchRow = true
void _researchAliasesMatchRow

/** Sites embedded here carry no `wp_app_password` and no `github_token`. */
const SITE_EMBED = 'site:sites(id,name,type,url)'

/** `auto_publish` explains why a finished page is still waiting. */
const CAMPAIGN_EMBED = 'campaign:campaigns(id,name,auto_publish,publish_status)'

const ALL_STATUSES: GenerationStatus[] = [
  'pending',
  'generating',
  'generated',
  'publishing',
  'published',
  'failed',
  'rejected',
]

const PAGE_TYPES: PageType[] = ['pillar', 'child', 'alternative', 'comparative', 'local_pack']

const DEFAULT_LIMIT = 60
const MAX_LIMIT = 200

// ─── GET /api/generate ───────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url)
    const siteId = searchParams.get('site_id') || undefined
    const statuses = parseStatuses(searchParams.get('status'))
    const limit = parseLimit(searchParams.get('limit'))

    const supabase = createServiceClient()

    // Filters first, then order and limit: `.limit()` returns a transform
    // builder, which no longer accepts `.eq()`.
    let filtered = supabase
      .from('generations')
      .select(`${FEED_COLUMNS},${RESEARCH_PROJECTION}, ${SITE_EMBED}, ${CAMPAIGN_EMBED}`)

    if (siteId) filtered = filtered.eq('site_id', siteId)
    if (statuses.length > 0) filtered = filtered.in('status', statuses)

    // The counts must describe the whole scope, not the page of rows returned:
    // a founder filtering on "rejetées" still needs to know that 12 pages are
    // waiting to be published.
    //
    // One `select('status')` and a tally in JS looked cheaper and was WRONG:
    // PostgREST answers at most 1000 rows and says nothing about the rest, so
    // every counter here would have frozen the day a site passed a thousand
    // generations — silently, with no error and no visible break. Seven
    // `head: true` counts are seven round-trips that cannot lie; they run in
    // parallel and transfer no rows at all.
    const tallyQueries = ALL_STATUSES.map((status) => {
      let query = supabase.from('generations').select('id', { count: 'exact', head: true }).eq('status', status)
      if (siteId) query = query.eq('site_id', siteId)
      return query
    })

    const [feed, sites, campaigns, ...tallies] = await Promise.all([
      // `overrideTypes` rather than a cast: without a generated `Database` type,
      // supabase-js infers every column as `any` and every embedded resource as
      // an ARRAY — it cannot know that `site_id` and `campaign_id` are to-one
      // foreign keys, for which PostgREST returns a single object. Stating the
      // row shape here is what lets `toFeedGeneration` be type-checked at all.
      filtered
        .order('created_at', { ascending: false })
        .limit(limit)
        .overrideTypes<FeedRow[], { merge: false }>(),
      supabase.from('sites').select('id,name,type,url').order('name'),
      supabase
        .from('campaigns')
        .select('id,name,site_id,auto_publish,is_active,ai_model')
        .order('created_at', { ascending: false }),
      ...tallyQueries,
    ])

    if (feed.error) throw new Error(feed.error.message)
    if (sites.error) throw new Error(sites.error.message)
    if (campaigns.error) throw new Error(campaigns.error.message)

    const counts = tallyStatuses(tallies)

    return NextResponse.json({
      generations: (feed.data ?? []).map(toFeedGeneration),
      counts,
      sites: sites.data ?? [],
      campaigns: campaigns.data ?? [],
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur interne'
    console.error('[GET /api/generate]', message)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

// ─── POST /api/generate ──────────────────────────────────────────────────────

/**
 * Run one campaign, now.
 *
 * WHAT THIS REPLACED. This handler used to call `generateLocalSeoPage()` and
 * return the page as JSON without writing a single row: the tokens were spent,
 * the page existed for the duration of one HTTP response, and nothing in the
 * product ever saw it again. The /generate page called it with an empty body,
 * so it also answered 400 on every click — a button that could only fail, in
 * front of an endpoint that could only lose its output.
 *
 * `runCampaignNow()` is the real entry point: it opens the `generations` row,
 * builds the RAG context, runs the post-generation pipeline (length, internal
 * links, quality gate), parks a refused page in `rejected` WITH its reasons, and
 * publishes inline when the campaign says so. The response therefore describes
 * an outcome that survives the request.
 *
 * It is deliberately synchronous, like `POST /api/campaigns/[id]/run`: a full
 * page takes minutes, and this is a single-operator tool where the caller is a
 * human who just clicked and is watching.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}))
    const campaignId = typeof body.campaign_id === 'string' ? body.campaign_id : ''

    if (!campaignId) {
      return NextResponse.json(
        { error: 'campaign_id est requis : une génération appartient toujours à une campagne.' },
        { status: 400 }
      )
    }

    const pageType = body.page_type
    if (pageType && !PAGE_TYPES.includes(pageType as PageType)) {
      return NextResponse.json(
        { error: `page_type inconnu : ${pageType}. Valeurs acceptées : ${PAGE_TYPES.join(', ')}` },
        { status: 400 }
      )
    }

    // Credentialed on purpose: `runCampaignNow` publishes inline from
    // `campaign.site` when the campaign auto-publishes.
    const campaign = await getCampaignById(campaignId)
    if (!campaign) {
      return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })
    }

    const result = await runCampaignNow(campaign, {
      targetCity: typeof body.city === 'string' && body.city.trim() ? body.city.trim() : undefined,
      pageType: pageType as PageType | undefined,
    })

    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur interne'
    console.error('[POST /api/generate]', message)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * A row as PostgREST hands it over: three of its fields are looser than the
 * contract, six aliases stand where the contract has `research`, and the
 * contract is what both views believe.
 */
type FeedRow = Omit<FeedGeneration, 'intent' | 'refusal_kind' | 'duplicate_verdict' | 'research'> &
  StoredResearchColumns & {
    intent: string | null
    refusal_kind: string | null
    duplicate_verdict: unknown
  }

/**
 * Settle the fields the database cannot promise.
 *
 * Not decoration: `FeedGeneration` declares `intent` non-nullable and
 * `refusal_kind` as a closed union, and a DTO that says more than the table can
 * back is a lie the views act on.
 */
function toFeedGeneration(row: FeedRow): FeedGeneration {
  // The aliases leave the row here: the contract has `research`, not six loose
  // jsonb values for the views to second-guess.
  const {
    research_read_at,
    coverage_total,
    coverage_covered,
    coverage_skipped,
    coverage_applies,
    coverage_meets,
    ...columns
  } = row
  return {
    ...columns,
    // PostgREST has no `coalesce()` in a select list, so the column default is
    // reapplied here rather than in the projection. A row read before migration
    // 018 landed would otherwise reach the views as `intent: undefined` while
    // the contract swears it is always one of two strings — and a view that
    // separates refreshes from new pages does it by comparing this exact value.
    intent: row.intent === 'refresh' ? 'refresh' : 'create',
    // 016 created this column nude and 018's CHECK is NOT VALID, so the rows
    // already in the table were never verified against the union. Anything it
    // does not name is dropped rather than forwarded, because the views index
    // REFUSAL_TITLES with it and would print `undefined` as a heading.
    refusal_kind: isRefusalKind(row.refusal_kind) ? row.refusal_kind : null,
    // jsonb arrives untyped and may have been written by an older version of the
    // engine, or by hand. This is the domain's only door for it: it never throws
    // and drops every match it cannot recognise.
    duplicate_verdict: parseDuplicateVerdict(row.duplicate_verdict),
    research: toFeedResearch({
      research_read_at,
      coverage_total,
      coverage_covered,
      coverage_skipped,
      coverage_applies,
      coverage_meets,
    }),
  }
}

function parseStatuses(raw: string | null): GenerationStatus[] {
  if (!raw) return []
  const wanted = raw.split(',').map((value) => value.trim())
  // Unknown members are dropped rather than rejected: a stale bookmark must not
  // turn into a 400 in front of a list that would otherwise render fine.
  return ALL_STATUSES.filter((status) => wanted.includes(status))
}

function parseLimit(raw: string | null): number {
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT
  return Math.min(Math.round(parsed), MAX_LIMIT)
}

/**
 * One exact count per status, in the order of `ALL_STATUSES`.
 *
 * A failed count throws rather than being read as zero: "we could not count"
 * and "there are none" are different facts, and printing the second for the
 * first is how a dashboard starts lying.
 */
function tallyStatuses(
  results: Array<{ count: number | null; error: { message: string } | null }>
): GenerationCounts {
  const counts = {
    pending: 0,
    generating: 0,
    generated: 0,
    publishing: 0,
    published: 0,
    failed: 0,
    rejected: 0,
    total: 0,
  } as GenerationCounts

  ALL_STATUSES.forEach((status, index) => {
    const result = results[index]
    if (result?.error) throw new Error(`comptage ${status}: ${result.error.message}`)
    const value = result?.count ?? 0
    counts[status] = value
    counts.total += value
  })

  return counts
}
