// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the blocks of figures of an e-mail: you, the first one, the gain
// docs/cadrage-leads.md § P9 (P9c, P9d); docs/design.md § 9.7
// ─────────────────────────────────────────────────────────────────────────────
//
// Tables and inline styles, the only thing every mail client reads. The colours
// are the status ones of components/tokens.css, flattened on white. Red is for
// the prospect's own gaps, never for the other one (A8), and a figure always
// says the same as its colour.
//
// Every text given here is escaped here.

import { escapeHtml, INK, LINE, MUTED } from '@/lib/email/layout'

export type CellTone = 'good' | 'bad' | 'neutral'

const TONES: Readonly<Record<CellTone, { ink: string; wash: string }>> = {
  good: { ink: '#006b2e', wash: '#e2f4e9' },
  bad: { ink: '#a32222', wash: '#f9e7e7' },
  neutral: { ink: '#4f5665', wash: '#eef0f3' },
}

/** Longer, a place no longer holds on one line in half a phone. 26 px: « Absent » holds down to 320 px wide. */
const BIG_CHARS = 7

export interface VersusCard {
  title: string
  figure: string
  detail: string | null
}

/** « Vous » in red beside the first one in green: the place, then what stands behind it. */
export function versusCards(own: VersusCard, rival: VersusCard): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;table-layout:fixed;"><tr>${card(own, 'bad')}<td width="12" style="width:12px;font-size:0;line-height:0;">&nbsp;</td>${card(rival, 'good')}</tr></table>`
}

function card({ title, figure, detail }: VersusCard, tone: CellTone): string {
  const { ink, wash } = TONES[tone]
  const size = figure.length > BIG_CHARS ? 18 : 26
  return `<td valign="top" style="background:${wash};border-radius:14px;padding:16px 12px;">
<p style="margin:0;font-size:13px;line-height:1.35;font-weight:600;color:${INK};">${escapeHtml(title)}</p>
<p style="margin:6px 0 4px;font-size:${size}px;line-height:1.1;font-weight:800;color:${ink};">${escapeHtml(figure)}</p>${detail === null ? '' : `
<p style="margin:0;font-size:14px;line-height:1.35;font-weight:600;color:${ink};">${escapeHtml(detail)}</p>`}</td>`
}

export interface FigureRow {
  label: string
  own: { text: string; tone: CellTone }
  rival: { text: string; tone: CellTone }
}

/** Figure against figure, one line each. */
export function figureTable(heads: readonly [string, string], rows: readonly FigureRow[]): string {
  const head = (text: string) => `<th scope="col" align="center" width="28%" style="padding:0 3px 6px;font-size:13px;font-weight:600;color:${MUTED};">${escapeHtml(text)}</th>`
  return `<table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;"><tr><td></td>${head(heads[0])}${head(heads[1])}</tr>${rows.map(figureLine).join('')}</table>`
}

function figureLine({ label, own, rival }: FigureRow): string {
  const cell = ({ text, tone }: FigureRow['own']) =>
    `<td align="center" style="padding:6px 3px;border-top:1px solid ${LINE};"><span style="display:block;padding:8px 4px;border-radius:8px;background:${TONES[tone].wash};color:${TONES[tone].ink};font-size:15px;font-weight:700;">${escapeHtml(text)}</span></td>`
  return `<tr><th scope="row" align="left" style="padding:6px 6px 6px 0;border-top:1px solid ${LINE};font-size:14px;line-height:1.35;font-weight:400;color:${INK};">${escapeHtml(label)}</th>${cell(own)}${cell(rival)}</tr>`
}

/** In green: one figure, and what it stands for. */
export function figureCard(figure: string, sentence: string): string {
  const { ink, wash } = TONES.good
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;"><tr><td style="background:${wash};border-radius:14px;padding:16px;">
<p style="margin:0 0 4px;font-size:21px;line-height:1.2;font-weight:800;color:${ink};">${escapeHtml(figure)}</p>
<p style="margin:0;font-size:14px;line-height:1.45;color:${INK};">${escapeHtml(sentence)}</p></td></tr></table>`
}

/** What CNX can prepare: a title and one line each, without colour — it is an offer, not a figure. */
export function offerCards(offers: ReadonlyArray<{ title: string; detail: string }>): string {
  const { wash } = TONES.neutral
  return offers
    .map(({ title, detail }) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;"><tr><td style="background:${wash};border-radius:14px;padding:14px 16px;">
<p style="margin:0 0 4px;font-size:15px;line-height:1.35;font-weight:700;color:${INK};">${escapeHtml(title)}</p>
<p style="margin:0;font-size:14px;line-height:1.45;color:${INK};">${escapeHtml(detail)}</p></td></tr></table>`)
    .join('')
}

/** A line of small print under the figures. */
export function smallPrint(text: string): string {
  return `<p style="margin:0 0 16px;font-size:13px;line-height:1.45;color:${MUTED};">${escapeHtml(text)}</p>`
}
