// The words of « Paramètres », in one place: the screen, the routes and the
// tests read them here. Plain French for an operator who configures an account,
// not a developer: no variable name, no table, no path on the server.

import type { SettingGroupId, SettingSource } from '@/src/core/domain/settings/groups'

export interface FieldText {
  label: string
  hint?: string
}

export interface GroupText {
  title: string
  description: string
  fields: Readonly<Record<string, FieldText>>
  /** The test button, when the group has one. */
  check: string | null
}

export const GROUP_TEXT: Readonly<Record<SettingGroupId, GroupText>> = {
  email: {
    title: 'E-mails',
    description: 'Le serveur qui envoie les nouvelles des demandes aux clients, et les alertes à CNX.',
    fields: {
      host: { label: 'Serveur d’envoi (SMTP)', hint: 'Par exemple mail.cnx-solutions.fr' },
      port: { label: 'Port', hint: '465 ou 587, selon l’hébergeur' },
      secure: { label: 'Connexion chiffrée dès l’ouverture (SSL)', hint: 'À cocher pour le port 465' },
      user: { label: 'Identifiant', hint: 'Souvent l’adresse e-mail elle-même' },
      password: { label: 'Mot de passe' },
      from: { label: 'Expéditeur', hint: 'CNX Solutions <contact@cnx-solutions.fr> si vide' },
      operatorEmail: { label: 'Adresse de CNX', hint: 'Reçoit les demandes à examiner, et l’e-mail de test' },
    },
    check: 'Envoyer un e-mail de test',
  },
  openai: {
    title: 'OpenAI',
    description: 'Rédaction des pages avec les modèles GPT, analyse des demandes des clients, mémoire des sites.',
    fields: { apiKey: { label: 'Clé d’API', hint: 'Commence par sk-' } },
    check: 'Vérifier la clé',
  },
  anthropic: {
    title: 'Anthropic',
    description: 'Rédaction des pages avec les modèles Claude, pour les campagnes qui les choisissent ; relais des analyses et des plans quand OpenAI ne répond pas.',
    fields: { apiKey: { label: 'Clé d’API', hint: 'Commence par sk-ant-' } },
    check: 'Vérifier la clé',
  },
  serpapi: {
    title: 'SerpApi',
    description: 'Lecture des résultats Google, qui nourrit les plans et les briefs.',
    fields: { apiKey: { label: 'Clé d’API' } },
    check: 'Vérifier la clé',
  },
  google_oauth: {
    title: 'Connexion Google',
    description: 'Relie Search Console et la fiche d’établissement de chaque site.',
    fields: {
      clientId: { label: 'Identifiant client', hint: 'Se termine par .apps.googleusercontent.com' },
      clientSecret: { label: 'Code secret du client' },
    },
    check: null,
  },
  google_indexing: {
    title: 'Indexation Google',
    description: 'Le compte de service de l’API Indexing de Google. Le moteur ne s’en sert plus : Google réserve cette API aux offres d’emploi et aux diffusions en direct.',
    fields: {
      credentials: { label: 'Clé du compte de service (JSON)', hint: 'Le fichier téléchargé depuis Google Cloud, collé tel quel' },
    },
    check: 'Vérifier le compte',
  },
  prospection: {
    title: 'Prospection',
    description:
      'La collecte, chaque jour, des entreprises créées la veille et des cabinets comptables choisis, depuis la base Sirene de l’Insee. Aucun e-mail ne part d’ici.',
    fields: {
      enabled: { label: 'Collecte en service', hint: 'Décochée, toute la prospection s’arrête, sans redéployer' },
      sireneKey: { label: 'Clé de l’API Sirene', hint: 'Sur portail-api.insee.fr, celle d’une application abonnée à l’API Sirene 3.11 (pas seulement la V4)' },
      priorityActivities: {
        label: 'Activités prioritaires',
        hint: 'Codes NAF séparés par des virgules : une division (43) ou un code précis (71.11Z). Vide : les comptables, le BTP, les architectes et les paysagistes',
      },
      accountantDepartments: {
        label: 'Cabinets comptables déjà installés',
        hint: 'Numéros de département séparés par des virgules (10, 33, 2A), lus dans cet ordre, un par jour à 11 h. Vide : pas de cabinets déjà installés, les nouvelles entreprises continuent d’arriver',
      },
    },
    check: 'Vérifier la clé',
  },
  pagespeed: {
    title: 'Test de vitesse (PageSpeed)',
    description:
      'Le test de Google qui note, sur téléphone, le site d’un prospect et celui de son premier concurrent. Gratuit. Sans clé, l’audit se fait sans ce test.',
    fields: {
      apiKey: { label: 'Clé de l’API PageSpeed Insights', hint: 'Dans Google Cloud, une clé limitée à cette API, et à l’adresse IP du serveur si vous le souhaitez' },
    },
    check: 'Vérifier la clé',
  },
  prospection_email: {
    title: 'Envoi de la prospection',
    description:
      'Le serveur Brevo qui envoie les e-mails aux prospects, avec une clé SMTP réservée au démarchage : la révoquer arrête la prospection sans toucher aux e-mails des clients. Aucun envoi sans ces réglages.',
    fields: {
      host: { label: 'Serveur d’envoi (SMTP)', hint: 'smtp-relay.brevo.com' },
      port: { label: 'Port', hint: '587' },
      secure: { label: 'Connexion chiffrée dès l’ouverture (SSL)', hint: 'À cocher pour le port 465 seulement' },
      user: { label: 'Identifiant SMTP', hint: 'Celui que Brevo affiche à côté des clés SMTP' },
      password: { label: 'Clé SMTP du démarchage', hint: 'Une clé créée pour lui seul dans Brevo' },
      from: { label: 'Expéditeur', hint: 'CNX Solutions <contact@cnx-solutions.fr> si vide' },
      signatureName: { label: 'Signature : prénom', hint: 'Au bas de chaque e-mail, suivi de « CNX Solutions ». Sans signature, aucun e-mail ne se prépare' },
      signaturePhone: { label: 'Signature : téléphone', hint: 'Le numéro qu’un prospect peut appeler, 10 chiffres' },
      webhookSecret: {
        label: 'Secret du webhook Brevo',
        hint: '24 caractères au moins, à reprendre comme mot de passe du webhook déclaré dans Brevo (rebonds, plaintes)',
      },
    },
    check: 'Envoyer un exemple',
  },
}

