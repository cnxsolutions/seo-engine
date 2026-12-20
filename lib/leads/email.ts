// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the first e-mail to a prospect
// docs/cadrage-leads.md MAIL-1 to MAIL-3, R8, R9, R13; docs/leads-rgpd.md § 3
// ─────────────────────────────────────────────────────────────────────────────
//
// A fixed template filled with the audit's findings (decision 11: no AI, so
// nothing invented). It REFUSES to render without the three blocks of R8 —
// why you receive it, your data, how to never receive another — or with a link
// that is not one: an e-mail without them must not exist, even as a draft.
//
// No image at all (R9: no pixel, no remote picture a client could load), the
// CNX frame of every e-mail of the engine (lib/email/layout.ts), every value
// escaped (R13): the company's name and town come from Sirene, the domain from
// the Internet. The one-click unsubscribe headers of RFC 8058 go with it.

import { actionButton, bulletList, emailFrame, escapeHtml, finePrint, paragraph, safeHref } from '@/lib/email/layout'
import type { OutgoingEmail } from '@/lib/email/templates'
import { headlineChecks, type AuditReport } from '@/src/core/domain/leads/audit'
import { checkText, EMAIL_TEXT } from './audit-text'
import type { ProspectLinks } from './links'

export interface ProspectEmailInput {
  to: string
  company: { name: string; createdOn: string; town: string | null }
  domain: string
  report: AuditReport
  links: ProspectLinks
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A link of the e-mail, escaped — or the refusal to render without it. */
function requiredLink(url: string, what: string): string {
  const href = safeHref(url)
  if (!href) throw new Error(`e-mail de prospection incomplet : ${what}`)
  return href
}

export function renderProspectEmail(input: ProspectEmailInput): OutgoingEmail {
  const name = input.company.name.trim()
  const domain = input.domain.trim()
  if (!name) throw new Error('e-mail de prospection incomplet : nom de l’entreprise')
  if (!DAY.test(input.company.createdOn)) throw new Error('e-mail de prospection incomplet : date de création')
  if (!domain) throw new Error('e-mail de prospection incomplet : site')
  const audit = requiredLink(input.links.audit, 'lien de l’audit')
  const privacy = requiredLink(input.links.privacy, 'lien de la politique de confidentialité')
  const unsubscribe = requiredLink(input.links.unsubscribePage, 'lien de désinscription')
  // The header of RFC 8058 points there: an e-mail whose one click leads nowhere is not rendered either.
  requiredLink(input.links.unsubscribeOneClick, 'désinscription en un clic')

  const context = { town: input.company.town }
  const findings = headlineChecks(input.report).map((check) => checkText(check, context))
  const subjects = input.report.subjects.slice(0, 3)
  const why = EMAIL_TEXT.why(name, input.company.createdOn, domain)

  const body = [
    paragraph(escapeHtml(EMAIL_TEXT.greeting)),
    paragraph(escapeHtml(EMAIL_TEXT.intro(name, domain))),
    findings.length > 0
      ? paragraph(escapeHtml(EMAIL_TEXT.findingsIntro)) +
        bulletList(findings.map((finding) => `<strong>${escapeHtml(finding.title)}</strong>${finding.detail ? ` — ${escapeHtml(finding.detail)}` : ''}`))
      : paragraph(escapeHtml(EMAIL_TEXT.noFindings)),
    paragraph(escapeHtml(EMAIL_TEXT.auditIntro)),
    actionButton(EMAIL_TEXT.auditAction, audit),
    subjects.length > 0 ? paragraph(escapeHtml(EMAIL_TEXT.subjectsIntro)) + bulletList(subjects.map(escapeHtml)) : '',
    paragraph(escapeHtml(EMAIL_TEXT.pitch)),
    paragraph(EMAIL_TEXT.signature.map(escapeHtml).join('<br>')),
  ].join('')

  const html = emailFrame({
    eyebrow: 'CNX Solutions',
    title: `Votre site ${domain}`,
    body,
    action: null,
    footer: [
      finePrint(EMAIL_TEXT.whyTitle, escapeHtml(why)),
      finePrint(EMAIL_TEXT.dataTitle, `${escapeHtml(EMAIL_TEXT.data)} <a href="${privacy}" style="color:#687080;">${escapeHtml(EMAIL_TEXT.dataLink)}</a>.`),
      finePrint(EMAIL_TEXT.optOutTitle, `<a href="${unsubscribe}" style="color:#687080;">${escapeHtml(EMAIL_TEXT.optOutLink)}</a>. ${escapeHtml(EMAIL_TEXT.optOut)}`),
      escapeHtml(EMAIL_TEXT.sender),
    ].join('<br><br>'),
  })

  const text = [
    EMAIL_TEXT.greeting,
    '',
    EMAIL_TEXT.intro(name, domain),
    '',
    ...(findings.length > 0
      ? [EMAIL_TEXT.findingsIntro, ...findings.map((finding) => `- ${finding.title}${finding.detail ? ` — ${finding.detail}` : ''}`)]
      : [EMAIL_TEXT.noFindings]),
    '',
    `${EMAIL_TEXT.auditIntro} ${input.links.audit}`,
    '',
    ...(subjects.length > 0 ? [EMAIL_TEXT.subjectsIntro, ...subjects.map((subject) => `- ${subject}`), ''] : []),
    EMAIL_TEXT.pitch,
    '',
    ...EMAIL_TEXT.signature,
    '',
    '—',
    `${EMAIL_TEXT.whyTitle} — ${why}`,
    '',
    `${EMAIL_TEXT.dataTitle} — ${EMAIL_TEXT.data} ${input.links.privacy}`,
    '',
    `${EMAIL_TEXT.optOutTitle} — ${input.links.unsubscribePage} ${EMAIL_TEXT.optOut}`,
    '',
    EMAIL_TEXT.sender,
  ].join('\n')

  return {
    to: input.to,
    subject: EMAIL_TEXT.subject(domain, findings.length),
    html,
    text,
    headers: {
      'List-Unsubscribe': `<${input.links.unsubscribeOneClick}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  }
}
