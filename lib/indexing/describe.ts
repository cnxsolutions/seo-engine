// ─────────────────────────────────────────────────────────────────────────────
// What Google knows of a page, put into words — and into the one thing to do
// SEO Engine - Pure.
// ─────────────────────────────────────────────────────────────────────────────
//
// The advice names who acts. A page Google has not read yet is the tool's job
// (it tells Google about it); everything else is a fix on the site that no
// second announcement can replace, and the text says so plainly so nobody waits
// for the robot to solve a noindex.

import { normalizePageUrl } from '@/lib/google/performance'
import type { TrackingTone } from '@/lib/google/tracking'
import { pastDayLabel, rhythmLabel } from '@/lib/schedule/labels'
import { AGENDA } from '@/src/core/domain/schedule/agenda'
import type { IndexState, IndexStateGroup } from '@/src/core/domain/indexing/status'
import type { PageIndexingRow } from './store'

export interface IndexStateDescription {
  label: string
  tone: TrackingTone
  problem: string
  action: string
}

export const INDEX_GROUP_LABELS: Record<IndexStateGroup, string> = {
  to_fix: 'À corriger',
  not_indexed: 'Pas dans Google',
  indexed: 'Dans Google',
  unchecked: 'Pas encore vérifiées',
}

const STATE_LABELS: Record<IndexState, { label: string; tone: TrackingTone }> = {
  unchecked: { label: 'Pas encore vérifiée', tone: 'muted' },
  indexed: { label: 'Dans Google', tone: 'good' },
  not_discovered: { label: 'Pas encore lue', tone: 'info' },
  crawled_not_indexed: { label: 'Lue, pas retenue', tone: 'warning' },
  blocked: { label: 'Bloquée', tone: 'critical' },
  fetch_error: { label: 'Illisible', tone: 'critical' },
  canonical_elsewhere: { label: 'Autre page retenue', tone: 'warning' },
}

type Said = Pick<IndexStateDescription, 'problem' | 'action'>

const UNREADABLE: Record<string, Said> = {
  NOT_FOUND: {
    problem: 'Google tombe sur une page introuvable (erreur 404).',
    action: 'Rétablissez-la, ou redirigez son adresse vers la page qui la remplace.',
  },
  SOFT_404: {
    problem: 'Google la trouve vide, ou trop proche d’une page d’erreur.',
    action: 'Donnez-lui un vrai contenu, ou supprimez-la.',
  },
  SERVER_ERROR: {
    problem: 'Le serveur du site a répondu par une erreur au passage de Google.',
    action: 'Vérifiez l’hébergement. Google repassera de lui-même.',
  },
  REDIRECT_ERROR: {
    problem: 'Son adresse renvoie vers une autre, et ce renvoi est cassé.',
    action: 'Faites pointer l’adresse directement vers la page finale.',
  },
  ACCESS_DENIED: {
    problem: 'Google se voit demander un mot de passe.',
    action: 'Retirez la protection de la page.',
  },
  ACCESS_FORBIDDEN: {
    problem: 'Le site refuse l’accès à Google (erreur 403).',
    action: 'Vérifiez que ni l’hébergeur, ni Cloudflare, ni une extension de sécurité ne bloque Google.',
  },
  BLOCKED_4XX: {
    problem: 'Le serveur du site refuse la page à Google.',
    action: 'Vérifiez qu’aucune protection ne bloque Google.',
  },
}

const ANY_FAILURE: Said = {
  problem: 'Google n’a pas pu la lire à son dernier passage.',
  action: 'Ouvrez-la dans Search Console pour en voir la raison.',
}

/** The tool set it aside, or Google rejected the request: announcing it again would change nothing. */
const NOT_ACCEPTED: Said = {
  problem: 'Google ne l’a pas lue, et n’accepte pas qu’on la lui signale.',
  action: 'Le plus souvent, elle n’existe plus ou porte une consigne « noindex ». Rien à faire si c’est voulu (panier, page supprimée). Sinon, corrigez-la : l’outil réessaiera.',
}

type Describable = Pick<
  PageIndexingRow,
  'url' | 'state' | 'indexing_state' | 'page_fetch_state' | 'google_canonical' | 'user_canonical' | 'index_requested_at' | 'index_request_outcome'
>

export function describeIndexState(row: Describable, now: Date): IndexStateDescription {
  return { ...STATE_LABELS[row.state], ...said(row, now) }
}

function said(row: Describable, now: Date): Said {
  switch (row.state) {
    case 'unchecked':
      return { problem: 'L’outil n’a pas encore vérifié si Google la connaît.', action: `Rien à faire : il vérifie ${rhythmLabel(AGENDA.indexCheck)}, deux jours après la mise en ligne d’une page.` }
    case 'indexed':
      return { problem: 'Google la connaît et peut la montrer.', action: 'Rien à faire.' }
    case 'not_discovered':
      if (row.index_request_outcome === 'not_offered') return NOT_ACCEPTED
      return {
        problem: 'Google ne l’a pas encore lue.',
        action: row.index_requested_at
          ? `Rien à faire : l’outil l’a signalée à Google ${pastDayLabel(row.index_requested_at, now)}.`
          : 'Rien à faire : l’outil la signale à Google. Un lien depuis une page déjà connue l’aide à la trouver.',
      }
    case 'crawled_not_indexed':
      return {
        problem: 'Google l’a lue et ne la garde pas dans ses résultats.',
        action: 'Étoffez-la (réponse plus complète, éléments propres à l’entreprise) et faites des liens vers elle. La signaler encore n’y changera rien.',
      }
    case 'blocked':
      return blocked(row.indexing_state)
    case 'fetch_error':
      return UNREADABLE[row.page_fetch_state ?? ''] ?? ANY_FAILURE
    case 'canonical_elsewhere':
      return elsewhere(row)
  }
}

function blocked(indexingState: string | null): Said {
  if (indexingState === 'BLOCKED_BY_META_TAG') {
    return {
      problem: 'Une consigne de la page (« noindex ») interdit à Google de la montrer.',
      action: 'Retirez-la dans les réglages SEO de la page, si elle doit apparaître dans Google.',
    }
  }
  if (indexingState === 'BLOCKED_BY_HTTP_HEADER') {
    return {
      problem: 'Une consigne du serveur (« X-Robots-Tag: noindex ») interdit à Google de la montrer.',
      action: 'Retirez-la de la configuration du serveur, si la page doit apparaître dans Google.',
    }
  }
  return {
    problem: 'Le fichier robots.txt du site interdit à Google de la lire.',
    action: 'Retirez la règle « Disallow » qui la couvre, si elle doit apparaître dans Google.',
  }
}

function elsewhere({ url, user_canonical: declared, google_canonical: chosen }: Describable): Said {
  if (declared && normalizePageUrl(declared) !== normalizePageUrl(url)) {
    return {
      problem: `La page désigne elle-même une autre adresse comme l’originale : ${declared}.`,
      action: 'Rien à faire si c’est voulu. Sinon, corrigez son adresse de référence (balise « canonical »).',
    }
  }
  return {
    problem: `Google montre une autre page à sa place${chosen ? ` : ${chosen}` : ''}.`,
    action: 'Les deux se ressemblent trop : différenciez-les franchement, ou fusionnez-les.',
  }
}
