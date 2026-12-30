// ─────────────────────────────────────────────────────────────────────────────
// The page of a site about to open, as its owner sees it — docs/design.md § 9.7 (P10)
// ─────────────────────────────────────────────────────────────────────────────
//
// Nothing is red here for a page that waits: what it says today, who customers find
// meanwhile, what to have ready on the day, and the tool of the trade. Same rules as
// the rest of the page: no client script, no style attribute, escaped text (R13).

import { AUDIT_PAGE_TEXT } from '@/lib/leads/audit-text'
import { LAUNCH_PAGE_TEXT as TEXT, launchSentence, STEP_TEXT, STUDY, TOOL_TEXT, type ToolText } from '@/lib/leads/launch-text'
import type { AuditReport } from '@/src/core/domain/leads/audit'
import { launchSteps, type AuditLaunch as Launch } from '@/src/core/domain/leads/launch'
import { Card, CustomersCard, LeadersCard, OutsideLink } from './AuditRival'
import { GooglePreview } from './GooglePreview'

export function AuditLaunch({ domain, report, launch }: { domain: string; report: AuditReport; launch: Launch }) {
  const { place, rival, seen } = report
  return (
    <>
      <section className="prospect__card" aria-labelledby="audit-title">
        <p className="eyebrow">{TEXT.eyebrow}</p>
        <p className="prospect__site"><OutsideLink href={report.siteUrl}>{domain}</OutsideLink></p>
        <h1 id="audit-title" className="prospect__title">{TEXT.title(launch)}</h1>
        <p className="prospect__text">
          {launchSentence(launch, domain, report.readOn)} {launch.announced && launch.words > 0 && TEXT.words(launch.words)}
        </p>
      </section>

      {place && rival ? (
        <>
          <LeadersCard place={place} rival={rival} />
          <CustomersCard report={report} place={place} />
        </>
      ) : (
        <StudyCard />
      )}

      <Card id="audit-steps" title={TEXT.stepsTitle}>
        <ol className="prospect-steps">
          {launchSteps(launch, place).map((step) => (
            <li key={step}><strong>{STEP_TEXT[step].title}</strong> {STEP_TEXT[step].detail}</li>
          ))}
        </ol>
      </Card>

      {launch.tool && <ToolCard tool={TOOL_TEXT[launch.tool]} />}

      {/* Hidden from Google, it proposes nothing to it. */}
      {seen && !launch.noindex && (
        <section className="prospect__card" aria-label={AUDIT_PAGE_TEXT.eyebrow}>
          <GooglePreview domain={domain} seen={seen} />
          <p className="prospect__note">{AUDIT_PAGE_TEXT.readOn(report.readOn)}</p>
        </section>
      )}
    </>
  )
}

/** For whoever nobody looks for in a town, or whose place is not read yet. */
function StudyCard() {
  return (
    <Card id="audit-study" title={TEXT.studyTitle}>
      <p className="prospect-verdict prospect-tone--good">
        {TEXT.studyLabel}
        <strong>{STUDY.figure}</strong>
        {STUDY.sentence}
      </p>
      <p className="prospect__text">{STUDY.advice}</p>
      <p className="prospect__note">
        {STUDY.source}
        <br />
        <OutsideLink href={STUDY.url}>{STUDY.link}</OutsideLink>
      </p>
    </Card>
  )
}

function ToolCard({ tool }: { tool: ToolText }) {
  return (
    <Card id="audit-tool" title={tool.title}>
      <p className="prospect__text">{TEXT.toolIntro}</p>
      <ul className="prospect-good">
        {tool.items.map((item) => <li key={item}>{item}</li>)}
      </ul>
      <p className="prospect__text">{tool.ai} {TEXT.toolValidate}</p>
    </Card>
  )
}
