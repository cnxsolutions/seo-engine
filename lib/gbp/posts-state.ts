// ─────────────────────────────────────────────────────────────────────────────
// What the screens say of the posts of a Google profile (F3) — Pure
// ─────────────────────────────────────────────────────────────────────────────
//
// One post at a time asks something of the operator; the others are history.
// « En ligne » is only said of a post Google showed (R5).

import type { TrackingTone } from '@/lib/google/tracking'
import { pastDayLabel } from '@/lib/keywords/labels'
import { isInDoubt, isPostDue, openPost, POSTING_PASSES, type PostAngle } from '@/src/core/domain/gbp/posting'
import type { Post, PostingProfile } from './post-store'

const clock = (minutes: number) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`

/** « à 9 h 30 ou à 16 h 45 » */
export const PASSES_LABEL = POSTING_PASSES.map((pass) => `à ${clock(pass)}`).join(' ou ')

const SUBJECTS: Readonly<Record<PostAngle, string>> = {
  'nouvelle-page': 'Une nouvelle page du site',
  service: 'Un service',
  faq: 'Une question de client',
  avis: 'Ce que disent les clients',
  zone: 'La zone couverte',
  saison: 'Le moment de l’année',
}

export const subjectLabel = (angle: PostAngle | null): string => (angle ? SUBJECTS[angle] : 'Un post')

/** « /services/toiture », or the whole address when it cannot be read. */
export function linkLabel(link: string): string {
  try {
    const { pathname } = new URL(link)
    return pathname === '/' ? 'la page d’accueil' : pathname
  } catch {
    return link
  }
}

// ─── The one that asks something ─────────────────────────────────────────────

/** Why the last sending did not put it online. */
const STOPS: Readonly<Record<string, string>> = {
  busy: `Le navigateur du serveur était pris : il repart tout seul au prochain passage, ${PASSES_LABEL}.`,
  login_required: 'Google demande de se reconnecter : rien n’est parti. Il repartira tout seul ensuite. L’accueil dit comment faire.',
  challenge: 'Google demande une vérification : rien n’est parti. Il repartira tout seul ensuite. L’accueil dit comment faire.',
  no_access: 'Le compte Google de l’outil n’a plus accès à cette fiche : rien n’est parti.',
  failed: 'Google n’a pas montré l’écran attendu : rien n’est parti. Publiez-le de nouveau.',
  refused: 'Google a refusé ce post. Changez son texte, ou écartez-le.',
  absent: 'Google ne montre pas ce post : il n’est pas parti. Publiez-le de nouveau, ou écartez-le.',
}

export type OpenView =
  | { kind: 'none' }
  | { kind: 'sending' }
  | { kind: 'doubt'; post: Post; text: string }
  | { kind: 'ready'; post: Post; note: string; problem: string | null }

export function openView(posts: readonly Post[], now: Date): OpenView {
  const post = openPost(posts)
  if (!post) return { kind: 'none' }
  if (isInDoubt(post, now)) {
    return { kind: 'doubt', post, text: post.remote_state === 'waiting' ? 'Google l’a reçu, mais ne le montre pas encore.' : 'L’envoi s’est arrêté sans réponse de Google. Rien d’autre ne part avant de savoir.' }
  }
  if (post.status === 'publishing') return { kind: 'sending' }
  return {
    kind: 'ready',
    post,
    note: post.approved_at ? `Il part tout seul au prochain passage, ${PASSES_LABEL}.` : 'Il ne part pas sans votre accord.',
    problem: post.remote_state ? STOPS[post.remote_state] ?? STOPS.failed : null,
  }
}

/** What the open post asks of the operator: nothing when it leaves, or settles, by itself. */
export function awaitedPost(posts: readonly Post[], now: Date): 'to-read' | 'stopped' | null {
  const view = openView(posts, now)
  if (view.kind !== 'ready' || view.post.approved_at) return null
  return view.problem ? 'stopped' : 'to-read'
}

// ─── What was said ───────────────────────────────────────────────────────────

export interface PastPost {
  id: string
  badge: { label: string; tone: TrackingTone }
  title: string
  text: string
  day: string | null
  link: string | null
}

const SHOWN_PAST = 12

/** Those online, the owner's own included, the most recent first. */
export function pastPosts(posts: readonly Post[]): PastPost[] {
  return posts
    .filter(({ status }) => status === 'published')
    .map(({ id, source, angle, summary, cta_url: link, published_at: day }) => ({
      id, text: summary, link, day,
      badge: { label: 'En ligne', tone: 'good' as const },
      title: source === 'remote' ? 'Écrit par vous sur Google' : subjectLabel(angle),
    }))
    .sort((a, b) => (b.day ?? '').localeCompare(a.day ?? ''))
    .slice(0, SHOWN_PAST)
}

const lastOnline = (posts: readonly Post[]) => posts.filter(({ source, status }) => source === 'engine' && status === 'published').flatMap(({ published_at: at }) => at ?? []).sort().at(-1) ?? null

const every = (days: number) => (days === 7 ? 'chaque semaine' : `tous les ${days} jours`)

/** Who writes the next one, and when. */
export function rhythmLabel({ posting, posting_every_days: days, verified }: Pick<PostingProfile, 'posting' | 'posting_every_days' | 'verified'>, posts: readonly Post[], now: Date): string {
  if (!verified) return 'Google attend que le propriétaire valide cette fiche : d’ici là, elle ne montre aucun post.'
  if (posting === 'off') return 'L’outil n’en écrit pas de lui-même : demandez-en un, ou choisissez un rythme dans les réglages.'
  const last = lastOnline(posts)
  const when = isPostDue(days, last, now) || !last
    ? `au prochain passage, ${PASSES_LABEL}`
    : `le ${new Date(Date.parse(last) + days * 86_400_000).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' })}`
  return posting === 'auto' ? `Un post part ${every(days)}, sans relecture. Le prochain, ${when}.` : `Un post s’écrit ${every(days)}, et attend votre accord. Le prochain, ${when}.`
}

