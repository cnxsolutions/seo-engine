import { Button } from '@/components/ui'
import { postsSentence } from '@/lib/gbp/posts-state'
import { pagesHref } from '@/lib/pages/state'
import { loadSitePosts } from './posts-data'

/** The posts of the Google profile, in one line: a door to them, or to its connection. */
export async function PostsCard({ siteId }: { siteId: string }) {
  const read = await loadSitePosts(siteId)
  const sentence =
    read.state === 'none' ? 'Aucune fiche n’est reliée à ce site. Une fois reliée, ses posts s’écrivent et se publient d’ici.'
    : read.state === 'unreadable' ? 'Ses posts n’ont pas pu être lus. Rechargez la page dans un instant.'
    : postsSentence(read.posts, new Date())
  return (
    <section className="panel profile-card" aria-labelledby="fiche-google">
      <div>
        <h3 id="fiche-google" className="pages__title">Posts de la fiche Google</h3>
        <p className="pages__note">{sentence}</p>
      </div>
      {read.state === 'none'
        ? <Button variant="secondary" href={`/sites/${siteId}/reglages#fiche`}>Relier une fiche</Button>
        : <Button variant="secondary" href={pagesHref(siteId, { vue: 'fiche' })}>Voir les posts</Button>}
    </section>
  )
}
