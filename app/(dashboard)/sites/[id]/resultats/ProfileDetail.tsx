// ─────────────────────────────────────────────────────────────────────────────
// La fiche Google, ouverte : ses avis, ce qu'on y fait, ce qui la montre (F1)
// ─────────────────────────────────────────────────────────────────────────────

import type { ReactNode } from 'react'
import { EmptyState, MagnitudeBar, formatDayLong, formatMetric } from '@/components/ui'
import { TONE_BADGE } from '@/components/tone-badge'
import type { Measure, Profile, Review } from '@/lib/gbp/profile-store'
import { awaitsReply, countReviews, filterReviews, isLow, periodLabel, readReviewFilter, replyAddress, replyLabel, REVIEW_FILTERS, type ReviewFilter } from '@/lib/gbp/state'
import { resultsHref } from '@/lib/results/state'
import { PageFilters } from '../PageFilters'
import { Pager, pageOf, ROWS } from '../Pager'
import { loadSiteProfile } from './profile-data'
import { ReviewGesture } from './ReviewGesture'

export async function ProfileDetail({ siteId, asked, page }: { siteId: string; asked?: string; page: number }) {
  const read = await loadSiteProfile(siteId)
  if (read.state === 'unreadable') {
    return <EmptyState variant="error" title="Fiche illisible" description="Ses avis et ses chiffres n’ont pas pu être lus. Réessayez dans un instant." action={{ label: 'Réessayer', href: resultsHref(siteId, { vue: 'fiche' }) }} />
  }
  if (read.state !== 'read') {
    return (
      <EmptyState
        variant="not-connected"
        title={read.state === 'none' ? 'Aucune fiche n’est reliée à ce site' : 'Cette fiche n’a pas encore été lue'}
        description={read.state === 'none' ? 'Choisissez-la dans les réglages : ses avis et ses chiffres arrivent dans la minute.' : 'Lancez la première lecture depuis les réglages : une demi-minute suffit.'}
        action={{ label: 'Ouvrir les réglages', href: `/sites/${siteId}/reglages#fiche` }}
      />
    )
  }
  const { profile, measure, reviews } = read
  return (
    <div className="results">
      <Reviews siteId={siteId} profile={profile} reviews={reviews} filter={readReviewFilter(asked)} asked={page} />
      <Actions measure={measure} />
      <ProfileSearches measure={measure} />
    </div>
  )
}

function Reviews({ siteId, profile, reviews, filter, asked }: { siteId: string; profile: Profile; reviews: readonly Review[]; filter: ReviewFilter; asked: number }) {
  const found = filterReviews(reviews, filter)
  const page = pageOf(asked, found.length)
  const hrefOf = (etat: ReviewFilter, next?: number) => resultsHref(siteId, { vue: 'fiche', etat, page: next })
  return (
    <section aria-labelledby="avis-google" className="pages">
      <div className="pages__bar">
        <h3 id="avis-google" className="pages__title">Avis</h3>
        {reviews.some(awaitsReply) && <a href={replyAddress(profile)} target="_blank" rel="noopener noreferrer" className="btn-secondary">Répondre sur Google</a>}
      </div>
      {reviews.length > 0 && <PageFilters label="Avis à montrer" filters={REVIEW_FILTERS} active={filter} counts={countReviews(reviews)} hrefOf={(id) => hrefOf(id)} />}
      {found.length > 0 ? (
        <ul className="panel page-rows">
          {found.slice((page - 1) * ROWS, page * ROWS).map((review) => <ReviewRow key={review.id} siteId={siteId} review={review} />)}
        </ul>
      ) : (
        <p className="panel pages__empty">
          <strong>{reviews.length === 0 ? 'Aucun avis sur cette fiche' : 'Aucun avis n’attend de réponse'}</strong>
          {reviews.length === 0 ? 'Les premiers comptent le plus : demandez-en à vos clients satisfaits.' : 'Rien n’attend de vous ici.'}
        </p>
      )}
      <Pager page={page} total={found.length} hrefOf={(next) => hrefOf(filter, next)} />
    </section>
  )
}

function ReviewRow({ siteId, review }: { siteId: string; review: Review }) {
  const { id, author, rating, body, reviewed_on: day, replied } = review
  return (
    <li className="page-row">
      <div className="page-row__line review-line">
        <span className={`${TONE_BADGE[isLow(review) ? 'critical' : 'good']} page-row__badge`}>{rating} sur 5</span>
        <div className="page-row__main">
          <h4 className="page-row__title">{author ?? 'Un client'}</h4>
          <p className="page-row__text">{body ?? 'Une note, sans commentaire.'}</p>
        </div>
        <div className="review-line__facts">
          {day && <span>{formatDayLong(day)}</span>}
          <span>{replyLabel(review)}</span>
          {!replied && <ReviewGesture address={`/api/sites/${siteId}/reviews/${id}`} waiting={awaitsReply(review)} author={author ?? 'un client'} />}
        </div>
      </div>
    </li>
  )
}

const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

function Actions({ measure: { calls, directions, website_clicks: visits, months, period_from: from, period_to: to } }: { measure: Measure }) {
  const actions = [{ label: 'Appels', value: calls }, { label: 'Itinéraires demandés', value: directions }, { label: 'Visites du site', value: visits }]
  const known = actions.some(({ value }) => value !== null)
  const max = Math.max(...months.map(({ interactions }) => interactions), 1)
  return (
    <section className="panel results-block" aria-labelledby="fiche-actions">
      <h3 id="fiche-actions" className="pages__title">Ce qu’on y fait</h3>
      <p className="pages__note">{known ? periodLabel({ period_from: from, period_to: to }) : 'Google ne donne pas encore ces chiffres pour cette fiche.'}</p>
      {known && (
        <dl className="result-figures">
          {actions.map(({ label, value }) => (
            <div key={label}>
              <dt className="page-row__weekday">{label}</dt>
              <dd className="page-row__date">{value === null ? '—' : formatMetric(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {months.length > 1 && (
        <Table heads={['Mois', 'Interactions']}>
          {months.map(({ month, interactions }) => (
            <tr key={month}>
              <th scope="row" className="cell-strong results-cell--band">{monthName(month)}</th>
              <td><span className="results-bar"><span className="num">{formatMetric(interactions)}</span><MagnitudeBar value={interactions} max={max} /></span></td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  )
}

function ProfileSearches({ measure: { searches } }: { measure: Measure }) {
  if (searches.length === 0) return null
  return (
    <section className="panel results-block" aria-labelledby="fiche-recherches">
      <h3 id="fiche-recherches" className="pages__title">Les recherches qui la montrent</h3>
      <p className="pages__note">Ce que les gens ont tapé dans Google ou dans Maps quand la fiche leur est apparue.</p>
      <Table heads={['Recherche', 'Fois']} numbers>
        {searches.map(({ term, count, under }) => (
          <tr key={term}>
            <th scope="row" className="cell-strong">{term}</th>
            <td className="cell-num">{under ? `moins de ${count}` : formatMetric(count)}</td>
          </tr>
        ))}
      </Table>
    </section>
  )
}

const Table = ({ heads, numbers = false, children }: { heads: readonly [string, string]; numbers?: boolean; children: ReactNode }) => (
  <div className="scroll-x">
    <table className="data-table">
      <thead>
        <tr>
          <th scope="col">{heads[0]}</th>
          <th scope="col" className={numbers ? 'cell-num' : undefined}>{heads[1]}</th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  </div>
)
