// ─────────────────────────────────────────────────────────────────────────────
// Sa place sur Google Maps, mot-clé par mot-clé (F2, POS-3)
//
// Une ligne par mot-clé : sa place, ce que la semaine a changé, qui est devant.
// Ouverte, elle montre les semaines d'avant. Le choix des mots-clés est en bas,
// replié dès qu'il est fait.
// ─────────────────────────────────────────────────────────────────────────────

import { TONE_BADGE } from '@/components/tone-badge'
import { EmptyState, Notice, formatDayLong } from '@/components/ui'
import { ordinal } from '@/lib/google/rank'
import {
  areaOf, aroundLabel, keywordChoices, mapsTitle, measureNote, measureState, movementLabel, movementTone, placeBadge, type FollowedKeyword,
} from '@/lib/gbp/maps-state'
import { resultsHref } from '@/lib/results/state'
import { CheckButton } from '../reglages/CheckButton'
import { StillRunning } from '../StillRunning'
import { MapsKeywordsForm } from './MapsKeywordsForm'
import { loadSiteMaps } from './profile-data'
import '../../sites.css'

const SHOWN_WEEKS = 13

export async function MapsDetail({ siteId }: { siteId: string }) {
  const read = await loadSiteMaps(siteId)
  if (read.state === 'unreadable') {
    return <EmptyState variant="error" title="Places illisibles" description="Elles n’ont pas pu être lues. Cela ne veut pas dire que la fiche n’apparaît nulle part : réessayez dans un instant." action={{ label: 'Réessayer', href: resultsHref(siteId, { vue: 'maps' }) }} />
  }
  if (read.state === 'none') {
    return <EmptyState variant="not-connected" title="Aucune fiche n’est reliée à ce site" description="Choisissez-la dans les réglages : sa place sur Google Maps se suivra ensuite d’ici." action={{ label: 'Ouvrir les réglages', href: `/sites/${siteId}/reglages#fiche` }} />
  }

  const { profile, keywords, followed } = read
  const now = new Date()
  const measure = measureState(profile, now)
  const form = <MapsKeywordsForm key={keywords.map(({ id, tracked }) => `${id}${tracked}`).join()} siteId={siteId} groups={keywordChoices(keywords)} area={areaOf(profile) ?? ''} chosen={followed.length > 0} />
  const propose = (label: string) => <CheckButton address={`/api/sites/${siteId}/maps-keywords`} label={label} busy="Lecture du site…" />

  if (keywords.length === 0) {
    return (
      <section className="panel results-block" aria-labelledby="maps-mots">
        <h3 id="maps-mots" className="pages__title">Quels mots-clés suivre ?</h3>
        <p className="pages__note">L’outil relit le site et propose, pour chaque service, ce qu’un client tape dans Google Maps. Vous cochez, il mesure chaque semaine.</p>
        {propose('Proposer des mots-clés')}
      </section>
    )
  }

  if (followed.length === 0) {
    return (
      <section className="panel results-block" aria-labelledby="maps-mots">
        <h3 id="maps-mots" className="pages__title">Quels mots-clés suivre ?</h3>
        <p className="pages__note">Un par service est déjà coché. Changez ce que vous voulez : dix au plus.</p>
        {form}
      </section>
    )
  }

  return (
    <div className="results">
      <section aria-labelledby="maps-places" className="pages">
        <div className="pages__bar">
          <div>
            <h3 id="maps-places" className="pages__title">{mapsTitle(followed)}</h3>
            <p className="pages__note">{measureNote(profile, followed, now)}</p>
          </div>
          {measure.kind === 'running' ? <StillRunning>Mesure en cours, environ {measureLength(followed.length)}.</StillRunning> : <CheckButton address={`/api/sites/${siteId}/maps-positions`} label="Mesurer maintenant" busy="Lancement…" />}
        </div>
        {measure.kind === 'idle' && measure.problem && <Notice inline tone="warning" title="Mesure incomplète" body={measure.problem} />}
        <ul className="panel page-rows">{followed.map((keyword) => <PlaceRow key={keyword.id} followed={keyword} now={now} />)}</ul>
      </section>
      <details className="panel results-fold">
        <summary>Changer les mots-clés ou la ville</summary>
        {form}
        {propose('Proposer d’autres mots-clés')}
      </details>
    </div>
  )
}

/** Twenty-five seconds a keyword, seen on the server. */
function measureLength(keywords: number): string {
  const minutes = Math.ceil(keywords * 0.4)
  return minutes > 1 ? `${minutes} minutes` : 'une minute'
}

function PlaceRow({ followed: { keyword, service, track, history }, now }: { followed: FollowedKeyword; now: Date }) {
  const badge = placeBadge(track)
  const tone = movementTone(track.movement)
  return (
    <li className="page-row">
      <details>
        <summary className="page-row__line result-line place-line">
          <span className={`${TONE_BADGE[badge.tone]} page-row__badge`}>{badge.label}</span>
          <div className="page-row__main">
            <h4 className="page-row__title">{keyword}</h4>
            <p className="page-row__text">{aroundLabel(track, now)}</p>
          </div>
          <p className={`place-line__move${tone ? ` place-line__move--${tone}` : ''}`}>{movementLabel(track.movement)}</p>
          <span className="btn-secondary page-row__action" aria-hidden="true">
            <span className="result-line__closed">Semaines</span>
            <span className="result-line__open">Fermer</span>
          </span>
        </summary>
        <div className="page-panel">
          {service && <p className="page-panel__text">Suivi pour le service « {service} ».</p>}
          {history.length > 0 ? <Weeks history={history.slice(0, SHOWN_WEEKS)} /> : <p className="page-panel__text">Aucune mesure pour l’instant.</p>}
        </div>
      </details>
    </li>
  )
}

const Weeks = ({ history }: { history: FollowedKeyword['history'] }) => (
  <div className="scroll-x">
    <table className="data-table">
      <thead>
        <tr>
          <th scope="col">Jour</th>
          <th scope="col">Place</th>
          <th scope="col">En tête ce jour-là</th>
        </tr>
      </thead>
      <tbody>
        {history.map(({ measured_on: day, outcome, rank, results_read: read, leaders }) => (
          <tr key={day}>
            <th scope="row" className="cell-strong results-cell--band">{formatDayLong(day)}</th>
            <td className="results-cell--band">{outcome === 'unreadable' ? 'Pas lue' : rank === null ? `Absente des ${read}` : `${ordinal(rank)} sur ${read}`}</td>
            <td className="results-cell--wide">{leaders.join(', ') || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
)