export const SOURCE_TEXT: Readonly<Record<SettingSource, string>> = {
  screen: 'Défini ici',
  server: 'Valeur du serveur',
  none: 'Non configuré',
}

export const SETTINGS_TEXT = {
  pageTitle: 'Paramètres',
  pageBadge: 'Outil',
  pageSubtitle: 'Les comptes et les clés dont le moteur se sert. Ce qui est enregistré ici remplace la valeur du serveur.',
  keptOnServer:
    'Restent sur le serveur : l’accès à la base, le mot de passe de l’outil, la clé qui chiffre ces paramètres, ' +
    'l’adresse publique de l’outil et la clé IndexNow.',
  closed:
    'L’enregistrement est fermé : la clé de chiffrement des paramètres n’est pas posée sur le serveur. ' +
    'Les valeurs du serveur restent en service.',
  unreadable:
    'Les valeurs enregistrées ici ne se lisent plus : la clé de chiffrement du serveur a changé. ' +
    'Celles du serveur s’appliquent en attendant ; saisissez-les de nouveau.',
  save: 'Enregistrer',
  saved: 'Le moteur s’en sert dès maintenant.',
  revert: 'Revenir à la valeur du serveur',
  revertTitle: 'Revenir à la valeur du serveur ?',
  revertBody: 'Les valeurs saisies ici sont effacées, et celles du serveur reprennent la main. S’il n’en a pas, ce service s’arrête.',
  reverted: 'Les valeurs du serveur sont de nouveau en service.',
  // Short placeholders (a phone shows ~30 characters of a field); the instruction goes in the hint line.
  secretKept: (hint: string | null) => `Déjà enregistré${hint ? ` · ${hint}` : ''}`,
  secretKeptHint: 'Laisser vide pour garder l’actuel',
  secretOnServer: 'Défini sur le serveur',
  secretOnServerHint: 'Saisir pour l’enregistrer ici',
  updatedOn: (day: string) => `modifié le ${day}`,
  redirectLabel: 'Adresse de retour, à déclarer dans le client Google Cloud',
  clientChangeTitle: 'Changer de client Google ?',
  clientChangeBody:
    'Chaque site relié à Google (Search Console, fiche d’établissement) devra être reconnecté depuis ses Réglages : ' +
    'ses autorisations appartiennent à l’ancien client.',
  clientChangeConfirm: 'Changer de client',
  unreachable: 'Impossible de joindre le serveur.',
  failed: 'L’enregistrement a échoué. Réessayez, puis consultez les journaux si cela persiste.',
  tooMany: 'Trop d’essais en peu de temps. Réessayez dans quelques minutes.',
  unknownGroup: 'Paramètre inconnu.',
} as const

/** Why a save or a test was refused, naming the field as the screen does. */
export function refusalText(group: SettingGroupId, code: 'missing' | 'secret_again' | 'invalid', field: string): string {
  const label = GROUP_TEXT[group].fields[field]?.label ?? field
  if (code === 'missing') return `Saisissez « ${label} ».`
  if (code === 'secret_again') return `Saisissez de nouveau « ${label} » : la destination a changé, et l’ancien secret ne la suit pas.`
  return `« ${label} » n’a pas le format attendu.`
}
