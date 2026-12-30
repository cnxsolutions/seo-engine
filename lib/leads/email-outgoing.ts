// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what every e-mail to a prospect carries
// docs/cadrage-leads.md MAIL-2, MAIL-3, R8, R9, R13; docs/leads-rgpd.md § 3
// ─────────────────────────────────────────────────────────────────────────────
//
// Who writes to whom and why, the link to the prospect's data and rights (where
// the sources are told), the way to never receive another, a signature. An
// e-mail without them, or with a link that is not one, must not exist, even as a
// draft: `identified` refuses it before a line is written, whatever the e-mail.
//
// No image at all (R9: no pixel, no remote picture a client could load), the CNX
// frame of every e-mail of the engine (lib/email/layout.ts), every value escaped
// (R13). The one-click unsubscribe headers of RFC 8058 go with all of them.

import { emailFrame, escapeHtml, INK, MUTED, paragraph, safeHref } from '@/lib/email/layout'
import type { OutgoingEmail } from '@/lib/email/templates'
import type { AuditReport } from '@/src/core/domain/leads/audit'
import type { Signature } from '@/src/core/domain/leads/signature'
import { customersAtStake } from '@/src/core/domain/leads/comparison'
import { CUSTOMERS_TEXT, customersCount, customersPeriod, customersSum } from './audit-rival-text'
import { figureCard, smallPrint } from './email-blocks'
import { EMAIL_TEXT } from './email-text'
import type { ProspectLinks } from './links'

export interface ProspectEmailInput {
  to: string
  companyName: string
  domain: string
  report: AuditReport
  links: ProspectLinks
  /** Null: not typed yet in Paramètres. */
  signature: Signature | null
  /** The operator's subject (MAIL-4); the template's when null or absent. */
  subject?: string | null
}

/** A link of the e-mail, escaped — or the refusal to render without it. */
export function requiredLink(url: string, what: string): string {
  const href = safeHref(url)
  if (!href) throw new Error(`e-mail de prospection incomplet : ${what}`)
  return href
}

export interface Identified {
  name: string
  domain: string
  subject: string | null
  audit: string
  privacy: string
  unsubscribe: string
  signature: Signature
  report: AuditReport
}

/** What no e-mail goes without, checked before a line is written. */
export function identified(input: ProspectEmailInput): Identified {
  const name = input.companyName.trim()
  const domain = input.domain.trim()
  if (!name) throw new Error('e-mail de prospection incomplet : nom de l’entreprise')
  if (!domain) throw new Error('e-mail de prospection incomplet : site')
  const audit = requiredLink(input.links.audit, 'lien de l’audit')
  const privacy = requiredLink(input.links.privacy, 'lien de la politique de confidentialité')
  const unsubscribe = requiredLink(input.links.unsubscribePage, 'lien de désinscription')
  // The header of RFC 8058 points there: an e-mail whose one click leads nowhere is not rendered either.
  requiredLink(input.links.unsubscribeOneClick, 'désinscription en un clic')
  const { report, signature } = input
  // A subject is one line: a line break would let it write headers of its own.
  const subject = input.subject?.replace(/\s+/g, ' ').trim() || null
  if (!signature) throw new Error('la signature manque, à saisir dans Paramètres, « Envoi de la prospection »')
  return { name, domain, subject, audit, privacy, unsubscribe, signature, report }
}

export interface Content {
  /** The template's; the operator's own replaces it. */
  subject: string
  eyebrow: string
  title: string
  /** The card, already escaped. */
  body: string
  /** The same, as plain text. */
  lines: string[]
}

/** A part of an e-mail, in both forms. */
export interface Block {
  html: string
  lines: string[]
}

export const capitalized = (phrase: string): string => phrase.charAt(0).toUpperCase() + phrase.slice(1)

/** The frame, the signature and the mentions of R8 around an e-mail. */
export function outgoing(input: ProspectEmailInput, checked: Identified, { subject, eyebrow, title, body, lines }: Content): OutgoingEmail {
  const { signature } = checked
  const purpose = EMAIL_TEXT.purpose(checked.name)
  const link = (href: string, label: string) => `<a href="${href}" style="color:${MUTED};">${escapeHtml(label)}</a>`
  const footer = `${escapeHtml(purpose)}<br>${link(checked.privacy, EMAIL_TEXT.dataLink)} · ${link(checked.unsubscribe, EMAIL_TEXT.optOutLink)}`
  const signed = `${escapeHtml(signature.name)}<br>${EMAIL_TEXT.company}, <a href="tel:${escapeHtml(signature.dial)}" style="color:${INK};white-space:nowrap;">${escapeHtml(signature.phone)}</a>`
  return {
    to: input.to,
    subject: checked.subject ?? subject,
    html: emailFrame({ eyebrow, title, body: body + paragraph(signed), action: null, footer }),
    text: [
      ...lines,
      '',
      signature.name,
      `${EMAIL_TEXT.company}, ${signature.phone}`,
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

/** How many customers a first place can bring, and the sum behind it (A7); empty without a figure from Google. */
export function gain(report: AuditReport): Block {
  const customers = customersAtStake(report)
  if (!customers || !report.demand) return { html: '', lines: [] }
  const figure = `${customersCount(customers)} ${customersPeriod(customers)}`
  const sum = customersSum(report.demand, customers)
  return { html: figureCard(figure, CUSTOMERS_TEXT.gain) + smallPrint(sum), lines: ['', `${figure}. ${CUSTOMERS_TEXT.gain}`, sum] }
}
