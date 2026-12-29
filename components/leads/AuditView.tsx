// ─────────────────────────────────────────────────────────────────────────────
// The mini-audit, as a prospect sees it — docs/design.md § 9.7 (P4, P8, P9b)
// Mobile first (375 px), no client script, styles: app/(prospect)/prospect.css.
// ─────────────────────────────────────────────────────────────────────────────
//
// Pure: it renders the audit it is given. It opens on the prospect's place on
// Google Maps and on who is first (AuditRival.tsx, P9b), then on what the site
// itself says to Google, quoted. A prospect nobody looks for in a town, or whose
// place is not read yet, and a report from before P9b, open on that quote. Every
// value comes through React's escaping, the domain and the quotes included (R13).

import { BrandMark } from '@/components/BrandMark'
import { AUDIT_PAGE_TEXT as TEXT, checkText, CNX_CONTACT } from '@/lib/leads/audit-text'
import { CustomersCard, LeadersCard, OutsideLink, PhoneTestCard, PlaceHeadline, StepsCard, VersusCard } from './AuditRival'
import type { AuditReport, SeenHome } from '@/src/core/domain/leads/audit'

/** About what Google shows of a title and of a description, in characters. */
const TITLE_SHOWN = 60
const DESCRIPTION_SHOWN = 155

export interface AuditViewProps {
  domain: string
  report: AuditReport
  privacyHref: string
  unsubscribeHref: string
}

export function AuditView({ domain, report, privacyHref, unsubscribeHref }: AuditViewProps) {
  const findings = report.checks.filter((check) => check.verdict !== 'ok')
  const { place, rival, test } = report
  // Google's test says more of the speed than our one read: the two must not disagree on the page.
  const good = report.checks.filter((check) => check.verdict === 'ok' && !(check.id === 'speed' && test))

  return (
    <main id="contenu" className="prospect">
      <div className="prospect__inner">
        <p className="prospect__brand">
          <BrandMark size="sm" />
          <span>CNX Solutions</span>
        </p>

        {place ? (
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

        {test && <PhoneTestCard report={report} test={test} />}

        {place && report.seen && (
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
                const text = checkText(check)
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
                  <li key={check.id}>{checkText(check).title}</li>
                ))}
              </ul>
            </>
          )}
        </section>

        <StepsCard report={report} />

        <section className="prospect__card prospect__card--action" aria-labelledby="audit-action">
          <h2 id="audit-action" className="prospect__heading">{TEXT.actionTitle}</h2>
          <p className="prospect__text">{TEXT.actionBody}</p>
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

/** The site's own title and description, cut where a results page cuts them. */
function GooglePreview({ domain, seen }: { domain: string; seen: SeenHome }) {
  return (
    <figure className="prospect-preview">
      <figcaption className="prospect-preview__caption">{TEXT.previewTitle}</figcaption>
      <div className="prospect-preview__result">
        <p className="prospect-preview__site">{domain}</p>
        <p className={seen.title ? 'prospect-preview__title' : 'prospect-preview__missing'}>
          {seen.title ? cut(seen.title, TITLE_SHOWN) : TEXT.previewNoTitle}
        </p>
        <p className={seen.description ? 'prospect-preview__description' : 'prospect-preview__missing'}>
          {seen.description ? cut(seen.description, DESCRIPTION_SHOWN) : TEXT.previewNoDescription}
        </p>
      </div>
      <p className="prospect-preview__note">{TEXT.previewNote}</p>
    </figure>
  )
}

/** Cut at a word, with an ellipsis, as Google does. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text
  const head = text.slice(0, max)
  const space = head.lastIndexOf(' ')
  return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s,;:|–—-]+$/, '')}…`
}
