// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the two e-mails to a prospect: the first one, and the reminder
// docs/cadrage-leads.md MAIL-1 to MAIL-4, MAIL-7, R8, R9, R13, § P9 (P9c); docs/leads-rgpd.md § 3
// ─────────────────────────────────────────────────────────────────────────────
//
// A fixed template filled with the audit's figures (decision 11: no AI, so
// nothing invented): where the prospect stands on Google Maps, beside the first
// one, how many customers that is worth, then the audit, then one thing to do.
// Short on purpose: the reasons are on the audit page. The reminder (decision 9)
// goes once, at J+6, shorter.
//
// It REFUSES to render without a proven gap (A5). A site about to open has none
// and gets its own e-mail (email-launch.ts, P10); so does an online shop, compared
// on Google (email-shop.ts, P9f). What they all carry, R8 first, is in
// email-outgoing.ts.
//
// Every value is escaped (R13): the company's name comes from Sirene, the domain
// from the Internet, the first one's sign from Google Maps, the corrections from
// the operator.

import { ACCENT, actionButton, escapeHtml, paragraph } from '@/lib/email/layout'
import type { OutgoingEmail } from '@/lib/email/templates'
import type { AuditPlace, AuditReport, AuditRival } from '@/src/core/domain/leads/audit'
import { comparedRows, emailGaps, firstSteps, headlineOf, type ComparedRow, type Side } from '@/src/core/domain/leads/comparison'
import { headlineText, mapsSearchUrl, ordinal, placeSentence, placeVerdict, reviewsText, RIVAL_TEXT, rowText, STEP_TEXT } from './audit-rival-text'
import { figureTable, smallPrint, versusCards, type CellTone, type FigureRow, type VersusCard } from './email-blocks'
import { renderLaunchEmail, renderLaunchReminder } from './email-launch'
import { renderShopEmail, renderShopReminder } from './email-shop'
import { capitalized, gain, identified, outgoing, requiredLink, type Block, type Identified, type ProspectEmailInput } from './email-outgoing'
import { EMAIL_TEXT, emailSign, gapPhrase } from './email-text'

interface Checked extends Identified {
  /** The gap the e-mail opens on. */
  gap: ComparedRow
  place: AuditPlace
  rival: AuditRival
}

/** Beside what no e-mail goes without, the proven gap this one is written on (A5). */
function checkedInput(input: ProspectEmailInput): Checked {
  const { place, rival } = input.report
  const [gap] = emailGaps(input.report)
  if (!gap || !place || !rival) throw new Error('aucun écart prouvé avec un concurrent')
  return { ...identified(input), gap, place, rival }
}

/** The search in the subject and above the title, one phrase in both. */
const headed = ({ query }: AuditPlace, phrase: string) => ({
  subject: `${EMAIL_TEXT.search(query)} : ${phrase}`,
  eyebrow: EMAIL_TEXT.onMaps(query),
  title: capitalized(phrase),
})

/** You and the first one, place and reviews; one sentence when the prospect's own place is not known. */
function versus({ place, rival }: Checked): Block {
  const sign = emailSign(rival)
  const verdict = placeVerdict(place)
  if (!verdict) {
    const sentence = EMAIL_TEXT.rivalPlace(sign, rival.rank)
    return { html: paragraph(escapeHtml(sentence)), lines: [sentence] }
  }
  const own: VersusCard = { title: RIVAL_TEXT.you, figure: verdict.text, detail: RIVAL_TEXT.ownReviews(place) }
  const theirs: VersusCard = { title: sign, figure: ordinal(rival.rank), detail: reviewsText(rival.reviews, rival.rating) }
  return {
    html: versusCards(own, theirs),
    lines: [own, theirs].map(({ title, figure, detail }) => `${title} : ${figure}, ${detail}`),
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

/** « Votre site est bon » — unless a figure just above says otherwise. */
function soundSite({ report, place }: Checked): string | null {
  const headline = headlineOf(report)
  return headline === 'hidden' && emailGaps(report).every((row) => !SITE_ROWS.includes(row.id)) ? headlineText(headline, place) : null
}

export function renderProspectEmail(input: ProspectEmailInput): OutgoingEmail {
  if (input.report.launch) return renderLaunchEmail(input, input.report.launch)
  if (input.report.shop) return renderShopEmail(input, input.report.shop)
  const checked = checkedInput(input)
  const { report, place, domain, gap } = checked
  const intro = placeSentence(place)
  const compared = versus(checked)
  const figures = sites(report)
  const customers = gain(report)
  const readOn = RIVAL_TEXT.readOn(place.readOn)
  const sound = soundSite(checked)
  const auditIntro = EMAIL_TEXT.auditIntro(domain)
  const maps = requiredLink(mapsSearchUrl(place.query), 'lien de la recherche')
  const [stepId] = firstSteps(report)
  const step = stepId ? { title: EMAIL_TEXT.firstStep(STEP_TEXT[stepId].title), detail: STEP_TEXT[stepId].detail } : null
  const reply = step ? EMAIL_TEXT.replyStep : EMAIL_TEXT.reply

  return outgoing(input, checked, {
    ...headed(place, gapPhrase(gap, place)),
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
  if (input.report.launch) return renderLaunchReminder(input)
  if (input.report.shop) return renderShopReminder(input, input.report.shop)
  const checked = checkedInput(input)
  const intro = EMAIL_TEXT.reminderIntro(checked.place.query)
  const compared = versus(checked)
  const customers = gain(checked.report)

  return outgoing(input, checked, {
    ...headed(checked.place, EMAIL_TEXT.reminderTitle),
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
