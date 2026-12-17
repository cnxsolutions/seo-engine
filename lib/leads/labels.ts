// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — the operator's words, in one place (docs/cadrage-leads.md)
// ─────────────────────────────────────────────────────────────────────────────
//
// docs/design.md § 9.7: never « lead », « token » or « SIREN » on screen.

import type { IntakeExclusion } from '@/src/core/domain/leads/intake'
import type { CollectionStatus } from './collections'

export const LEADS_TEXT = {
  navLabel: 'Prospection',
  eyebrow: 'Prospection',
  title: 'Prospection',
  subtitle: 'Les entreprises qui viennent de se créer, ce que vaut leur site, et l’e-mail qu’on leur prépare.',
  emptyTitle: 'Aucune collecte pour l’instant',
  emptyBody:
    'Chaque jour à 11 h, la collecte lit les entreprises que l’Insee a enregistrées la veille. Aucun e-mail ne part sans votre validation.',
  offTitle: 'La collecte est coupée',
  offBody: 'Cochez « Collecte en service » dans Paramètres, groupe Prospection. Rien n’est envoyé aux entreprises collectées.',
  noKeyTitle: 'Clé de l’API Sirene absente',
  noKeyBody: 'Saisissez-la dans Paramètres, groupe Prospection : sans elle, la collecte ne lit rien.',
  onTitle: 'La collecte tourne chaque jour à 11 h',
  onBody:
    'Elle lit les entreprises enregistrées la veille par l’Insee et garde celles qui ont l’usage d’un site. Aucun e-mail ne part : la file de validation viendra ensuite.',
  settingsAction: 'Ouvrir les Paramètres',
  unreadableTitle: 'Prospection illisible',
  unreadableBody: 'Les collectes n’ont pas pu être lues. Rechargez la page, puis consultez les journaux si cela persiste.',
  keptTotal: 'Entreprises gardées',
  keptTotalHint: 'Depuis la première collecte',
  lastDay: 'Dernière journée lue',
  collectionsTitle: 'Dernières collectes',
  collectionsSubtitle: 'Une ligne par journée lue dans Sirene : combien d’entreprises, combien gardées, et pourquoi les autres ne le sont pas.',
  columns: { day: 'Journée', read: 'Lues', kept: 'Gardées', excluded: 'Écartées', status: 'État' },
  noneExcluded: 'Aucune',
} as const

/** Why a company was not kept, in the order of the rules (R1 to R3). */
export const EXCLUSION_LABELS: Readonly<Record<IntakeExclusion, string>> = {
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
}

export const COLLECTION_STATUS_LABELS: Readonly<Record<CollectionStatus, { label: string; cls: string }>> = {
  running: { label: 'En cours', cls: 'badge badge-info' },
  done: { label: 'Lue', cls: 'badge badge-success' },
  failed: { label: 'Échec', cls: 'badge badge-danger' },
}
