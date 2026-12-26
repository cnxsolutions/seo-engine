import { Button } from '@/components/ui'
import { profileCard } from '@/lib/gbp/state'
import { resultsHref } from '@/lib/results/state'
import { loadSiteProfile } from './profile-data'

/** What the Google profile brings: one sentence, three figures. Nothing without one: « Voir le détail » offers to link it. */
export async function ProfileCard({ siteId }: { siteId: string }) {
  const read = await loadSiteProfile(siteId)
  if (read.state === 'none') return null
  if (read.state !== 'read') {
    return (
      <section id="fiche" className="panel profile-card results-profile" aria-labelledby="fiche-google">
        <div>
          <h3 id="fiche-google" className="pages__title">Fiche Google</h3>
          <p className="pages__note">
            {read.state === 'unread' ? 'Reliée, mais pas encore lue : ses chiffres arrivent avec la première lecture.' : 'Ses chiffres n’ont pas pu être lus. Rechargez la page dans un instant.'}
          </p>
        </div>
        {read.state === 'unread' && <Button variant="secondary" href={`/sites/${siteId}/reglages#fiche`}>Voir les réglages</Button>}
      </section>
    )
  }

  const { sentence, figures, note } = profileCard(read.measure, read.reviews, new Date())
  return (
    <section id="fiche" className="panel profile-card results-profile" aria-labelledby="fiche-google">
      <div>
        <h3 id="fiche-google" className="pages__title">Fiche Google</h3>
        <p className="results-profile__sentence">{sentence}</p>
      </div>
      <Button variant="secondary" href={resultsHref(siteId, { vue: 'fiche' })} aria-label="Voir les avis et les chiffres de la fiche Google">Voir le détail</Button>
      <dl className="results-profile__figures">
        {figures.map(({ value, label, hint }) => (
          <div key={label} className="results-figure">
            <dt className="results-figure__label">{label}</dt>
            <dd className="results-figure__value">{value}</dd>
            <dd className="results-figure__hint">{hint}</dd>
          </div>
        ))}
      </dl>
      <p className="results-profile__note">{note}</p>
    </section>
  )
}
