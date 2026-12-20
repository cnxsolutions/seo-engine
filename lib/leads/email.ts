// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the two e-mails to a prospect: the first one, and the reminder
// docs/cadrage-leads.md MAIL-1 to MAIL-4, MAIL-7, R8, R9, R13; docs/leads-rgpd.md § 3
// ─────────────────────────────────────────────────────────────────────────────
//
// A fixed template filled with the audit's findings (decision 11: no AI, so
// nothing invented). It REFUSES to render without the three blocks of R8 —
// why you receive it, your data, how to never receive another — or with a link
// that is not one: an e-mail without them must not exist, even as a draft. The
// reminder (decision 9: once, at J+6, shorter) carries the same three blocks.
//
// No image at all (R9: no pixel, no remote picture a client could load), the
// CNX frame of every e-mail of the engine (lib/email/layout.ts), every value
// escaped (R13): the company's name and town come from Sirene, the domain from
// the Internet, the corrections from the operator. The one-click unsubscribe
// headers of RFC 8058 go with both.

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
  /** The operator's subject (MAIL-4); the template's when null or absent. */
  subject?: string | null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A link of the e-mail, escaped — or the refusal to render without it. */
function requiredLink(url: string, what: string): string {
  const href = safeHref(url)
  if (!href) throw new Error(`e-mail de prospection incomplet : ${what}`)
  return href
}

interface Checked {
  name: string
  domain: string
  subject: string | null
  audit: string
  privacy: string
  unsubscribe: string
}

/** What both e-mails cannot go without, checked before a line is written. */
function checkedInput(input: ProspectEmailInput): Checked {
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
  // A subject is one line: a line break would let it write headers of its own.
  const subject = input.subject?.replace(/\s+/g, ' ').trim() || null
  return { name, domain, subject, audit, privacy, unsubscribe }
}

/** The three blocks of R8, as HTML and as text. */
function footer(input: ProspectEmailInput, checked: Checked, reminder: boolean): { html: string; text: string[] } {
  const why = EMAIL_TEXT.why(checked.name, input.company.createdOn, checked.domain, reminder)
  return {
    html: [
      finePrint(EMAIL_TEXT.whyTitle, escapeHtml(why)),
      finePrint(EMAIL_TEXT.dataTitle, `${escapeHtml(EMAIL_TEXT.data)} <a href="${checked.privacy}" style="color:#687080;">${escapeHtml(EMAIL_TEXT.dataLink)}</a>.`),
      finePrint(EMAIL_TEXT.optOutTitle, `<a href="${checked.unsubscribe}" style="color:#687080;">${escapeHtml(EMAIL_TEXT.optOutLink)}</a>. ${escapeHtml(EMAIL_TEXT.optOut)}`),
      escapeHtml(EMAIL_TEXT.sender),
    ].join('<br><br>'),
    text: [
      '—',
      `${EMAIL_TEXT.whyTitle} — ${why}`,
      '',
      `${EMAIL_TEXT.dataTitle} — ${EMAIL_TEXT.data} ${input.links.privacy}`,
      '',
      `${EMAIL_TEXT.optOutTitle} — ${input.links.unsubscribePage} ${EMAIL_TEXT.optOut}`,
      '',
      EMAIL_TEXT.sender,
    ],
  }
}

function oneClickHeaders(links: ProspectLinks): Record<string, string> {
  return {
    'List-Unsubscribe': `<${links.unsubscribeOneClick}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  }
}

export function renderProspectEmail(input: ProspectEmailInput): OutgoingEmail {
  const checked = checkedInput(input)
  const { name, domain } = checked
  const context = { town: input.company.town }
  const findings = headlineChecks(input.report).map((check) => checkText(check, context))
  const subjects = input.report.subjects.slice(0, 3)
  const foot = footer(input, checked, false)

  const body = [
    paragraph(escapeHtml(EMAIL_TEXT.greeting)),
    paragraph(escapeHtml(EMAIL_TEXT.intro(name, domain))),
    findings.length > 0
      ? paragraph(escapeHtml(EMAIL_TEXT.findingsIntro)) +
        bulletList(findings.map((finding) => `<strong>${escapeHtml(finding.title)}</strong>${finding.detail ? ` — ${escapeHtml(finding.detail)}` : ''}`))
      : paragraph(escapeHtml(EMAIL_TEXT.noFindings)),
    paragraph(escapeHtml(EMAIL_TEXT.auditIntro)),
    actionButton(EMAIL_TEXT.auditAction, checked.audit),
    subjects.length > 0 ? paragraph(escapeHtml(EMAIL_TEXT.subjectsIntro)) + bulletList(subjects.map(escapeHtml)) : '',
    paragraph(escapeHtml(EMAIL_TEXT.pitch)),
    paragraph(EMAIL_TEXT.signature.map(escapeHtml).join('<br>')),
  ].join('')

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
    ...foot.text,
  ].join('\n')

  return {
    to: input.to,
    subject: checked.subject ?? EMAIL_TEXT.subject(domain, findings.length),
    html: emailFrame({ eyebrow: 'CNX Solutions', title: `Votre site ${domain}`, body, action: null, footer: foot.html }),
    text,
    headers: oneClickHeaders(input.links),
  }
}

/** The reminder (MAIL-7): the audit's link again, and the promise that it is the last message. */
export function renderReminderEmail(input: ProspectEmailInput): OutgoingEmail {
  const checked = checkedInput(input)
  const foot = footer(input, checked, true)

  const body = [
    paragraph(escapeHtml(EMAIL_TEXT.greeting)),
    paragraph(escapeHtml(EMAIL_TEXT.reminderIntro(checked.domain))),
    actionButton(EMAIL_TEXT.auditAction, checked.audit),
    paragraph(escapeHtml(EMAIL_TEXT.reminderOutro)),
    paragraph(EMAIL_TEXT.signature.map(escapeHtml).join('<br>')),
  ].join('')

  const text = [
    EMAIL_TEXT.greeting,
    '',
    `${EMAIL_TEXT.reminderIntro(checked.domain)} ${input.links.audit}`,
    '',
    EMAIL_TEXT.reminderOutro,
    '',
    ...EMAIL_TEXT.signature,
    '',
    ...foot.text,
  ].join('\n')

  return {
    to: input.to,
    subject: checked.subject ?? EMAIL_TEXT.reminderSubject(checked.domain),
    html: emailFrame({ eyebrow: 'CNX Solutions', title: `Votre site ${checked.domain}`, body, action: null, footer: foot.html }),
    text,
    headers: oneClickHeaders(input.links),
  }
}
