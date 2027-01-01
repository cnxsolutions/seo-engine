// ─────────────────────────────────────────────────────────────────────────────
// The audit's comparison, as a prospect sees it — docs/design.md § 9.7 (P9b)
// ─────────────────────────────────────────────────────────────────────────────
//
// One card per question: where am I, who is seen first, what do they have more,
// why are they called, how many customers is that, how does my site do, where do I start. Red is only ever
// the prospect's own gap; the first one is green or grey (A8).
//
// No client script, no style attribute (the page's CSP refuses both): the bars and
// the rings are drawings whose sizes are attributes. Names and links come from
// strangers: escaped text, and `http(s)` only, checked by `readReport` (R13).

import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import {
  CUSTOMERS_TEXT,
  customersCount,
  customersPeriod,
  customersTerms,
  headlineText,
  mapsSearchUrl,
  phoneTestUrl,
  placeSentence,
  placeVerdict,
  reasonText,
  reviewsText,
  ordinal,
  RIVAL_TEXT as TEXT,
  rowText,
  SCORES,
  scoreTone,
  signOf,
  STEP_TEXT,
  testSentence,
} from '@/lib/leads/audit-rival-text'
import type { AuditPlace, AuditReport, AuditRival, PhoneTest } from '@/src/core/domain/leads/audit'
import { CLICKS_STUDY_URL } from '@/src/core/domain/leads/demand'
import { comparedRows, customersAtStake, firstSteps, headlineOf, more, ownReviews, provenGaps, type ComparedRow } from '@/src/core/domain/leads/comparison'

export function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow">
      {children} <ExternalLink size={14} aria-hidden="true" />
      <span className="sr-only">{TEXT.newTab}</span>
    </a>
  )
}

/** Red is the prospect's own gap, and nothing else. */
const OWN_TONE: Readonly<Record<ComparedRow['side'], string>> = { behind: 'bad', ahead: 'good', even: 'neutral', unknown: 'neutral' }

export function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="prospect__card" aria-labelledby={id}>
      <h2 id={id} className="prospect__heading">{title}</h2>
      {children}
    </section>
  )
}

// ─── Where am I ──────────────────────────────────────────────────────────────

export function PlaceHeadline({ domain, report, place }: { domain: string; report: AuditReport; place: AuditPlace }) {
  const headline = headlineOf(report)
  const verdict = placeVerdict(place)
  return (
    <section className="prospect__card" aria-labelledby="audit-title">
      <p className="eyebrow">{TEXT.eyebrow}</p>
      <p className="prospect__site"><OutsideLink href={report.siteUrl}>{domain}</OutsideLink></p>
      <h1 id="audit-title" className="prospect__title">{headline === 'site' ? domain : headlineText(headline, place)}</h1>
      <p className="prospect__text">{placeSentence(place)}</p>
      {verdict && (
        <p className={`prospect-verdict prospect-tone--${verdict.tone}`}>
          {TEXT.verdictLabel}
          <strong>{verdict.text}</strong>
        </p>
      )}
    </section>
  )
}

// ─── Who is seen first ───────────────────────────────────────────────────────

interface Seen {
  key: string
  rank: number | null
  name: ReactNode
  reviews: string
  count: number | null
  you: boolean
}

export function LeadersCard({ place, rival }: { place: AuditPlace; rival: AuditRival | null }) {
  // A place read before P9b kept only the first competitor.
  const others = place.leaders.length > 0 ? place.leaders : rival ? [rival] : []
  if (others.length === 0) return null
  const rows: Seen[] = others.map((leader) => ({
    key: String(leader.rank),
    rank: leader.rank,
    name: leader.website ? <OutsideLink href={leader.website}>{signOf(leader)}</OutsideLink> : signOf(leader),
    reviews: reviewsText(leader.reviews, leader.rating),
    count: leader.reviews,
    you: false,
  }))
  rows.push({ key: 'you', rank: place.rank, name: TEXT.you, reviews: TEXT.ownReviews(place), count: ownReviews(place), you: true })
  rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))
  const most = Math.max(1, ...rows.map((row) => row.count ?? 0))
  const yours = `prospect-leader prospect-leader--you prospect-leader--${OWN_TONE[more(ownReviews(place), most)]}`

  return (
    <Card id="audit-leaders" title={TEXT.leadersTitle(place.rank === 1)}>
      <ol className="prospect-leaders">
        {rows.map((row) => (
          <li key={row.key} className={row.you ? yours : 'prospect-leader'}>
            <span className="prospect-leader__rank">{row.rank === null ? TEXT.noRank : ordinal(row.rank)}</span>
            <span className="prospect-leader__name">{row.name}</span>
            <span className="prospect-leader__reviews">{row.reviews}</span>
            {row.count !== null && (
              <svg className="prospect-bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">
                <rect width={Math.max(2, Math.round((row.count / most) * 100))} height="4" />
              </svg>
            )}
          </li>
        ))}
      </ol>
      <p className="prospect__note">
        <OutsideLink href={mapsSearchUrl(place.query)}>{TEXT.redoSearch}</OutsideLink>
        <br />
        {TEXT.readOn(place.readOn)}
      </p>
    </Card>
  )
}

