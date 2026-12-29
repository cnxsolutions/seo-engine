// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the two e-mails to a prospect: the first one, and the reminder
// docs/cadrage-leads.md MAIL-1 to MAIL-4, MAIL-7, R8, R9, R13, § P9 (P9c); docs/leads-rgpd.md § 3
// ─────────────────────────────────────────────────────────────────────────────
//
// A fixed template filled with the audit's figures (decision 11: no AI, so
// nothing invented): where the prospect stands on Google Maps, beside the first
// one, how many customers that is worth, then the audit, then one thing to do. Short on purpose: the reasons are
// on the audit page.
//
// It REFUSES to render without a proven gap (A5), without someone who signs it,
// and without what R8 asks — who writes to whom and why, the link to the
// prospect's data and rights (where the sources are told), the way to never
// receive another — or with a link that is not one: an e-mail without them must
// not exist, even as a draft. The reminder (decision 9: once, at J+6, shorter)
// carries the same.
//
// No image at all (R9: no pixel, no remote picture a client could load), the
// CNX frame of every e-mail of the engine (lib/email/layout.ts), every value
// escaped (R13): the company's name comes from Sirene, the domain from the
// Internet, the first one's sign from Google Maps, the corrections from the
// operator. The one-click unsubscribe headers of RFC 8058 go with both.

import { ACCENT, actionButton, emailFrame, escapeHtml, INK, MUTED, paragraph, safeHref } from '@/lib/email/layout'
import type { OutgoingEmail } from '@/lib/email/templates'
import type { AuditPlace, AuditReport, AuditRival } from '@/src/core/domain/leads/audit'
import { comparedRows, customersAtStake, emailGaps, firstSteps, headlineOf, type ComparedRow, type Side } from '@/src/core/domain/leads/comparison'
import type { Signature } from '@/src/core/domain/leads/signature'
import { CUSTOMERS_TEXT, customersCount, customersPeriod, customersSum, headlineText, mapsSearchUrl, ordinal, placeSentence, placeVerdict, reviewsText, RIVAL_TEXT, rowText, STEP_TEXT } from './audit-rival-text'
import { figureTable, gainCard, smallPrint, versusCards, type CellTone, type FigureRow, type VersusCard } from './email-blocks'
import { EMAIL_TEXT, emailSign, gapPhrase } from './email-text'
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
  signature: Signature
  report: AuditReport
  /** The gap the e-mail opens on. */
  gap: ComparedRow
  place: AuditPlace
  rival: AuditRival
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
  const { report, signature } = input
  const { place, rival } = report
  const [gap] = emailGaps(report)
  if (!gap || !place || !rival) throw new Error('aucun écart prouvé avec un concurrent')
  if (!signature) throw new Error('la signature manque, à saisir dans Paramètres, « Envoi de la prospection »')
  // A subject is one line: a line break would let it write headers of its own.
  const subject = input.subject?.replace(/\s+/g, ' ').trim() || null
  return { name, domain, subject, audit, privacy, unsubscribe, signature, report, gap, place, rival }
}

interface Content {
  /** After the search, in the subject; alone, the title. */
  phrase: string
  /** The card, already escaped. */
  body: string
  /** The same, as plain text. */
  lines: string[]
}

