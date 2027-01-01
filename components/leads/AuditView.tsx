// ─────────────────────────────────────────────────────────────────────────────
// The mini-audit, as a prospect sees it — docs/design.md § 9.7 (P4, P8, P9b)
// Mobile first (375 px), no client script, styles: app/(prospect)/prospect.css.
// ─────────────────────────────────────────────────────────────────────────────
//
// Pure: it renders the audit it is given. It opens on the prospect's place on
// Google Maps and on who is first (AuditRival.tsx, P9b), then on what the site
// itself says to Google, quoted. A prospect nobody looks for in a town, or whose
// place is not read yet, and a report from before P9b, open on that quote. A site
// about to open has its own cards (AuditLaunch.tsx, P10), and so has an online shop,
// looked for on Google (AuditShop.tsx, P9f). Every value comes
// through React's escaping, the domain and the quotes included (R13).

import { BrandMark } from '@/components/BrandMark'
import { AUDIT_PAGE_TEXT as TEXT, checkText, CNX_CONTACT } from '@/lib/leads/audit-text'
import { LAUNCH_PAGE_TEXT as LAUNCH_TEXT } from '@/lib/leads/launch-text'
import { shopCheckText, SHOP_PAGE_TEXT } from '@/lib/leads/shop-text'
import { AuditLaunch } from './AuditLaunch'
import { CustomersCard, LeadersCard, OutsideLink, PhoneTestCard, PlaceHeadline, StepsCard, VersusCard } from './AuditRival'
import { AuditShop, ShopStepsCard } from './AuditShop'
import { GooglePreview } from './GooglePreview'
import type { AuditReport } from '@/src/core/domain/leads/audit'
import { homeChecks } from '@/src/core/domain/leads/comparison'

export interface AuditViewProps {
  domain: string
  report: AuditReport
  privacyHref: string
  unsubscribeHref: string
}

export function AuditView({ domain, report, privacyHref, unsubscribeHref }: AuditViewProps) {
  const action = report.launch ? LAUNCH_TEXT : TEXT

  return (
    <main id="contenu" className="prospect">
      <div className="prospect__inner">
        <p className="prospect__brand">
          <BrandMark size="sm" />
          <span>CNX Solutions</span>
        </p>

        {report.launch ? <AuditLaunch domain={domain} report={report} launch={report.launch} /> : <OpenSite domain={domain} report={report} />}

        <section className="prospect__card prospect__card--action" aria-labelledby="audit-action">
          <h2 id="audit-action" className="prospect__heading">{action.actionTitle}</h2>
          <p className="prospect__text">{action.actionBody}</p>
          <a className="btn-primary btn-lg btn-block" href={`mailto:${CNX_CONTACT}`}>{CNX_CONTACT}</a>
        </section>

        <footer className="prospect__footer">
          <p>
            <a href={privacyHref}>{TEXT.privacy}</a>
            {' · '}
            <a href={unsubscribeHref}>{TEXT.unsubscribe}</a>
          </p>
        </footer>
      </div>
    </main>
  )
}

function OpenSite({ domain, report }: { domain: string; report: AuditReport }) {
  const checks = homeChecks(report)
  const findings = checks.filter((check) => check.verdict !== 'ok')
  const { place, rival, shop, test } = report
  const textOf = shop ? shopCheckText : checkText
  const good = checks.filter((check) => check.verdict === 'ok')

  return (
    <>
      {shop ? (
        <AuditShop domain={domain} report={report} shop={shop} />
      ) : place ? (
        <>
          <PlaceHeadline domain={domain} report={report} place={place} />
          <LeadersCard place={place} rival={rival} />
          {rival && <VersusCard report={report} rival={rival} />}
          <CustomersCard report={report} place={place} />
        </>
      ) : (
        <section className="prospect__card" aria-labelledby="audit-title">
          <p className="eyebrow">{TEXT.eyebrow}</p>
          <h1 id="audit-title" className="prospect__title"><OutsideLink href={report.siteUrl}>{domain}</OutsideLink></h1>
          <p className="prospect__meta">{TEXT.readOn(report.readOn)}</p>
          {report.seen && <GooglePreview domain={domain} seen={report.seen} />}
        </section>
      )}

      {test && <PhoneTestCard report={report} test={test} {...(shop && { sentence: test.mainContentMs === null ? null : SHOP_PAGE_TEXT.testSentence(test.mainContentMs, shop.rival) })} />}

      {(place || shop) && report.seen && (
        <section className="prospect__card" aria-label={TEXT.eyebrow}>
          <GooglePreview domain={domain} seen={report.seen} />
          <p className="prospect__note">{TEXT.readOn(report.readOn)}</p>
        </section>
      )}

      <section className="prospect__card" aria-labelledby="audit-findings">
        <h2 id="audit-findings" className="prospect__heading">{findings.length > 0 ? TEXT.findingsTitle : TEXT.cleanTitle}</h2>
        {findings.length === 0 && <p className="prospect__text">{TEXT.allGood}</p>}
        {findings.length > 0 && (
          <ol className="prospect-findings">
            {findings.map((check) => {
              const text = textOf(check)
              return (
                <li key={check.id} className={`prospect-finding prospect-finding--${check.verdict}`}>
                  <h3 className="prospect-finding__title">{text.title}</h3>
                  {text.detail && <p className="prospect-finding__detail">{text.detail}</p>}
                </li>
              )
            })}
          </ol>
        )}
        {good.length > 0 && (
          <>
            <h3 className="prospect-good__heading">{TEXT.goodTitle}</h3>
            <ul className="prospect-good">
              {good.map((check) => (
                <li key={check.id}>{textOf(check).title}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      {shop ? <ShopStepsCard report={report} shop={shop} /> : <StepsCard report={report} />}
    </>
  )
}
