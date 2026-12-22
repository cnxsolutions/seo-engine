// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — what a prospect reads: the audit, the e-mail, the unsubscribe
// docs/cadrage-leads.md AUD-1 to AUD-3, MAIL-1 to MAIL-3, R8; docs/design.md § 9.7
// ─────────────────────────────────────────────────────────────────────────────
//
// Plain words for a business owner, never the engine's (no « SIREN », « lien »
// rather than « token », « numéro d'entreprise »). No figure we cannot prove:
// each one comes from the read of that day, and says so.

import type { AuditCheck, CheckId } from '@/src/core/domain/leads/audit'
import { townLabel } from '@/src/core/domain/leads/subjects'

export interface CheckText {
  title: string
  /** Why it matters, for a check to fix or improve; null for one that is fine. */
  detail: string | null
}

interface CheckContext {
  /** The company's town as Sirene writes it. */
  town: string | null
}

const seconds = (ms: number) => (ms / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const plural = (count: number, one: string, many: string) => (count > 1 ? many : one)

type Texts = Record<CheckId, (check: AuditCheck, context: CheckContext) => CheckText>

const TEXTS: Texts = {
  https: (check) =>
    check.verdict === 'ok'
      ? { title: 'Votre site est sécurisé (https)', detail: null }
      : {
          title: 'Votre site n’est pas sécurisé',
          detail: 'Il s’ouvre en http : les navigateurs l’affichent « Non sécurisé », et Google le classe derrière les sites en https.',
        },
  mobile: (check) =>
    check.verdict === 'ok'
      ? { title: 'Votre site s’adapte aux téléphones', detail: null }
      : {
          title: 'Votre site ne s’adapte pas aux téléphones',
          detail: 'Il lui manque la ligne qui le met à la largeur de l’écran : sur un téléphone, il s’affiche en tout petit. Or la plupart des recherches d’un artisan ou d’un commerce se font sur mobile.',
        },
  indexable: (check) =>
    check.verdict === 'ok'
      ? { title: 'Google peut montrer votre accueil', detail: null }
      : {
          title: 'Votre accueil demande à Google de ne pas le montrer',
          detail: 'Une balise « noindex » le retire des résultats de recherche : personne ne peut vous y trouver.',
        },
  title: (check) => {
    const length = check.value ?? 0
    if (check.verdict === 'ok') return { title: `Le titre de votre accueil est clair (${length} caractères)`, detail: null }
    if (length === 0) {
      return { title: 'Votre accueil n’a pas de titre', detail: 'C’est la ligne bleue que Google affiche dans ses résultats. Sans elle, il en invente une.' }
    }
    return {
      title: `Le titre de votre accueil est à revoir (${length} caractères)`,
      detail: 'Google en affiche une soixantaine de caractères : trop court, il ne dit pas votre métier et votre ville ; trop long, il est coupé.',
    }
  },
  description: (check) => {
    const length = check.value ?? 0
    if (check.verdict === 'ok') return { title: 'Votre accueil a une description', detail: null }
    if (length === 0) {
      return {
        title: 'Votre accueil n’a pas de description',
        detail: 'C’est le texte sous le titre, dans les résultats de Google. Sans elle, Google prend un morceau de votre page au hasard.',
      }
    }
    return {
      title: `La description de votre accueil est à revoir (${length} caractères)`,
      detail: 'Entre 50 et 160 caractères, elle donne envie de cliquer ; au-delà, Google la coupe.',
    }
  },
  h1: (check) =>
    check.verdict === 'ok'
      ? { title: 'Votre accueil a un titre principal', detail: null }
      : { title: 'Votre accueil n’a pas de titre principal', detail: 'Le grand titre de la page dit à Google de quoi elle parle. Le vôtre manque.' },
  content: (check) => {
    const words = check.value ?? 0
    if (check.verdict === 'ok') return { title: `Votre accueil est bien rédigé (${words} mots)`, detail: null }
    return {
      title: `Votre accueil a ${check.verdict === 'bad' ? 'très ' : ''}peu de texte (${words} ${plural(words, 'mot', 'mots')})`,
      detail: 'Google ne peut pas deviner ce que vous faites : il lui faut des phrases sur votre métier, vos services et votre secteur. En dessous de 300 mots, une page se classe rarement.',
    }
  },
  pages: (check) => {
    const pages = check.value ?? 0
    if (check.verdict === 'ok') return { title: `Votre site a ${pages} pages`, detail: null }
    return {
      title: check.verdict === 'bad' ? `Votre site n’a que ${pages} ${plural(pages, 'page', 'pages')}` : `Votre site a ${pages} pages`,
      detail: 'Chaque page est une porte d’entrée depuis Google : une page par service et par ville vous rend visible sur chacune de ces recherches.',
    }
  },
  sitemap: (check) =>
    check.verdict === 'ok'
      ? { title: 'Votre site a un plan pour Google', detail: null }
      : { title: 'Votre site n’a pas de plan pour Google', detail: 'Le plan du site (sitemap) liste vos pages pour que Google les trouve toutes, et vite.' },
  city: (check, { town }) => {
    const label = townLabel(town) ?? 'votre ville'
    return check.verdict === 'ok'
      ? { title: `${label} apparaît sur votre accueil`, detail: null }
      : {
          title: `${label} n’apparaît pas sur votre accueil`,
          detail: `Pour sortir sur une recherche comme « … à ${label} », il faut que Google lise votre ville sur votre site.`,
        }
  },
  local_data: (check) =>
    check.verdict === 'ok'
      ? { title: 'Google lit vos coordonnées d’entreprise', detail: null }
      : {
          title: 'Google ne lit pas vos coordonnées d’entreprise',
          detail: 'Une fiche d’entreprise cachée dans la page (données structurées) donne à Google votre adresse, vos horaires et votre téléphone, sans erreur possible.',
        },
  speed: (check) => {
    const time = seconds(check.value ?? 0)
    if (check.verdict === 'ok') return { title: `Votre site répond vite (${time} s)`, detail: null }
    return {
      title: check.verdict === 'bad' ? `Votre site répond lentement (${time} s)` : `Votre site pourrait répondre plus vite (${time} s)`,
      detail: `Votre serveur a mis ${time} secondes à envoyer votre accueil le jour de notre lecture. Au-delà de trois secondes, beaucoup de visiteurs sur téléphone repartent avant de l’avoir vu.`,
    }
  },
}

export function checkText(check: AuditCheck, context: CheckContext): CheckText {
  return TEXTS[check.id](check, context)
}

/** `2026-12-20` → « 20 décembre 2026 ». */
export function frenchDate(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
}

export const CNX_CONTACT = 'contact@cnx-solutions.fr'

// ─── The audit page (/a/<lien>) ──────────────────────────────────────────────

export const AUDIT_PAGE_TEXT = {
  eyebrow: 'Audit offert par CNX Solutions',
  title: (domain: string) => `Votre site ${domain}, vu par Google`,
  readOn: (day: string) => `Lu par notre robot le ${frenchDate(day)}, à partir de votre page d’accueil publique.`,
  summary: (checked: number, bad: number, warn: number) =>
    `Nous avons vérifié ${checked} points : ${bad} à corriger, ${warn} à améliorer.`,
  findingsTitle: 'Ce qu’il faut regarder en premier',
  allGood: 'Rien d’important à corriger : votre accueil est bien construit.',
  verdicts: { bad: 'À corriger', warn: 'À améliorer', ok: 'Bien' },
  subjectsTitle: (company: string) => `Trois pages que nous écririons pour ${company}`,
  subjectsIntro: 'Chacune répond à une recherche que font vos futurs clients sur Google.',
  actionTitle: 'Et maintenant ?',
  actionBody: 'CNX Solutions crée et référence les sites des entreprises qui démarrent. Pour en parler, répondez simplement à notre e-mail, ou écrivez-nous :',
  limits: 'Cet audit lit votre page d’accueil comme le fait un moteur de recherche, un jour donné. Il ne mesure pas tout ce que fait Google.',
  privacy: 'Vos données',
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
  subject: (domain: string, issues: number) =>
    issues > 0 ? `${domain} : ${issues} ${plural(issues, 'point', 'points')} à revoir sur votre site` : `${domain} : l’audit de votre site`,
  greeting: 'Bonjour,',
  intro: (company: string, domain: string) =>
    `Félicitations pour la création de ${company}. Nous avons regardé votre site ${domain} comme le fait Google.`,
  findingsIntro: 'Voici ce qui vous fait perdre des visiteurs :',
  noFindings: 'Il est bien construit : bravo. Il reste à le faire connaître.',
  auditAction: 'Voir l’audit de mon site',
  auditIntro: 'L’audit complet tient en une page :',
  subjectsIntro: 'Et voici trois pages que nous écririons pour vous :',
  pitch: 'CNX Solutions crée et référence les sites des entreprises qui démarrent. Si le sujet vous intéresse, répondez simplement à cet e-mail : nous vous rappelons quand cela vous arrange.',
  signature: ['Bonne continuation,', 'L’équipe CNX Solutions'],
  // R8 — the three blocks the first e-mail cannot go without (docs/leads-rgpd.md § 3).
  whyTitle: 'Pourquoi vous recevez ce message',
  why: (company: string, createdOn: string, domain: string, reminder = false) =>
    `Votre entreprise, ${company}, est inscrite au répertoire Sirene depuis le ${frenchDate(createdOn)}, et votre site ${domain} publie cette adresse de contact. CNX Solutions l’utilise pour vous proposer ses services de création de site et de référencement : ${reminder ? 'un premier message, et ce rappel, le dernier' : 'ce message, et au plus un rappel'}.`,
  dataTitle: 'Vos données',
  data: 'Nous ne conservons que des informations sur votre entreprise (nom, activité, adresse du siège, site) et cette adresse. Détails et vos droits :',
  dataLink: 'notre politique de confidentialité',
  optOutTitle: 'Ne plus recevoir nos messages',
  optOutLink: 'Me désinscrire',
  optOut: 'Un clic suffit, et c’est définitif.',
  sender: `CNX Solutions · ${CNX_CONTACT}`,
  // The reminder (MAIL-7, decision 9): once, at J+6, shorter than the first e-mail.
  reminderSubject: (domain: string) => `${domain} : l’audit de votre site, pour mémoire`,
  reminderIntro: (domain: string) =>
    `La semaine dernière, nous vous avons envoyé l’audit de votre site ${domain}. Il reste consultable en une page :`,
  reminderOutro:
    'Si le sujet vous intéresse, répondez simplement à cet e-mail. Sinon, ce message est le dernier : nous ne vous écrirons plus.',
} as const
