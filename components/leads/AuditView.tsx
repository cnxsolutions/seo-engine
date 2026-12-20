// ─────────────────────────────────────────────────────────────────────────────
// The mini-audit, as a prospect sees it — docs/design.md § 9.7 (P4)
// Mobile first (375 px), no client script, styles: app/(prospect)/prospect.css.
// ─────────────────────────────────────────────────────────────────────────────
//
// Pure: it renders the audit it is given. Every value comes through React's
// escaping, the company's name and the domain included (R13).

import { BrandMark } from '@/components/BrandMark'
import { AUDIT_PAGE_TEXT as TEXT, checkText, CNX_CONTACT } from '@/lib/leads/audit-text'
import { countByVerdict, type AuditReport } from '@/src/core/domain/leads/audit'

/** The checks named on the page: the three worst — or, on a sound site, the first three that are fine. */
const SHOWN_CHECKS = 3

export interface AuditViewProps {
  companyName: string
  town: string | null
  domain: string
  report: AuditReport
  privacyHref: string
  unsubscribeHref: string
}

export function AuditView({ companyName, town, domain, report, privacyHref, unsubscribeHref }: AuditViewProps) {
  const counts = countByVerdict(report)
  const shown = report.checks.slice(0, SHOWN_CHECKS)

  return (
    <main id="contenu" className="prospect">
      <div className="prospect__inner">
        <p className="prospect__brand">
          <BrandMark size="sm" />
          <span>CNX Solutions</span>
        </p>

        <section className="prospect__card" aria-labelledby="audit-title">
          <p className="eyebrow">{TEXT.eyebrow}</p>
          <h1 id="audit-title" className="prospect__title">{companyName}</h1>
          <p className="prospect__lede">{TEXT.title(domain)}</p>
          <p className="prospect__meta">{TEXT.readOn(report.readOn)}</p>
          <p className="prospect__summary">{TEXT.summary(report.checks.length, counts.bad, counts.warn)}</p>
        </section>

        <section className="prospect__card" aria-labelledby="audit-findings">
          <h2 id="audit-findings" className="prospect__heading">{TEXT.findingsTitle}</h2>
          {counts.bad + counts.warn === 0 && <p className="prospect__text">{TEXT.allGood}</p>}
          <ol className="prospect-findings">
            {shown.map((check) => {
              const text = checkText(check, { town })
              return (
                <li key={check.id} className={`prospect-finding prospect-finding--${check.verdict}`}>
                  <span className="prospect-finding__verdict">{TEXT.verdicts[check.verdict]}</span>
                  <h3 className="prospect-finding__title">{text.title}</h3>
                  {text.detail && <p className="prospect-finding__detail">{text.detail}</p>}
                </li>
              )
            })}
          </ol>
        </section>

        {report.subjects.length > 0 && (
          <section className="prospect__card" aria-labelledby="audit-subjects">
            <h2 id="audit-subjects" className="prospect__heading">{TEXT.subjectsTitle(companyName)}</h2>
            <p className="prospect__text">{TEXT.subjectsIntro}</p>
            <ol className="prospect-subjects">
              {report.subjects.map((subject) => (
                <li key={subject}>{subject}</li>
              ))}
            </ol>
          </section>
        )}

        <section className="prospect__card prospect__card--action" aria-labelledby="audit-action">
          <h2 id="audit-action" className="prospect__heading">{TEXT.actionTitle}</h2>
          <p className="prospect__text">{TEXT.actionBody}</p>
          <a className="btn-primary btn-lg btn-block" href={`mailto:${CNX_CONTACT}`}>{CNX_CONTACT}</a>
        </section>

        <footer className="prospect__footer">
          <p>{TEXT.limits}</p>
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