/** The frame, the signature and the mentions of R8 around either e-mail. */
function outgoing(input: ProspectEmailInput, checked: Checked, { phrase, body, lines }: Content): OutgoingEmail {
  const { signature, place } = checked
  const purpose = EMAIL_TEXT.purpose(checked.name)
  const link = (href: string, label: string) => `<a href="${href}" style="color:${MUTED};">${escapeHtml(label)}</a>`
  const footer = `${escapeHtml(purpose)}<br>${link(checked.privacy, EMAIL_TEXT.dataLink)} · ${link(checked.unsubscribe, EMAIL_TEXT.optOutLink)}`
  const signed = `${escapeHtml(signature.name)}<br>${EMAIL_TEXT.company}, <a href="tel:${escapeHtml(signature.dial)}" style="color:${INK};white-space:nowrap;">${escapeHtml(signature.phone)}</a>`
  return {
    to: input.to,
    subject: checked.subject ?? `${EMAIL_TEXT.search(place.query)} : ${phrase}`,
    html: emailFrame({
      eyebrow: EMAIL_TEXT.onMaps(place.query),
      title: phrase.charAt(0).toUpperCase() + phrase.slice(1),
      body: body + paragraph(signed),
      action: null,
      footer,
    }),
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

interface Block {
  html: string
  lines: string[]
}

/** You and the first one, place and reviews; one sentence when the prospect's own place is not known. */
function versus({ place, rival }: Checked): Block {
  const sign = emailSign(rival)
  const verdict = placeVerdict(place)
  if (!verdict) {
    const sentence = EMAIL_TEXT.rivalPlace(sign, rival.rank)
    return { html: paragraph(escapeHtml(sentence)), lines: [sentence] }
  }
  const own: VersusCard = { title: RIVAL_TEXT.you, place: verdict.text, reviews: RIVAL_TEXT.ownReviews(place) }
  const theirs: VersusCard = { title: sign, place: ordinal(rival.rank), reviews: reviewsText(rival.reviews, rival.rating) }
  return {
    html: versusCards(own, theirs),
    lines: [own, theirs].map(({ title, place: rank, reviews }) => `${title} : ${rank}, ${reviews}`),
  }
}

/** What the cards do not show. */
const SITE_ROWS: ReadonlyArray<ComparedRow['id']> = ['pages', 'display']
const OWN_TONES: Readonly<Record<Side, CellTone>> = { behind: 'bad', ahead: 'good', even: 'neutral', unknown: 'neutral' }

/** The two sites, figure against figure; empty when neither was read. */
function sites(report: AuditReport): Block {
  const rows = comparedRows(report).filter((row) => SITE_ROWS.includes(row.id))
  if (rows.length === 0) return { html: '', lines: [] }
  const figures = rows.map((row): FigureRow => {
    const { label, own, rival } = rowText(row, report)
    return { label, own: { text: own, tone: OWN_TONES[row.side] }, rival: { text: rival, tone: row.side === 'behind' ? 'good' : 'neutral' } }
  })
  return {
    html: figureTable([RIVAL_TEXT.you, RIVAL_TEXT.rival], figures),
    lines: figures.map(({ label, own, rival }) => `${label} : ${EMAIL_TEXT.sideBySide(own.text, rival.text)}`),
  }
}

/** How many customers a first place can bring, and the sum behind it (A7); empty without a figure from Google. */
function gain({ report }: Checked): Block {
  const customers = customersAtStake(report)
  if (!customers || !report.demand) return { html: '', lines: [] }
  const figure = `${customersCount(customers)} ${customersPeriod(customers)}`
  const sum = customersSum(report.demand, customers)
  return { html: gainCard(figure, CUSTOMERS_TEXT.gain) + smallPrint(sum), lines: ['', `${figure}. ${CUSTOMERS_TEXT.gain}`, sum] }
}

/** « Votre site est bon » — unless a figure just above says otherwise. */
function soundSite({ report, place }: Checked): string | null {
  const headline = headlineOf(report)
  return headline === 'hidden' && emailGaps(report).every((row) => !SITE_ROWS.includes(row.id)) ? headlineText(headline, place) : null
}

export function renderProspectEmail(input: ProspectEmailInput): OutgoingEmail {
  const checked = checkedInput(input)
  const { report, place, domain, gap } = checked
  const intro = placeSentence(place)
  const compared = versus(checked)
  const figures = sites(report)
  const customers = gain(checked)
  const readOn = RIVAL_TEXT.readOn(place.readOn)
  const sound = soundSite(checked)
  const auditIntro = EMAIL_TEXT.auditIntro(domain)
  const maps = requiredLink(mapsSearchUrl(place.query), 'lien de la recherche')
  const [stepId] = firstSteps(report)
  const step = stepId ? { title: EMAIL_TEXT.firstStep(STEP_TEXT[stepId].title), detail: STEP_TEXT[stepId].detail } : null
  const reply = step ? EMAIL_TEXT.replyStep : EMAIL_TEXT.reply

  return outgoing(input, checked, {
    phrase: gapPhrase(gap, place),
    body: [
      paragraph(escapeHtml(EMAIL_TEXT.greeting)),
      paragraph(escapeHtml(intro)),
      compared.html,
      figures.html,
      smallPrint(readOn),
      customers.html,
      sound ? paragraph(`<strong>${escapeHtml(sound)}</strong>`) : '',
      paragraph(escapeHtml(auditIntro)),
      actionButton(EMAIL_TEXT.auditAction, checked.audit, '0 0 12px'),
      `<p style="margin:0 0 24px;font-size:15px;"><a href="${maps}" style="color:${ACCENT};">${escapeHtml(RIVAL_TEXT.redoSearch)}</a></p>`,
      step ? paragraph(`<strong>${escapeHtml(step.title)}</strong> ${escapeHtml(step.detail)}`) : '',
      paragraph(escapeHtml(reply)),
    ].join(''),
    lines: [
      EMAIL_TEXT.greeting,
      '',
      intro,
      '',
      ...compared.lines,
      ...figures.lines,
      readOn,
      ...customers.lines,
      '',
      ...(sound ? [sound] : []),
      `${auditIntro} ${EMAIL_TEXT.auditAction} : ${input.links.audit}`,
      `${RIVAL_TEXT.redoSearch} : ${mapsSearchUrl(place.query)}`,
      '',
      ...(step ? [`${step.title} ${step.detail}`] : []),
      reply,
    ],
  })
}

/** The reminder (MAIL-7): the essential and the audit again, and the promise that it is the last message. */
export function renderReminderEmail(input: ProspectEmailInput): OutgoingEmail {
  const checked = checkedInput(input)
  const intro = EMAIL_TEXT.reminderIntro(checked.place.query)
  const compared = versus(checked)
  const customers = gain(checked)

  return outgoing(input, checked, {
    phrase: EMAIL_TEXT.reminderTitle,
    body: [
      paragraph(escapeHtml(EMAIL_TEXT.greeting)),
      paragraph(escapeHtml(intro)),
      compared.html,
      customers.html,
      actionButton(EMAIL_TEXT.auditAction, checked.audit, '0 0 24px'),
      paragraph(escapeHtml(EMAIL_TEXT.reminderOutro)),
    ].join(''),
    lines: [EMAIL_TEXT.greeting, '', intro, '', ...compared.lines, ...customers.lines, '', `${EMAIL_TEXT.auditAction} : ${input.links.audit}`, '', EMAIL_TEXT.reminderOutro],
  })
}
