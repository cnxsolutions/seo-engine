// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what a prospect reads: the audit, the e-mail, the unsubscribe
// docs/cadrage-leads.md AUD-1, AUD-3, MAIL-1 to MAIL-3, R8; docs/design.md § 9.7
// ─────────────────────────────────────────────────────────────────────────────
//
// Plain words for a business owner, never the engine's. No figure we cannot
// prove: each one comes from the read of that day.
//
// Nothing here tells HOW CNX prospects (owner's decision, 23/12/2026): not the
// registers a company was found in, not that it was just created, not the robot
// that read its site. Where the data comes from is owed to the prospect (GDPR
// art. 14) and stays on one page, /confidentialite, linked from every e-mail.

import type { AuditCheck, CheckId } from '@/src/core/domain/leads/audit'

export interface CheckText {
  title: string
  /** Why it matters, for a check to fix or improve; null for one that is fine. */
  detail: string | null
}

const seconds = (ms: number) => (ms / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

type Texts = Record<CheckId, (check: AuditCheck) => CheckText>

const TEXTS: Texts = {
  indexable: (check) =>
    check.verdict === 'ok'
      ? { title: 'Google a le droit d’afficher votre site', detail: null }
      : {
          title: 'Votre site demande à Google de ne pas l’afficher',
          detail: 'Un réglage de votre accueil (« noindex ») le retire des résultats de recherche. Il reste souvent actif après la mise en ligne. Tant qu’il est là, personne ne peut vous trouver sur Google.',
        },
  https: (check) =>
    check.verdict === 'ok'
      ? { title: 'Votre site est sécurisé (https)', detail: null }
      : { title: 'Votre site s’affiche « Non sécurisé »', detail: 'Il s’ouvre en http : le navigateur prévient vos visiteurs avant même qu’ils vous lisent.' },
  mobile: (check) =>
    check.verdict === 'ok'
      ? { title: 'Votre site s’adapte aux téléphones', detail: null }
      : { title: 'Votre site ne s’adapte pas aux téléphones', detail: 'Il s’y affiche en tout petit : il faut zoomer pour lire et pour cliquer.' },
  title: (check) => {
    if (check.verdict === 'ok') return { title: 'Votre titre dans Google ne se limite pas à votre nom', detail: null }
    return check.value === 0
      ? { title: 'Votre site n’a pas de titre pour Google', detail: 'C’est la ligne sur laquelle on clique dans les résultats. Sans elle, Google en compose une à votre place.' }
      : {
          title: 'Votre titre dans Google se limite à votre nom',
          detail: 'C’est la ligne sur laquelle on clique dans les résultats. Y ajouter ce que vous faites, et où, aide ceux qui ne vous connaissent pas encore à vous trouver.',
        }
  },
  content: (check) =>
    check.verdict === 'ok'
      ? { title: `Votre accueil a assez de texte (${check.value ?? 0} mots)`, detail: null }
      : {
          title: `Votre accueil tient en ${check.value ?? 0} mots`,
          detail: 'C’est peu pour dire votre métier, vos services et où vous travaillez, à vos visiteurs comme à Google.',
        },
  pages: (check) =>
    check.verdict === 'ok'
      ? { title: 'Votre site a plusieurs pages', detail: null }
      : {
          title: check.value === 1 ? 'Votre site semble tenir sur une seule page' : 'Votre site semble n’avoir que deux pages',
          detail: 'Google classe des pages, pas des sites. Une page par service vous donne une chance de plus à chaque recherche de vos futurs clients.',
        },
  phone: (check) =>
    check.verdict === 'ok'
      ? { title: 'On peut vous appeler d’un geste depuis un téléphone', detail: null }
      : {
          title: 'Votre numéro de téléphone n’est pas un lien',
          detail: 'Sur beaucoup de téléphones, vos visiteurs doivent le recopier pour vous appeler. Un lien leur suffirait d’un geste.',
        },
  description: (check) => {
    if (check.verdict === 'ok') return { title: 'Votre site se présente dans Google', detail: null }
    const why = 'C’est le texte sous votre titre dans les résultats : deux phrases sur votre activité donnent envie de cliquer.'
    return check.value === 0
      ? { title: 'Votre site n’a pas de texte de présentation pour Google', detail: `${why} Sans elles, Google prend un morceau de votre page.` }
      : { title: 'Votre texte de présentation dans Google est très court', detail: why }
  },
  speed: (check) => {
    const time = seconds(check.value ?? 0)
    return check.verdict === 'ok'
      ? { title: 'Votre site répond vite', detail: null }
      : { title: `Votre site a mis ${time} secondes à répondre`, detail: 'C’est long pour un visiteur sur téléphone. Nous l’avons mesuré une fois, le jour de notre visite.' }
  },
}

export function checkText(check: AuditCheck): CheckText {
  return TEXTS[check.id](check)
}

/** `2026-12-20` → « 20 décembre 2026 ». */
export function frenchDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
}

