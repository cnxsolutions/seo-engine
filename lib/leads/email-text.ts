// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the words of the two e-mails (P9c)
// docs/cadrage-leads.md MAIL-1, MAIL-7, R8, § P9, rules A5, A8; docs/design.md § 9.7
// ─────────────────────────────────────────────────────────────────────────────
//
// Short, one figure per line, and nothing the audit does not show. Nothing says
// how CNX finds its prospects (owner's decision, 23/12/2026): the source of the
// data is on /confidentialite, linked from each e-mail.

import type { AuditPlace, Leader } from '@/src/core/domain/leads/audit'
import type { ComparedRow } from '@/src/core/domain/leads/comparison'
import { count, decimal, ordinal, RIVAL_TEXT, seconds, signOf } from './audit-rival-text'

/** The first gap in a few words: the subject and the title of the e-mail. */
export function gapPhrase({ id, own, rival }: ComparedRow, place: AuditPlace): string {
  switch (id) {
    case 'place':
      if (place.outcome === 'absent') return 'on ne vous trouve pas'
      return own === null ? `vous n’êtes pas dans les ${place.resultsRead} premiers` : `vous arrivez ${ordinal(own)}`
    case 'reviews':
      return `${count(rival)} avis pour un concurrent, ${own ? count(own) : 'aucun'} pour vous`
    case 'rating':
      return `un concurrent est noté ${decimal(rival)}, vous ${decimal(own ?? 0)}`
    case 'pages':
      return `${count(rival)} pages sur le site d’un concurrent, ${count(own ?? 1)} sur le vôtre`
    case 'display':
      return `le site d’un concurrent s’affiche en ${seconds(rival)}, le vôtre en ${seconds(own ?? 0)}`
  }
}

/** What a mail client turns into a link by itself: a web address, a phone number. */
const LINKED_ALONE = /[\w-]\.[a-z]{2,}(?![a-z])|(?:\d[\s.-]?){8}/i

/** The first one's sign. One that reads as an address or a number would put its link in our e-mail: not shown. */
export function emailSign(rival: Pick<Leader, 'name'>, unnamed: string = RIVAL_TEXT.unnamed): string {
  const sign = rival.name === null ? unnamed : signOf(rival).replace(/\s+/g, ' ')
  return LINKED_ALONE.test(sign) ? unnamed : sign
}

export const EMAIL_TEXT = {
  // No-break spaces: a lone « » » on its own line reads as a mistake.
  search: (query: string) => `«\u00a0${query}\u00a0»`,
  onMaps: (query: string) => `«\u00a0${query}\u00a0» sur Google Maps`,
  greeting: 'Bonjour,',
  sideBySide: (own: string, rival: string) => `${own} pour vous, ${rival} pour lui`,
  rivalPlace: (sign: string, rank: number) => `${sign} arrive ${ordinal(rank)}.`,
  auditIntro: (domain: string) => `Le détail est dans l’audit de ${domain}.`,
  auditAction: 'Voir mon audit',
  firstStep: (title: string) => `Par quoi commencer : ${title.charAt(0).toLowerCase()}${title.slice(1)}`,
  replyStep: 'Répondez à ce message, je vous montre comment faire.',
  reply: 'Répondez à ce message pour en parler.',
  company: 'CNX Solutions',
  // R8: who writes, to whom and why; the source of the data and the rights, one click away; the way out.
  purpose: (company: string) => `CNX Solutions écrit à ${company} pour lui proposer ses services de création de site, de référencement et de logiciels sur mesure.`,
  dataLink: 'Vos données et vos droits',
  optOutLink: 'Ne plus recevoir nos messages',
  // The reminder (MAIL-7, decision 9): once, at J+6, shorter than the first e-mail.
  reminderTitle: 'votre audit est toujours en ligne',
  reminderIntro: (query: string) => `Nous vous avons écrit la semaine dernière. Voici l’essentiel, pour «\u00a0${query}\u00a0» sur Google Maps.`,
  reminderOutro: 'Si le sujet vous intéresse, répondez simplement à ce message. Sinon, nous ne vous écrirons plus.',
} as const
