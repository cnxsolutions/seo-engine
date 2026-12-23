// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the two e-mails to a prospect: the first one, and the reminder
// docs/cadrage-leads.md MAIL-1 to MAIL-4, MAIL-7, R8, R9, R13; docs/leads-rgpd.md § 3
// ─────────────────────────────────────────────────────────────────────────────
//
// A fixed template filled with the audit's findings (decision 11: no AI, so
// nothing invented). Short on purpose: what we saw on the site, a link, a
// sentence on CNX — the explanations are on the audit page.
//
// It REFUSES to render without what R8 asks — who writes to whom and why, the
// link to the prospect's data and rights (where the sources are told), the way
// to never receive another — or with a link that is not one: an e-mail without
// them must not exist, even as a draft. The reminder (decision 9: once, at
// J+6, shorter) carries the same.
//
// No image at all (R9: no pixel, no remote picture a client could load), the
// CNX frame of every e-mail of the engine (lib/email/layout.ts), every value
// escaped (R13): the company's name comes from Sirene, the domain from the
// Internet, the corrections from the operator. The one-click unsubscribe
// headers of RFC 8058 go with both.

import { actionButton, bulletList, emailFrame, escapeHtml, paragraph, safeHref } from '@/lib/email/layout'
import type { OutgoingEmail } from '@/lib/email/templates'
import { headlineChecks, type AuditReport } from '@/src/core/domain/leads/audit'
import { checkText, EMAIL_TEXT } from './audit-text'
import type { ProspectLinks } from './links'

export interface ProspectEmailInput {
  to: string
  companyName: string
  domain: string
  report: AuditReport
  links: ProspectLinks
  /** The operator's subject (MAIL-4); the template's when null or absent. */
  subject?: string | null
}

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
  const name = input.companyName.trim()
  const domain = input.domain.trim()
  if (!name) throw new Error('e-mail de prospection incomplet : nom de l’entreprise')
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

interface Content {
  subject: string
  /** The card, already escaped. */
  body: string
  /** The same, as plain text. */
  lines: string[]
}

/** The frame, the signature and the mentions of R8 around either e-mail. */
function outgoing(input: ProspectEmailInput, checked: Checked, content: Content): OutgoingEmail {
  const purpose = EMAIL_TEXT.purpose(checked.name)
  const link = (href: string, label: string) => `<a href="${href}" style="color:#687080;">${escapeHtml(label)}</a>`
  const footer = `${escapeHtml(purpose)}<br>${link(checked.privacy, EMAIL_TEXT.dataLink)} · ${link(checked.unsubscribe, EMAIL_TEXT.optOutLink)}`
  return {
    to: input.to,
    subject: checked.subject ?? content.subject,
    html: emailFrame({
      eyebrow: 'CNX Solutions',
      title: EMAIL_TEXT.subject(checked.domain),
      body: content.body + paragraph(EMAIL_TEXT.signature.map(escapeHtml).join('<br>')),
      action: null,
      footer,
    }),
    text: [
      ...content.lines,
      '',
      ...EMAIL_TEXT.signature,
      '',
      '—',
      purpose,
      `${EMAIL_TEXT.dataLink} : ${input.links.privacy}`,
      `${EMAIL_TEXT.optOutLink} : ${input.links.unsubscribePage}`,
    ].join('\n'),
    headers: {
      'List-Unsubscribe': `<${input.links.unsubscribeOneClick}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  }
}

export function renderProspectEmail(input: ProspectEmailInput): OutgoingEmail {
  const checked = checkedInput(input)
  const findings = headlineChecks(input.report).map((check) => checkText(check).title)
  const intro = findings.length > 0 ? EMAIL_TEXT.findingsIntro(checked.domain) : EMAIL_TEXT.noFindings(checked.domain)

  return outgoing(input, checked, {
    subject: EMAIL_TEXT.subject(checked.domain),
    body: [
      paragraph(escapeHtml(EMAIL_TEXT.greeting)),
      paragraph(escapeHtml(intro)),
      findings.length > 0 ? bulletList(findings.map(escapeHtml)) : '',
      actionButton(EMAIL_TEXT.auditAction, checked.audit),
      paragraph(escapeHtml(EMAIL_TEXT.pitch)),
    ].join(''),
    lines: [
      EMAIL_TEXT.greeting,
      '',
      intro,
      ...findings.map((finding) => `- ${finding}`),
      '',
      `${EMAIL_TEXT.auditAction} : ${input.links.audit}`,
      '',
      EMAIL_TEXT.pitch,
    ],
  })
}

/** The reminder (MAIL-7): the audit's link again, and the promise that it is the last message. */
export function renderReminderEmail(input: ProspectEmailInput): OutgoingEmail {
  const checked = checkedInput(input)
  const intro = EMAIL_TEXT.reminderIntro(checked.domain)

  return outgoing(input, checked, {
    subject: EMAIL_TEXT.reminderSubject(checked.domain),
    body: [
      paragraph(escapeHtml(EMAIL_TEXT.greeting)),
      paragraph(escapeHtml(intro)),
      actionButton(EMAIL_TEXT.auditAction, checked.audit),
      paragraph(escapeHtml(EMAIL_TEXT.reminderOutro)),
    ].join(''),
    lines: [EMAIL_TEXT.greeting, '', intro, input.links.audit, '', EMAIL_TEXT.reminderOutro],
  })
}