// ─── What they have more, and why it matters ─────────────────────────────────

export function VersusCard({ report, rival }: { report: AuditReport; rival: AuditRival }) {
  const gaps = provenGaps(report).slice(0, 3)
  return (
    <>
      <Card id="audit-versus" title={TEXT.versusTitle(rival)}>
        <table className="prospect-versus">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">{TEXT.criterion}</span></th>
              <th scope="col">{TEXT.you}</th>
              <th scope="col">{TEXT.rival}</th>
            </tr>
          </thead>
          <tbody>
            {comparedRows(report).map((row) => {
              const text = rowText(row, report)
              return (
                <tr key={row.id}>
                  <th scope="row">{text.label}<small>{text.hint}</small></th>
                  <td className={`prospect-tone--${OWN_TONE[row.side]}`}>{text.own}<span className="sr-only">{TEXT.sides[row.side]}</span></td>
                  <td className={`prospect-tone--${row.side === 'behind' ? 'good' : 'neutral'}`}>{text.rival}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rival.website && <p className="prospect__note"><OutsideLink href={rival.website}>{TEXT.rivalSite}</OutsideLink></p>}
      </Card>

      {gaps.length > 0 && (
        <Card id="audit-reasons" title={TEXT.reasonsTitle}>
          <ul className="prospect-reasons">
            {gaps.map((row) => {
              const { title, detail } = reasonText(row, report)
              return <li key={row.id}><strong>{title}</strong> {detail}</li>
            })}
          </ul>
        </Card>
      )}
    </>
  )
}

// ─── How many customers that is ──────────────────────────────────────────────

/** Nothing without a figure from Google, nor for whoever is already among the first (A7). */
export function CustomersCard({ report, place }: { report: AuditReport; place: AuditPlace }) {
  const customers = customersAtStake(report)
  const { demand } = report
  if (!customers || !demand) return null
  return (
    <Card id="audit-customers" title={CUSTOMERS_TEXT.title}>
      <p className="prospect-verdict prospect-tone--good">
        {CUSTOMERS_TEXT.verdictLabel(place.query, customersPeriod(customers))}
        <strong>{customersCount(customers)}</strong>
      </p>
      <dl className="prospect-sum">
        {customersTerms(demand, customers).map(({ id, label, value }) => (
          <div key={id}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="prospect__note">
        {CUSTOMERS_TEXT.estimate} {demand.low < demand.high && CUSTOMERS_TEXT.range}
        <br />
        {CUSTOMERS_TEXT.readOn(demand.readOn)}
        <br />
        <OutsideLink href={CLICKS_STUDY_URL}>{CUSTOMERS_TEXT.study}</OutsideLink>
      </p>
    </Card>
  )
}

// ─── Google's test, and where to start ───────────────────────────────────────

const RING_RADIUS = 27
const RING_LENGTH = 2 * Math.PI * RING_RADIUS

export function PhoneTestCard({ report, test, sentence = testSentence(test, report.rival) }: { report: AuditReport; test: PhoneTest; sentence?: string | null }) {
  return (
    <Card id="audit-test" title={TEXT.testTitle}>
      <ul className="prospect-scores">
        {SCORES.map(({ key, label }) => (
          <li key={key} className={`prospect-score prospect-score--${scoreTone(test[key])}`}>
            <svg viewBox="0 0 64 64" role="img" aria-label={`${label} : ${TEXT.score(test[key])}`}>
              <circle className="prospect-score__track" cx="32" cy="32" r={RING_RADIUS} />
              {test[key] !== null && (
                <circle
                  className="prospect-score__ring"
                  cx="32"
                  cy="32"
                  r={RING_RADIUS}
                  transform="rotate(-90 32 32)"
                  strokeDasharray={`${((test[key] / 100) * RING_LENGTH).toFixed(1)} ${RING_LENGTH.toFixed(1)}`}
                />
              )}
              <text x="32" y="38" textAnchor="middle">{test[key] ?? TEXT.noRank}</text>
            </svg>
            <span aria-hidden="true">{label}</span>
          </li>
        ))}
      </ul>
      {sentence && <p className="prospect__text">{sentence}</p>}
      <p className="prospect__note"><OutsideLink href={phoneTestUrl(report.siteUrl)}>{TEXT.redoTest}</OutsideLink></p>
    </Card>
  )
}

export function StepsCard({ report }: { report: AuditReport }) {
  const steps = firstSteps(report)
  if (steps.length === 0) return null
  return (
    <Card id="audit-steps" title={TEXT.stepsTitle}>
      <ol className="prospect-steps">
        {steps.map((step) => (
          <li key={step}><strong>{STEP_TEXT[step].title}</strong> {STEP_TEXT[step].detail}</li>
        ))}
      </ol>
    </Card>
  )
}
