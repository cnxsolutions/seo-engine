import { Button, formatDayLong, formatMetric } from '@/components/ui'
import { readGbpReviewSummary } from '../gbp-stats'

/** The reviews of the Google profile; nothing without one, « Pages » offers to link it. */
export async function GoogleReviews({ siteId }: { siteId: string }) {
  const profile = await readGbpReviewSummary(siteId)
  if (!profile) return null
  const { businessName, averageRating, sampleSize, syncedAt } = profile
  const read = syncedAt ? ` Fiche lue le ${formatDayLong(syncedAt)}.` : ''
  return (
    <section id="avis" className="panel profile-card results-reviews" aria-labelledby="avis-google">
      <div>
        <h3 id="avis-google" className="pages__title">Avis Google</h3>
        <p className="pages__note">
          {businessName ?? 'La fiche de ce site'} :{' '}
          {/* The last fifty reviews, not the public rating of the profile. */}
          {sampleSize > 0 ? `${formatMetric(averageRating, 'decimal', { decimals: 1 })} sur 5, d’après ${sampleSize > 1 ? `les ${sampleSize} derniers avis lus` : 'le seul avis lu'}.` : 'aucun avis lu.'}
          {read}
        </p>
      </div>
      <Button variant="secondary" href={`/sites/${siteId}/reglages#google`}>Voir la fiche</Button>
    </section>
  )
}
