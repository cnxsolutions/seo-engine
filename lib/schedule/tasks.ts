// ─────────────────────────────────────────────────────────────────────────────
// What the tool does on its own, in the operator's words — Pure
// docs/design.md § 9.8
// ─────────────────────────────────────────────────────────────────────────────
//
// The hours come from the agenda the scheduler follows
// (src/core/domain/schedule/agenda.ts), never from here. A task that cannot run
// says why instead of announcing an hour that would not be kept.

import { AGENDA, EVERY_MINUTES } from '@/src/core/domain/schedule/agenda'
import { nthPass, type Rhythm } from '@/src/core/domain/schedule/passes'
import { passLabel, rhythmLabel } from './labels'

/** What a task cannot run without. */
export type Need = 'prospecting' | 'browser' | 'sending' | 'search'

export interface Stop {
  reason: string
  /** Where it is settled. */
  href: string | null
}

export type TaskId =
  | 'companies' | 'sites' | 'reading' | 'shops' | 'places' | 'volumes' | 'audits' | 'messages' | 'sending'
  | 'planner' | 'subjects' | 'volumeRefresh' | 'searchResults'
  | 'writing' | 'publishing'
  | 'searchConsole' | 'indexCheck' | 'indexRequests' | 'profiles' | 'maps' | 'posts'
  | 'clientRequests' | 'clientEmails'

export interface ScheduleState {
  stops: Partial<Record<Need, Stop>>
  /** When it last gave something, in words; null when it never did. Absent: not followed. */
  last: Partial<Record<TaskId, string | null>>
}

interface Task {
  id: TaskId
  title: string
  body: string
  /** Its hours, or in words what starts it. */
  when: Rhythm | string
  /** Said instead of its hours, when they are too many to list. */
  rhythm?: string
  needs?: readonly Need[]
}

const every = (minutes: number) => `toutes les ${minutes} minutes`

export const PROSPECTING_TASKS: readonly Task[] = [
  {
    id: 'companies', title: 'Lire les nouvelles entreprises', when: AGENDA.companies, needs: ['prospecting'],
    body: 'Celles que l’Insee a enregistrées la veille, un département de cabinets comptables, puis leurs noms de domaine.',
  },
  {
    id: 'sites', title: 'Lire leurs sites', when: AGENDA.night, needs: ['prospecting'],
    body: 'L’outil ouvre chaque site, relève l’adresse e-mail qui y est publiée et donne une note au prospect.',
  },
  {
    id: 'reading', title: 'Trier les prospects', when: AGENDA.reading, needs: ['prospecting'],
    body: 'Ce que chaque site vend, et à qui : les métiers d’une ville iront sur Google Maps, les boutiques en ligne sur Google.',
  },
  {
    id: 'shops', title: 'Chercher les boutiques en ligne sur Google', when: AGENDA.reading, needs: ['prospecting', 'search'],
    body: 'Juste après le tri : la place de chaque boutique sur ce qu’elle vend, et qui tient la première page. Dix par jour au plus, sans toucher aux recherches gardées pour les pages de vos clients.',
  },
  {
    id: 'places', title: 'Chercher leur place sur Google Maps', when: AGENDA.places, needs: ['prospecting', 'browser'],
    body: 'Pour les métiers d’une ville : la place du prospect et ceux qui passent devant lui. Cinq prospects par passage, les comptables d’abord.',
  },
  {
    id: 'volumes', title: 'Compter les recherches dans Google Ads', when: AGENDA.volumes, needs: ['prospecting', 'browser'],
    body: 'Combien de personnes cherchent ce métier dans cette ville, ou ce que vend une boutique. Demandé après le dernier passage sur Google Maps ; à cette heure au plus tôt.',
  },
  {
    id: 'audits', title: 'Faire les audits', when: AGENDA.night, needs: ['prospecting'],
    body: 'Après la lecture des sites : le site du prospect, le test de vitesse de Google et la comparaison avec son concurrent.',
  },
  {
    id: 'messages', title: 'Préparer les e-mails à valider', when: AGENDA.night, needs: ['prospecting'],
    body: 'Juste après les audits, prêts vers 2 h : un e-mail par prospect qu’un concurrent dépasse sur Google, ou que Google ne montre pas encore.',
  },
  {
    id: 'sending', title: 'Envoyer les e-mails validés', when: AGENDA.sending, needs: ['sending'],
    rhythm: 'du lundi au vendredi, hors jours fériés, de 9 h à 18 h, toutes les 10 minutes',
    body: 'Quelques-uns à la fois, sous le plafond du jour. Rien ne part sans votre validation.',
  },
]

