import { formatDay } from '@/components/ui'
import { SHOP_TEXT as TEXT, STANDING_TEXT } from '@/lib/leads/labels'
import type { LeadStanding } from '@/lib/leads/standing-store'
import { OutsideLink } from './OutsideLink'

/**
 * Where an online shop stands on Google for what it sells, who holds the first
 * page and the shop it can be compared with (P9f). Only what was read, with its
 * day and the search to do it again.
 */
export function ShopStanding({ shop }: { shop: LeadStanding }) {
  const { query, products, google, outcome } = shop
  return (
    <div className="lead-standing">
      <p><strong>{TEXT.title}{google && query ? `, « ${query} »` : ''}</strong></p>
      <p>{sentence(shop)}</p>
      {google?.known === false && <p>{TEXT.unknown}</p>}
      {!google && outcome !== 'no_product' && products.length > 0 && <p className="meta">{TEXT.products} : {products.join(', ')}</p>}
      {google && <FirstPage page={google} />}
      <p className="meta">
        {STANDING_TEXT.readOn(formatDay(shop.readOn))}
        {google && query && <>{' · '}<OutsideLink href={`https://www.google.fr/search?q=${encodeURIComponent(query)}&hl=fr&gl=fr`}>{STANDING_TEXT.redo}</OutsideLink></>}
      </p>
    </div>
  )
}

function sentence({ outcome, rank }: LeadStanding): string | null {
  if (outcome === 'listed') return TEXT.listed(rank ?? 0)
  return outcome in TEXT.outcome ? TEXT.outcome[outcome as keyof typeof TEXT.outcome] : null
}

function FirstPage({ page: { holders, rival, ai } }: { page: NonNullable<LeadStanding['google']> }) {
  return (
    <>
      {rival ? <p>{TEXT.rival(rival.rank)} : <OutsideLink href={rival.url}>{rival.host}</OutsideLink></p> : <p className="meta">{TEXT.noRival}</p>}
      {(ai === 'cites' || ai === 'unread') && <p className="meta">{TEXT.ai[ai]}</p>}
      {holders.length > 0 && (
        <details className="lead-message__fold">
          <summary>{TEXT.holders(holders.length)}</summary>
          <ul className="lead-message__findings">
            {holders.map(({ rank, host, url, kind }) => (
              <li key={host}>
                {TEXT.holder(rank)} <OutsideLink href={url}>{host}</OutsideLink> <span className="meta">{kind ? TEXT.kinds[kind] : TEXT.unreadKind}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}
