// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the two e-mails to an online shop
// docs/cadrage-leads.md § P9f, MAIL-7, rules A5 to A8, B10, B11 (F2)
// ─────────────────────────────────────────────────────────────────────────────
//
// The same e-mail as for a business of a town (email.ts), on Google instead of
// Google Maps: where the shop stands for what it sells, beside the first
// specialised shop, how many visits that is worth, one thing to do. A shop Google
// does not show at all has an e-mail even without anyone to compare it with.
//
// It REFUSES to render without a reason (A5). What every e-mail carries is in
// email-outgoing.ts.

import { ACCENT, actionButton, escapeHtml, paragraph } from '@/lib/email/layout'
import type { OutgoingEmail } from '@/lib/email/templates'
import type { AuditReport, AuditShop } from '@/src/core/domain/leads/audit'
import { shopReasons, shopRows, shopSteps, visitsAtStake, type ShopRow } from '@/src/core/domain/leads/shop-comparison'
import { customersPeriod, RIVAL_TEXT } from './audit-rival-text'
import { figureCard, figureTable, smallPrint, versusCards, type FigureRow, type VersusCard } from './email-blocks'
import { capitalized, identified, outgoing, requiredLink, type Block, type Identified, type ProspectEmailInput } from './email-outgoing'
import { EMAIL_TEXT, emailSign } from './email-text'
import { googleSearchUrl, SHOP_EMAIL_TEXT as TEXT, SHOP_PAGE_TEXT, shelfText, shopPhrase, shopRowText, shopSentence, shopStepText, visitsCount, visitsSum } from './shop-text'

interface Checked extends Identified {
  shop: AuditShop
  phrase: string
}

function checkedInput(input: ProspectEmailInput, shop: AuditShop): Checked {
  const phrase = shopReasons(input.report) > 0 ? shopPhrase(input.report) : null
  if (!phrase) throw new Error('aucun écart prouvé avec une autre boutique')
  return { ...identified(input), shop, phrase }
}

const headed = ({ shop: { query }, phrase }: Checked, title = phrase) => ({
  subject: `${EMAIL_TEXT.search(query)} : ${title}`,
  eyebrow: TEXT.onGoogle(query),
  title: capitalized(title),
})

const NOTHING: Block = { html: '', lines: [] }

/** You and the other shop: the place, then what each has online. */
function versus({ shop: { rival }, report }: Checked): Block {
  if (!rival) return NOTHING
  const rows = shopRows(report)
  const place = rows.find(({ id }) => id === 'place')
  if (!place) return NOTHING
  const shelf = rows.find(({ id }) => id === 'products' || id === 'pages')
  const text = shopRowText(place)
  const own: VersusCard = { title: RIVAL_TEXT.you, figure: text.own, detail: shelfText(shelf, 'own') }
  const theirs: VersusCard = { title: emailSign({ name: rival.name }, SHOP_PAGE_TEXT.unnamed), figure: text.rival, detail: shelfText(shelf, 'rival') }
  return {
    html: versusCards(own, theirs),
    lines: [own, theirs].map(({ title, figure, detail }) => `${title} : ${[figure, detail].filter(Boolean).join(', ')}`),
  }
}

/** What the cards do not show. */
const TABLE_ROWS: ReadonlyArray<ShopRow['id']> = ['page', 'display']

function figures({ report }: Checked): Block {
  const rows = shopRows(report).filter(({ id }) => TABLE_ROWS.includes(id))
  if (rows.length === 0) return NOTHING
  const lines = rows.map((row): FigureRow => {
    const { label, own, rival } = shopRowText(row)
    const behind = row.side === 'behind'
    return { label, own: { text: own, tone: behind ? 'bad' : row.side === 'ahead' ? 'good' : 'neutral' }, rival: { text: rival, tone: behind ? 'good' : 'neutral' } }
  })
  return {
    html: figureTable([RIVAL_TEXT.you, RIVAL_TEXT.rival], lines),
    lines: lines.map(({ label, own, rival }) => `${label} : ${EMAIL_TEXT.sideBySide(own.text.toLowerCase(), rival.text.toLowerCase())}`),
  }
}

