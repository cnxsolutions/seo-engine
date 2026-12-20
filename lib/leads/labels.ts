// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the operator's words, in one place (docs/cadrage-leads.md)
// ─────────────────────────────────────────────────────────────────────────────
//
// docs/design.md § 9.7: never « lead », « token » or « SIREN » on screen.

import type { CollectionExclusion, CollectionSource, CollectionStatus } from './collections'

export const LEADS_TEXT = {
  navLabel: 'Prospection',
  eyebrow: 'Prospection',
  title: 'Prospection',
  subtitle: 'Les entreprises qui viennent de se créer, ce que vaut leur site, et l’e-mail qu’on leur prépare.',
  emptyTitle: 'Aucune collecte pour l’instant',
  emptyBody:
    'Chaque jour à 11 h, la collecte lit les entreprises que l’Insee a enregistrées la veille, puis cherche leurs noms de domaine. Aucun e-mail ne part sans votre validation.',
  offTitle: 'La collecte est coupée',
  offBody: 'Cochez « Collecte en service » dans Paramètres, groupe Prospection. Rien n’est envoyé aux entreprises collectées.',
  noKeyTitle: 'Clé de l’API Sirene absente',
  noKeyBody: 'Saisissez-la dans Paramètres, groupe Prospection : sans elle, la collecte ne lit rien.',
  onTitle: 'La collecte tourne chaque jour à 11 h',
  onBody:
    'Elle lit les entreprises enregistrées la veille par l’Insee, garde celles qui ont l’usage d’un site, puis cherche leurs noms de domaine. La nuit suivante, leurs sites sont lus et chaque entreprise devient un prospect. Aucun e-mail ne part : la file de validation viendra ensuite.',
  settingsAction: 'Ouvrir les Paramètres',
  unreadableTitle: 'Prospection illisible',
  unreadableBody: 'Les collectes n’ont pas pu être lues. Rechargez la page, puis consultez les journaux si cela persiste.',
  keptTotal: 'Entreprises gardées',
  keptTotalHint: 'Depuis la première collecte',
  lastDay: 'Dernière journée lue',
  domainsFound: 'Domaines trouvés',
  domainsFoundHint: (checked: number) => `Pour ${checked.toLocaleString('fr-FR')} entreprises vérifiées`,
  domainsWithSite: 'Dont avec un site',
  domainsWithSiteHint: 'Une adresse web répond : site, page d’attente ou parking',
  sitesRead: 'Sites lus',
  sitesReadHint: 'Chaque nuit, consignes des sites respectées',
  prospects: 'Prospects',
  prospectsHint: 'Entreprises qualifiées, hors clients',
  prospectsProven: 'Site confirmé',
  prospectsProvenHint: 'Il affiche leur numéro d’entreprise',
  prospectsWithEmail: 'Adresses trouvées',
  prospectsWithEmailHint: (withEmail: number, prospects: number) =>
    prospects === 0 ? 'Publiées sur leur propre site' : `${Math.round((100 * withEmail) / prospects)} % des prospects`,
  audits: 'Audits prêts',
  auditsHint: 'Le site de chaque prospect joignable, lu la nuit',
  opposed: 'Désinscriptions',
  opposedHint: 'Définitives : plus aucun message',
  collectionsTitle: 'Dernières collectes',
  collectionsSubtitle:
    'Une ligne par journée et par source : les entreprises enregistrées par l’Insee, et les .fr enregistrés chez l’AFNIC. Combien lus, combien gardés, et pourquoi les autres ne le sont pas.',
  columns: { day: 'Journée', source: 'Source', read: 'Lues', kept: 'Gardées', excluded: 'Écartées', status: 'État' },
  noneExcluded: 'Aucune',
} as const

/** Where a day was read. AFNIC asks that its data be named as such wherever it is reused. */
export const COLLECTION_SOURCE_LABELS: Readonly<Record<CollectionSource, string>> = {
  sirene: 'Entreprises (Insee)',
  afnic: 'Domaines .fr (AFNIC)',
}

/** Why a company or a name was not kept, in the order of the rules (R1 to R3), then the AFNIC list's. */
export const EXCLUSION_LABELS: Readonly<Record<CollectionExclusion, string>> = {
  diffusion_partielle: 'refusent la prospection',
  opposition: 'opposées à tout contact',
  personne_physique: 'entrepreneurs individuels',
  societe_civile: 'SCI et sociétés civiles',
  patrimoine: 'location immobilière et indivisions',
  holding: 'holdings et sièges sociaux',
  association: 'associations',
  societe_etrangere: 'sociétés étrangères sans immatriculation en France',
  secteur_public: 'secteur public',
  cessee: 'déjà fermées',
  incomplete: 'fiches incomplètes',
  nom_illisible: 'noms illisibles',
}

export const COLLECTION_STATUS_LABELS: Readonly<Record<CollectionStatus, { label: string; cls: string }>> = {
  running: { label: 'En cours', cls: 'badge badge-info' },
  done: { label: 'Lue', cls: 'badge badge-success' },
  failed: { label: 'Échec', cls: 'badge badge-danger' },
}