export const CNX_CONTACT = 'contact@cnx-solutions.fr'

/** What CNX does, in one sentence: the same in the e-mail and on the audit page. */
const CNX_PITCH = 'CNX Solutions crée des sites et les fait remonter dans Google.'

// ─── The audit page (/a/<lien>) ──────────────────────────────────────────────

export const AUDIT_PAGE_TEXT = {
  eyebrow: 'Votre site vu par Google',
  readOn: (day: string) => `Votre page d’accueil, telle qu’elle était le ${frenchDate(day)}.`,
  previewTitle: 'Comment votre site se présente à Google',
  previewNoTitle: 'Aucun titre',
  previewNoDescription: 'Aucun texte de présentation.',
  previewNote: 'C’est ce que votre site lui propose. Google peut l’écrire autrement selon la recherche.',
  findingsTitle: 'Ce que nous corrigerions',
  cleanTitle: 'Notre avis',
  allGood: 'Rien à corriger sur votre accueil : il est bien construit. Reste à le faire trouver par vos futurs clients.',
  goodTitle: 'Ce qui va bien',
  actionTitle: 'On en parle ?',
  actionBody: `${CNX_PITCH} Répondez à notre e-mail, ou écrivez-nous :`,
  privacy: 'Vos données et vos droits',
  unsubscribe: 'Ne plus recevoir nos messages',
} as const

// ─── The unsubscribe page (/desinscription/<lien>) ───────────────────────────

export const UNSUBSCRIBE_TEXT = {
  eyebrow: 'CNX Solutions',
  title: 'Ne plus recevoir nos messages',
  titleDone: 'C’est fait',
  intro: (maskedEmail: string | null) =>
    maskedEmail
      ? `Nous n’écrirons plus jamais à ${maskedEmail}, ni à votre entreprise.`
      : 'Nous n’écrirons plus jamais à votre entreprise.',
  introDone: 'Vous ne recevrez plus aucun message de CNX Solutions. Nous avons effacé votre adresse ; nous gardons seulement de quoi ne jamais vous réécrire.',
  button: 'Ne plus recevoir de messages',
  definitive: 'Un clic suffit, et c’est définitif.',
  tooMany: 'Trop de demandes, réessayez dans une minute.',
} as const

// ─── The e-mail (MAIL-1, R8) ─────────────────────────────────────────────────

export const EMAIL_TEXT = {
  subject: (domain: string) => `Votre site ${domain}`,
  greeting: 'Bonjour,',
  findingsIntro: (domain: string) => `En visitant votre site ${domain}, nous avons noté ce qui peut vous coûter des clients :`,
  noFindings: (domain: string) => `Nous avons visité votre site ${domain} : il est bien construit. Reste à le faire trouver par vos futurs clients.`,
  auditAction: 'Voir le détail',
  pitch: `${CNX_PITCH} Si vous voulez en parler, répondez simplement à ce message.`,
  signature: ['Bonne journée,', 'L’équipe CNX Solutions'],
  // R8: who writes, to whom and why; the source of the data and the rights, one click away; the way out.
  purpose: (company: string) => `CNX Solutions écrit à ${company} pour lui proposer ses services de création de site et de référencement.`,
  dataLink: 'Vos données et vos droits',
  optOutLink: 'Ne plus recevoir nos messages',
  // The reminder (MAIL-7, decision 9): once, at J+6, shorter than the first e-mail.
  reminderSubject: (domain: string) => `Votre site ${domain}, suite`,
  reminderIntro: (domain: string) => `Nous vous avons écrit la semaine dernière au sujet de votre site ${domain}. Nos remarques sont toujours en ligne :`,
  reminderOutro: 'Si le sujet vous intéresse, répondez simplement à ce message. Sinon, nous ne vous écrirons plus.',
} as const