const KEYWORD_TASKS: readonly Task[] = [
  {
    id: 'planner', title: 'Interroger Google Ads', when: AGENDA.planner, needs: ['browser'],
    body: 'Le planificateur de mots-clés dit combien de personnes font une recherche. Une recherche par passage, pour toutes les campagnes.',
  },
  {
    id: 'subjects', title: 'Classer les mots-clés en sujets', when: every(EVERY_MINUTES.subjects),
    body: 'Dès que Google Ads a répondu à toutes les recherches d’une campagne. Vous choisissez ensuite les pages à écrire.',
  },
  {
    id: 'volumeRefresh', title: 'Relire les volumes', when: AGENDA.volumeRefresh, needs: ['browser'],
    body: 'Une campagne par jour au plus, quand ses volumes ont plus d’un mois. Ses recherches rejoignent la file de Google Ads.',
  },
  {
    id: 'searchResults', title: 'Lire les résultats de Google', when: 'juste avant d’écrire chaque page',
    body: 'Les premiers résultats, les questions que Google affiche et le texte des concurrents, sur le mot-clé de la page.',
  },
]

const PAGE_TASKS: readonly Task[] = [
  {
    id: 'writing', title: 'Écrire les pages prévues', when: every(EVERY_MINUTES.pages),
    body: 'Chaque page part au jour et à l’heure de sa campagne, à un quart d’heure près. L’onglet « Pages » de chaque site donne les dates.',
  },
  {
    id: 'publishing', title: 'Mettre en ligne les pages prêtes', when: every(EVERY_MINUTES.pages),
    body: 'Au passage qui suit votre accord, ou tout de suite après l’écriture quand la campagne publie seule.',
  },
]

const GOOGLE_TASKS: readonly Task[] = [
  { id: 'searchConsole', title: 'Lire les affichages et les clics', when: AGENDA.searchConsole, body: 'Dans Search Console, pour chaque site relié. Google les donne avec environ trois jours de retard.' },
  { id: 'indexCheck', title: 'Vérifier les pages que Google connaît', when: AGENDA.indexCheck, body: 'Deux jours après la mise en ligne d’une page, puis de moins en moins souvent.' },
  { id: 'indexRequests', title: 'Signaler les nouvelles pages à Google', when: AGENDA.indexRequests, needs: ['browser'], body: 'Une page par site et par passage, celles que Google n’a pas encore lues.' },
  { id: 'profiles', title: 'Lire les fiches Google', when: AGENDA.profiles, needs: ['browser'], body: 'Note, avis, appels et recherches de chaque fiche. Un mardi manqué se rattrape le lendemain.' },
  { id: 'maps', title: 'Mesurer la place de vos clients sur Google Maps', when: AGENDA.maps, needs: ['browser'], body: 'Pour les mots-clés que vous suivez. Un mardi manqué se rattrape le lendemain.' },
  { id: 'posts', title: 'Écrire et publier les posts des fiches', when: AGENDA.posts, needs: ['browser'], body: 'Seulement pour une fiche dont le rythme est réglé, et un post que vous avez accepté.' },
]

const CLIENT_TASKS: readonly Task[] = [
  { id: 'clientRequests', title: 'Étudier les demandes des clients', when: every(EVERY_MINUTES.clientRequests), body: 'Un mot-clé proposé depuis l’espace client reçoit son avis dans les minutes qui suivent.' },
  { id: 'clientEmails', title: 'Envoyer les e-mails aux clients', when: every(EVERY_MINUTES.clientEmails), body: 'Suivi de leurs demandes et mises en ligne.' },
]

export const TASK_GROUPS: ReadonlyArray<{ id: string; title: string; tasks: readonly Task[] }> = [
  { id: 'prospection', title: 'Prospection', tasks: PROSPECTING_TASKS },
  { id: 'mots-cles', title: 'Mots-clés', tasks: KEYWORD_TASKS },
  { id: 'pages', title: 'Pages', tasks: PAGE_TASKS },
  { id: 'google', title: 'Google', tasks: GOOGLE_TASKS },
  { id: 'clients', title: 'Espace client', tasks: CLIENT_TASKS },
]

export interface ScheduleLine {
  id: TaskId
  title: string
  body: string
  /** « chaque nuit à 1 h 30 » */
  rhythm: string
  /** « cette nuit à 1 h 30 »; null when it has no hour of its own, or cannot run. */
  next: string | null
  stop: Stop | null
  /** Null: never yet. Undefined: not followed. */
  last: string | null | undefined
}

export function scheduleLines(tasks: readonly Task[], { stops, last }: ScheduleState, now: Date): ScheduleLine[] {
  return tasks.map(({ id, title, body, when, rhythm, needs = [] }) => {
    const stop = needs.map((need) => stops[need]).find((found) => found !== undefined) ?? null
    const next = typeof when === 'string' || stop ? null : passLabel(nthPass(when, 1, now), now, when.lateBy)
    return { id, title, body, rhythm: rhythm ?? (typeof when === 'string' ? when : rhythmLabel(when)), next, stop, last: last[id] }
  })
}
