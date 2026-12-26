// ─────────────────────────────────────────────────────────────────────────────
// Les posts de la fiche Google (F3, POST-1 à POST-3)
//
// En haut, le seul qui demande quelque chose : le relire, attendre, ou vérifier.
// Dessous, ceux qui sont en ligne. Le rythme se choisit dans « Réglages ».
// ─────────────────────────────────────────────────────────────────────────────

import Link from 'next/link'
import { TONE_BADGE } from '@/components/tone-badge'
import { EmptyState, Notice, formatDayLong } from '@/components/ui'
import type { Post, PostingProfile } from '@/lib/gbp/post-store'
import { linkLabel, openView, pastPosts, rhythmLabel, subjectLabel } from '@/lib/gbp/posts-state'
import { pagesHref } from '@/lib/pages/state'
import { CheckButton } from '../reglages/CheckButton'
import { StillRunning } from '../StillRunning'
import { PostEditor } from './PostEditor'
import { loadSitePosts } from './posts-data'
import '../../sites.css'

export async function ProfilePosts({ siteId }: { siteId: string }) {
  const read = await loadSitePosts(siteId)
  if (read.state === 'unreadable') {
    return <EmptyState variant="error" title="Posts illisibles" description="Les posts de cette fiche n’ont pas pu être lus. Rien n’a été envoyé : réessayez dans un instant." action={{ label: 'Réessayer', href: pagesHref(siteId, { vue: 'fiche' }) }} />
  }
  if (read.state === 'none') {
    return <EmptyState variant="not-connected" title="Aucune fiche n’est reliée à ce site" description="Choisissez-la dans les réglages : ses posts s’écriront et se publieront ensuite d’ici." action={{ label: 'Ouvrir les réglages', href: `/sites/${siteId}/reglages#fiche` }} />
  }
  const { profile, posts } = read
  const now = new Date()
  return (
    <div className="posts">
      <OpenPost siteId={siteId} profile={profile} posts={posts} now={now} />
      <PastPosts posts={posts} />
    </div>
  )
}

function OpenPost({ siteId, profile, posts, now }: { siteId: string; profile: PostingProfile; posts: readonly Post[]; now: Date }) {
  const view = openView(posts, now)
  const rhythm = (
    <p className="pages__note">
      {rhythmLabel(profile, posts, now)} <Link href={`/sites/${siteId}/reglages#fiche`} className="btn-link pages__link">Régler le rythme</Link>
    </p>
  )
  return (
    <section className="panel post-open" aria-labelledby="post-ouvert">
      <h3 id="post-ouvert" className="pages__title">{TITLES[view.kind]}</h3>
      {view.kind === 'none' && (
        <>
          {rhythm}
          {profile.verified && <CheckButton address={`/api/sites/${siteId}/posts`} label="Écrire un post" busy="Écriture du post…" />}
        </>
      )}
      {view.kind === 'sending' && <StillRunning>L’outil le publie sur la fiche, puis vérifie qu’il y est : environ une minute.</StillRunning>}
      {view.kind === 'doubt' && (
        <>
          <p className="pages__note">{view.text}</p>
          <blockquote className="post-text">{view.post.summary}</blockquote>
          <CheckButton address={`/api/sites/${siteId}/posts/verification`} label="Vérifier sur Google" busy="Lecture de Google…" />
        </>
      )}
      {view.kind === 'ready' && (
        <>
          <p className="pages__note">{subjectLabel(view.post.angle)}. {view.note}</p>
          {view.problem && <Notice inline tone="warning" title="Il n’est pas parti" body={view.problem} />}
          <PostEditor key={view.post.id} address={`/api/sites/${siteId}/posts/${view.post.id}`} text={view.post.summary} link={view.post.cta_url ?? ''} linkLabel={linkLabel(view.post.cta_url ?? '')} business={profile.business_name} />
        </>
      )}
    </section>
  )
}

const TITLES = { none: 'Aucun post en attente', sending: 'Un post est en route', doubt: 'Un post est à vérifier', ready: 'Le prochain post' } as const

function PastPosts({ posts }: { posts: readonly Post[] }) {
  const past = pastPosts(posts)
  if (past.length === 0) return null
  return (
    <section className="pages" aria-labelledby="posts-en-ligne">
      <h3 id="posts-en-ligne" className="pages__title">En ligne</h3>
      <ul className="panel page-rows">
        {past.map(({ id, badge, title, text, day, link }) => (
          <li key={id} className="page-row">
            <details>
              <summary className="page-row__line post-line">
                <span className={`${TONE_BADGE[badge.tone]} page-row__badge`}>{badge.label}</span>
                <div className="page-row__main">
                  <h4 className="page-row__title">{title}</h4>
                  <p className="page-row__text post-line__text">{text}</p>
                </div>
                <span className="meta post-line__day">{day ? formatDayLong(day) : ''}</span>
              </summary>
              <div className="page-panel">
                <blockquote className="post-text">{text}</blockquote>
                {link && <p className="page-panel__text">« En savoir plus » mène à <a href={link} target="_blank" rel="noopener noreferrer" className="page-panel__path">{linkLabel(link)}</a>.</p>}
              </div>
            </details>
          </li>
        ))}
      </ul>
    </section>
  )
}
