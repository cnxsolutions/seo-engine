import { formatDay } from '@/components/ui'
import { STANDING_TEXT } from '@/lib/leads/labels'
import type { LeadStanding as Standing } from '@/lib/leads/standing-store'
import { OutsideLink } from './OutsideLink'
import { ShopStanding } from './ShopStanding'

type Seen = NonNullable<Standing['own']>

/**
 * Where a prospect stands on Google Maps for its own trade and town, and who is
 * first (P9a), or when it will be looked for; an online shop, on Google (P9f). Only what was read, with its day and the search to do it again.
 * The names and the links come from strangers: text and `http(s)` only (R13).
 */
export function LeadStanding({ standing, note }: { standing: Standing | null; note: string | null }) {
  if (!standing || standing.outcome === 'waiting') return note && <div className="lead-standing"><p className="meta">{note}</p></div>
  if (standing.audience === 'shop') return <ShopStanding shop={standing} />
  const { query, own, competitor } = standing
  const searched = standing.resultsRead > 0
  return (
    <div className="lead-standing">
      <p>
        <strong>{STANDING_TEXT.title}{query ? `, « ${query} »` : ''}</strong>
      </p>
      <p>{sentence(standing)}</p>
      {own && <p>{STANDING_TEXT.own} : <SeenPlace place={own} /></p>}
      {competitor ? (
        <p>{STANDING_TEXT.competitor(competitor.rank)} : <SeenPlace place={competitor} /></p>
      ) : (
        searched && <p className="meta">{STANDING_TEXT.noCompetitor}</p>
      )}
      <p className="meta">
        {STANDING_TEXT.readOn(formatDay(standing.readOn))}
        {query && <>{' · '}<OutsideLink href={`https://www.google.com/maps/search/${encodeURIComponent(query)}?hl=fr`}>{STANDING_TEXT.redo}</OutsideLink></>}
      </p>
    </div>
  )
}

function sentence({ outcome, rank, resultsRead }: Standing): string | null {
  if (outcome === 'ranked') return STANDING_TEXT.place(rank ?? 0, resultsRead)
  const text = outcome in STANDING_TEXT.outcome ? STANDING_TEXT.outcome[outcome as keyof typeof STANDING_TEXT.outcome] : null
  return typeof text === 'function' ? text(resultsRead) : text
}

function SeenPlace({ place: { name, rating, reviews, website } }: { place: Seen }) {
  const facts = [
    rating !== null && STANDING_TEXT.rating(rating),
    reviews !== null ? STANDING_TEXT.reviews(reviews) : STANDING_TEXT.reviewsUnknown,
  ].filter(Boolean).join(', ')
  return (
    <>
      {name}, {facts}
      {website && <>{' · '}<OutsideLink href={website}>{STANDING_TEXT.site}</OutsideLink></>}
    </>
  )
}