/** How many visits a first place can bring, and the sum behind it (A7); empty without a figure from Google. */
function visits(report: AuditReport, shop: AuditShop): Block {
  const gained = visitsAtStake(report)
  if (!gained || !report.demand) return NOTHING
  const figure = `${visitsCount(gained)} ${customersPeriod(gained)}`
  const sum = visitsSum(report.demand, shop, gained)
  return { html: figureCard(figure, TEXT.gain) + smallPrint(sum), lines: ['', `${figure}. ${TEXT.gain}`, sum] }
}

export function renderShopEmail(input: ProspectEmailInput, shop: AuditShop): OutgoingEmail {
  const checked = checkedInput(input, shop)
  const { report, domain } = checked
  const intro = shopSentence(report, shop)
  const compared = versus(checked)
  const table = figures(checked)
  const readOn = RIVAL_TEXT.readOn(shop.readOn)
  const cited = shop.rival && shop.ai === 'cites' ? TEXT.cited : null
  const gained = visits(report, shop)
  const auditIntro = EMAIL_TEXT.auditIntro(domain)
  const search = requiredLink(googleSearchUrl(shop.query), 'lien de la recherche')
  const [first] = shopSteps(report, shop)
  const step = first ? shopStepText(first, shop.query) : null
  const todo = step && { title: EMAIL_TEXT.firstStep(step.title), detail: step.detail }
  const reply = todo ? EMAIL_TEXT.replyStep : EMAIL_TEXT.reply

  return outgoing(input, checked, {
    ...headed(checked),
    body: [
      paragraph(escapeHtml(EMAIL_TEXT.greeting)),
      paragraph(escapeHtml(intro)),
      compared.html,
      table.html,
      smallPrint(readOn),
      cited ? paragraph(escapeHtml(cited)) : '',
      gained.html,
      paragraph(escapeHtml(auditIntro)),
      actionButton(EMAIL_TEXT.auditAction, checked.audit, '0 0 12px'),
      `<p style="margin:0 0 24px;font-size:15px;"><a href="${search}" style="color:${ACCENT};">${escapeHtml(SHOP_PAGE_TEXT.redoSearch)}</a></p>`,
      todo ? paragraph(`<strong>${escapeHtml(todo.title)}</strong> ${escapeHtml(todo.detail)}`) : '',
      paragraph(escapeHtml(reply)),
    ].join(''),
    lines: [
      EMAIL_TEXT.greeting,
      '',
      intro,
      '',
      ...compared.lines,
      ...table.lines,
      readOn,
      ...(cited ? [cited] : []),
      ...gained.lines,
      '',
      `${auditIntro} ${EMAIL_TEXT.auditAction} : ${input.links.audit}`,
      `${SHOP_PAGE_TEXT.redoSearch} : ${googleSearchUrl(shop.query)}`,
      '',
      ...(todo ? [`${todo.title} ${todo.detail}`] : []),
      reply,
    ],
  })
}

/** Once, at J+6 (MAIL-7): the essential and the audit again, and the promise that it is the last message. */
export function renderShopReminder(input: ProspectEmailInput, shop: AuditShop): OutgoingEmail {
  const checked = checkedInput(input, shop)
  const intro = TEXT.reminderIntro(shop.query)
  // Without anyone to compare it with, the essential is what stops it.
  const compared = shop.rival ? versus(checked) : { html: paragraph(escapeHtml(shopSentence(checked.report, shop))), lines: [shopSentence(checked.report, shop)] }
  const gained = visits(checked.report, shop)
  return outgoing(input, checked, {
    ...headed(checked, EMAIL_TEXT.reminderTitle),
    body: [
      paragraph(escapeHtml(EMAIL_TEXT.greeting)),
      paragraph(escapeHtml(intro)),
      compared.html,
      gained.html,
      actionButton(EMAIL_TEXT.auditAction, checked.audit, '0 0 24px'),
      paragraph(escapeHtml(EMAIL_TEXT.reminderOutro)),
    ].join(''),
    lines: [EMAIL_TEXT.greeting, '', intro, '', ...compared.lines, ...gained.lines, '', `${EMAIL_TEXT.auditAction} : ${input.links.audit}`, '', EMAIL_TEXT.reminderOutro],
  })
}
