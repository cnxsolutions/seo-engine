import { Button } from '@/components/ui'
import { counted } from '@/lib/home/state'
import { pagesHref } from '@/lib/pages/state'
import { readGbpPostStats, readGbpReviewSummary } from '../gbp-stats'

/** The Google profile of the business: a door to its posts, or to its connection. */
export async function GoogleProfileCard({ siteId }: { siteId: string }) {
  const [profile, posts] = await Promise.all([readGbpReviewSummary(siteId), readGbpPostStats(siteId)])
  return (
    <section className="panel profile-card" aria-labelledby="fiche-google">
      <div>
        <h3 id="fiche-google" className="pages__title">Fiche Google</h3>
        <p className="pages__note">{profile ? describe(profile.businessName, posts) : 'Aucune fiche reliée à ce site. Une fois reliée, ses posts s’écrivent et se publient depuis ici.'}</p>
      </div>
      {profile
        ? <Button variant="secondary" href={pagesHref(siteId, { vue: 'fiche' })}>Voir les posts</Button>
        : <Button variant="secondary" href={`/sites/${siteId}/reglages#google`}>Relier une fiche</Button>}
    </section>
  )
}

function describe(name: string | null, posts: Awaited<ReturnType<typeof readGbpPostStats>>): string {
  const who = name ?? 'La fiche de ce site'
  if (!posts) return `${who} : ses posts n’ont pas pu être comptés.`
  const doubt = posts.uncertain > 0 ? `, ${counted(posts.uncertain, 'post')} à vérifier` : ''
  const waiting = posts.pending > 0 ? `, ${counted(posts.pending, 'post')} en préparation` : ''
  return posts.published + posts.pending + posts.uncertain === 0
    ? `${who} : aucun post écrit par l’outil.`
    : `${who} : ${counted(posts.published, 'post')} en ligne${waiting}${doubt}.`
}