/** The line of the card on « Pages ». */
export function postsSentence(posts: readonly Post[], now: Date): string {
  const view = openView(posts, now)
  if (view.kind === 'sending') return 'Un post part en ce moment.'
  if (view.kind === 'doubt') return 'Un post est à vérifier : l’outil ne sait pas encore s’il est en ligne.'
  if (view.kind === 'ready') return view.problem ? 'Un post n’est pas parti : voyez pourquoi.' : view.post.approved_at ? 'Un post est prêt : il part au prochain passage.' : 'Un post est prêt : relisez-le avant de le publier.'
  const last = lastOnline(posts)
  return last ? `Dernier post en ligne ${pastDayLabel(last, now)}.` : 'Aucun post écrit par l’outil pour l’instant.'
}

// ─── What a gesture answers ──────────────────────────────────────────────────

export const SENDING_REFUSALS = {
  off: 'Le navigateur du serveur n’est pas installé ici : un post ne part qu’en production.',
  stopped: 'Google demande de se reconnecter : plus rien ne part avant. L’accueil dit comment faire.',
  unverified: 'Google attend que le propriétaire valide cette fiche : elle ne montre aucun post d’ici là.',
  week_full: 'Deux posts sont déjà partis cette semaine : Google lit davantage comme du remplissage. Attendez quelques jours.',
  doubt: 'Un post de cette fiche est déjà en route, ou à vérifier.',
  moved: 'Ce post n’est plus à publier. Rechargez la page.',
} as const

export const WRITING_REFUSALS = {
  waiting: 'Un post attend déjà : publiez-le ou écartez-le avant d’en demander un autre.',
  nothing_to_say: 'L’outil ne connaît encore aucune page de ce site : lancez sa lecture dans Réglages.',
  unfit: 'Le texte obtenu n’était pas publiable, deux fois de suite. Réessayez.',
} as const

export const POSTING_CHOICES = [
  { id: 'off', label: 'Aucun, sauf si j’en demande un' },
  { id: 'review', label: 'L’outil écrit, je relis avant l’envoi' },
  { id: 'auto', label: 'L’outil écrit et publie seul' },
] as const satisfies ReadonlyArray<{ id: PostingProfile['posting']; label: string }>
