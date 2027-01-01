// ─────────────────────────────────────────────────────────────────────────────
// The audit of an online shop, as its owner sees it — docs/design.md § 9.7 (P9f)
// ─────────────────────────────────────────────────────────────────────────────
//
// The cards of a business of a town (AuditRival.tsx), on Google instead of Google
// Maps: where it stands for what it sells, who is seen first, what the first
// specialised shop has more, how many visits that is, where to start. Red is only
// ever the shop's own gap. Same rules as the rest of the page: no client script, no
// style attribute, escaped text (R13).

import { CUSTOMERS_TEXT, ordinal, RIVAL_TEXT } from '@/lib/leads/audit-rival-text'
import {
  googleSearchUrl, SHOP_PAGE_TEXT as TEXT, shopGapTexts, shopHeadlineText, shopRowText, shopSentence, shopStepText, shopVerdict, visitsCount, visitsTerms,
} from '@/lib/leads/shop-text'
import type { AuditReport, AuditShop as Shop, ShopHolder, ShopRival } from '@/src/core/domain/leads/audit'
import { CLICKS_STUDY_URL } from '@/src/core/domain/leads/demand'
import { isPageOf } from '@/src/core/domain/leads/shelf'
import { shopHeadline, shopRows, shopSteps, visitsAtStake, type ShopRow } from '@/src/core/domain/leads/shop-comparison'
import { Card, OutsideLink } from './AuditRival'

export function AuditShop({ domain, report, shop }: { domain: string; report: AuditReport; shop: Shop }) {
  const verdict = shopVerdict(shop)
  return (
    <>
      <section className="prospect__card" aria-labelledby="audit-title">
        <p className="eyebrow">{RIVAL_TEXT.eyebrow}</p>
        <p className="prospect__site"><OutsideLink href={report.siteUrl}>{domain}</OutsideLink></p>
        <h1 id="audit-title" className="prospect__title">{shopHeadlineText(shopHeadline(report, shop), shop)}</h1>
        <p className="prospect__text">{shopSentence(report, shop)}</p>
        <p className={`prospect-verdict prospect-tone--${verdict.tone}`}>
          {TEXT.verdictLabel}
          <strong>{verdict.text}</strong>
        </p>
      </section>
      <HoldersCard shop={shop} />
      {shop.rival && <ShopVersusCard report={report} rival={shop.rival} />}
      <VisitsCard report={report} shop={shop} />
    </>
  )
}

const SHOWN = 3

/** The first three, the shop compared with when it comes lower, and the prospect; the others by name (B3). */
function HoldersCard({ shop: { query, rank, readOn, holders, rival } }: { shop: Shop }) {
  const shown = holders.filter((holder, index) => index < SHOWN || holder.rank === rival?.rank)
  const others = holders.filter((holder) => !shown.includes(holder)).flatMap(({ host }) => host ?? [])
  const before = shown.filter((holder) => rank === null || holder.rank < rank)
  const you = (
    <li key="you" className={`prospect-leader prospect-leader--you prospect-leader--${rank === null ? 'bad' : 'neutral'}`}>
      <span className="prospect-leader__rank">{rank === null ? RIVAL_TEXT.noRank : ordinal(rank)}</span>
      <span className="prospect-leader__name">{RIVAL_TEXT.you}</span>
      {rank === null && <span className="prospect-leader__reviews">{TEXT.offPage}</span>}
    </li>
  )
  return (
    <Card id="audit-leaders" title={TEXT.holdersTitle(rank === 1)}>
      <ol className="prospect-leaders">
        {before.map((holder) => <Holder key={holder.rank} holder={holder} query={query} />)}
        {you}
        {shown.slice(before.length).map((holder) => <Holder key={holder.rank} holder={holder} query={query} />)}
      </ol>
      {others.length > 0 && <p className="prospect__note">{TEXT.also(others)}</p>}
      <p className="prospect__note">
        <OutsideLink href={googleSearchUrl(query)}>{TEXT.redoSearch}</OutsideLink>
        <br />
        {RIVAL_TEXT.readOn(readOn)} {TEXT.order}
      </p>
    </Card>
  )
}

