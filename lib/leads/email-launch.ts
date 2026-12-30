// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the two e-mails to whoever is about to open a site
// docs/cadrage-leads.md § P10, MAIL-7, rules A5, A6, A8
// ─────────────────────────────────────────────────────────────────────────────
//
// Nothing is wrong with a page that waits, so no gap is held against it: the
// e-mail quotes what the site says, shows who customers find meanwhile — or, for
// whoever nobody looks for in a town, one figure of a published study — and
// offers what to have ready on the day.
//
// What every e-mail to a prospect carries is in email-outgoing.ts.

import { ACCENT, actionButton, escapeHtml, paragraph } from '@/lib/email/layout'
import type { OutgoingEmail } from '@/lib/email/templates'
import type { AuditReport } from '@/src/core/domain/leads/audit'
import type { AuditLaunch } from '@/src/core/domain/leads/launch'
import { mapsSearchUrl, RIVAL_TEXT } from './audit-rival-text'
import { figureCard, offerCards, smallPrint } from './email-blocks'
import { capitalized, gain, identified, outgoing, requiredLink, type Block, type ProspectEmailInput } from './email-outgoing'
import { EMAIL_TEXT, emailSign } from './email-text'
import { LAUNCH_EMAIL_TEXT as TEXT, launchOffers, launchSentence, rivalFigure, rivalSentence, STUDY } from './launch-text'

/** Who customers find meanwhile, and how many they are; without a competitor to show, the study. */
function figures({ place, rival, ...report }: AuditReport): Block {
  if (!place || !rival) {
    return {
      html: figureCard(STUDY.figure, STUDY.sentence) + smallPrint(STUDY.source) + paragraph(escapeHtml(STUDY.advice)),
      lines: [`${STUDY.figure} ${STUDY.sentence}`, STUDY.source, STUDY.advice],
    }
  }
  const figure = rivalFigure(rival)
  const sentence = rivalSentence(emailSign(rival), rival)
  const search = `${EMAIL_TEXT.search(place.query)}. ${RIVAL_TEXT.readOn(place.readOn)}`
  const customers = gain({ place, rival, ...report })
  return {
    html: paragraph(escapeHtml(TEXT.rivalIntro)) + figureCard(figure, sentence) + smallPrint(search) + customers.html,
    lines: [TEXT.rivalIntro, `${figure}. ${sentence}`, search, ...customers.lines],
  }
}

/** The subject, the line above the title and the title, from one phrase. */
function headed({ place, rival }: AuditReport, domain: string, phrase: string) {
  return place && rival
    ? { subject: `${EMAIL_TEXT.search(place.query)} : ${phrase}`, eyebrow: EMAIL_TEXT.onMaps(place.query), title: capitalized(phrase) }
    : { subject: `${domain} : ${phrase}`, eyebrow: TEXT.eyebrow, title: capitalized(phrase) }
}

export function renderLaunchEmail(input: ProspectEmailInput, launch: AuditLaunch): OutgoingEmail {
  const checked = identified(input)
  const { report, domain } = checked
  const { place, rival } = report
  const phrase = place && rival ? TEXT.rivalPhrase(rival) : launch.announced ? TEXT.announcedPhrase : TEXT.hiddenPhrase
  const intro = `${launchSentence(launch, domain, report.readOn)} ${launch.announced ? TEXT.announcedMoment : TEXT.hiddenMoment}`
  const shown = figures(report)
  const offers = launchOffers(launch)
  const maps = place && rival ? mapsSearchUrl(place.query) : null

  return outgoing(input, checked, {
    ...headed(report, domain, phrase),
    body: [
      paragraph(escapeHtml(EMAIL_TEXT.greeting)),
      paragraph(escapeHtml(intro)),
      shown.html,
      paragraph(`<strong>${escapeHtml(TEXT.offer)}</strong>`),
      offerCards(offers),
      actionButton(TEXT.action, checked.audit, maps ? '16px 0 12px' : '16px 0 24px'),
      maps ? `<p style="margin:0 0 24px;font-size:15px;"><a href="${requiredLink(maps, 'lien de la recherche')}" style="color:${ACCENT};">${escapeHtml(RIVAL_TEXT.redoSearch)}</a></p>` : '',
      paragraph(escapeHtml(TEXT.reply)),
    ].join(''),
    lines: [
      EMAIL_TEXT.greeting,
      '',
      intro,
      '',
      ...shown.lines,
      '',
      TEXT.offer,
      ...offers.map(({ title, detail }) => `- ${title} : ${detail}`),
      '',
      `${TEXT.action} : ${input.links.audit}`,
      ...(maps ? [`${RIVAL_TEXT.redoSearch} : ${maps}`] : []),
      '',
      TEXT.reply,
    ],
  })
}

/** Once, at J+6 (MAIL-7): the figures and the page again, and the promise that it is the last message. */
export function renderLaunchReminder(input: ProspectEmailInput): OutgoingEmail {
  const checked = identified(input)
  const shown = figures(checked.report)
  return outgoing(input, checked, {
    ...headed(checked.report, checked.domain, TEXT.reminderPhrase),
    body: [
      paragraph(escapeHtml(EMAIL_TEXT.greeting)),
      paragraph(escapeHtml(TEXT.reminderIntro)),
      shown.html,
      actionButton(TEXT.action, checked.audit, '0 0 24px'),
      paragraph(escapeHtml(EMAIL_TEXT.reminderOutro)),
    ].join(''),
    lines: [EMAIL_TEXT.greeting, '', TEXT.reminderIntro, '', ...shown.lines, '', `${TEXT.action} : ${input.links.audit}`, '', EMAIL_TEXT.reminderOutro],
  })
}