function Holder({ holder: { rank, host, url }, query }: { holder: ShopHolder; query: string }) {
  return (
    <li className="prospect-leader">
      <span className="prospect-leader__rank">{ordinal(rank)}</span>
      <span className="prospect-leader__name">{host && url ? <OutsideLink href={url}>{host}</OutsideLink> : TEXT.unnamed}</span>
      {url && isPageOf(url, query) && <span className="prospect-leader__reviews">{TEXT.onPage}</span>}
    </li>
  )
}

const OWN_TONE: Readonly<Record<ShopRow['side'], string>> = { behind: 'bad', ahead: 'good', even: 'neutral', unknown: 'neutral' }

function ShopVersusCard({ report, rival }: { report: AuditReport; rival: ShopRival }) {
  const reasons = shopGapTexts(report)
  return (
    <>
      <Card id="audit-versus" title={TEXT.versusTitle(rival)}>
        <table className="prospect-versus">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">{RIVAL_TEXT.criterion}</span></th>
              <th scope="col">{RIVAL_TEXT.you}</th>
              <th scope="col">{RIVAL_TEXT.rival}</th>
            </tr>
          </thead>
          <tbody>
            {shopRows(report).map((row) => {
              const text = shopRowText(row)
              return (
                <tr key={row.id}>
                  <th scope="row">{text.label}<small>{text.hint}</small></th>
                  <td className={`prospect-tone--${OWN_TONE[row.side]}`}>{text.own}<span className="sr-only">{RIVAL_TEXT.sides[row.side]}</span></td>
                  <td className={`prospect-tone--${row.side === 'behind' ? 'good' : 'neutral'}`}>{text.rival}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {rival.url && <p className="prospect__note"><OutsideLink href={rival.url}>{RIVAL_TEXT.rivalSite}</OutsideLink></p>}
      </Card>
      {reasons.length > 0 && (
        <Card id="audit-reasons" title={TEXT.reasonsTitle}>
          <ul className="prospect-reasons">
            {reasons.map(({ title, detail }) => <li key={title}><strong>{title}</strong> {detail}</li>)}
          </ul>
        </Card>
      )}
    </>
  )
}

/** Nothing without a figure from Google, nor for whoever is already among the first (A7). */
function VisitsCard({ report, shop }: { report: AuditReport; shop: Shop }) {
  const visits = visitsAtStake(report)
  const { demand } = report
  if (!visits || !demand) return null
  return (
    <Card id="audit-customers" title={TEXT.visitsTitle}>
      <p className="prospect-verdict prospect-tone--good">
        {TEXT.visitsLabel(shop, visits)}
        <strong>{visitsCount(visits)}</strong>
      </p>
      <dl className="prospect-sum">
        {visitsTerms(demand, shop, visits).map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="prospect__note">
        {CUSTOMERS_TEXT.estimate} {demand.low < demand.high && CUSTOMERS_TEXT.range} {shop.ai !== 'none' && TEXT.aiClicks}
        <br />
        {CUSTOMERS_TEXT.readOn(demand.readOn)}
        <br />
        <OutsideLink href={CLICKS_STUDY_URL}>{CUSTOMERS_TEXT.study}</OutsideLink>
      </p>
    </Card>
  )
}

export function ShopStepsCard({ report, shop }: { report: AuditReport; shop: Shop }) {
  const steps = shopSteps(report, shop)
  if (steps.length === 0) return null
  return (
    <Card id="audit-steps" title={RIVAL_TEXT.stepsTitle}>
      <ol className="prospect-steps">
        {steps.map((step) => {
          const { title, detail } = shopStepText(step, shop.query)
          return <li key={step}><strong>{title}</strong> {detail}</li>
        })}
      </ol>
    </Card>
  )
}
