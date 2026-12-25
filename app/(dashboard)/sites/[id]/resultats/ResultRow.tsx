// ─────────────────────────────────────────────────────────────────────────────
// Une page, son verdict, une action. Ouverte : les chiffres qui le disent
//
// Aucun geste ici, donc aucun code envoyé au navigateur : la ligne s'ouvre
// d'elle-même (<details>).
// ─────────────────────────────────────────────────────────────────────────────

import { TONE_BADGE } from '@/components/tone-badge'
import { formatDayLong, formatMetric, shortenUrl } from '@/components/ui'
import type { QueryKind } from '@/lib/google/query-match'
import { ordinal } from '@/lib/google/rank'
import type { TrackedPage } from '@/lib/google/tracking'
import type { PageResult } from '@/lib/results/state'

export function ResultRow({ result }: { result: PageResult }) {
  const { page, group, sentence, action } = result
  const { label, tone } = page.interpretation
  return (
    <li className="page-row">
      <details>
        <summary className="page-row__line result-line">
          <span className={`${TONE_BADGE[tone]} page-row__badge`}>{label}</span>
          <div className="page-row__main">
            <h4 className="page-row__title">{page.title || shortenUrl(page.pageUrl)}</h4>
            <p className="page-row__text">{sentence}</p>
            <p className={`result-line__action${group === 'act' ? ' result-line__action--due' : ''}`}>
              {group === 'act' && <strong>À faire : </strong>}{action}
            </p>
          </div>
          <p className="result-line__figure">
            <span className="page-row__date">{formatMetric(page.impressions)}</span>
            <span className="page-row__weekday">affichage{page.impressions > 1 ? 's' : ''}</span>
          </p>
          <span className="btn-secondary page-row__action" aria-hidden="true">
            <span className="result-line__closed">Détails</span>
            <span className="result-line__open">Fermer</span>
          </span>
        </summary>
        <Panel result={result} />
      </details>
    </li>
  )
}

const KINDS: Readonly<Record<QueryKind, string>> = {
  target: 'Recherche visée',
  related: 'Proche du sujet',
  unexpected: 'Inattendue',
  brand: 'Nom du site',
}

function Panel({ result: { page, sentence, google } }: { result: PageResult }) {
  const { interpretation: { explanation, insights }, queries } = page
  // Google's own problem took the line: what the figures said before it is said here.
  const facts = explanation === sentence ? insights : [explanation, ...insights]
  return (
    <div className="page-panel">
      <p className="page-panel__text">
        En ligne depuis le {formatDayLong(page.publishedAt)}
        {page.focusKeyword && <>, pour la recherche « {page.focusKeyword} »</>}
        {page.firstImpressionOn && <>. Montrée la première fois le {formatDayLong(page.firstImpressionOn)}</>}.
      </p>
      <Figures page={page} />
      {facts.length > 0 && <ul className="page-panel__list">{facts.map((fact) => <li key={fact}>{fact}</li>)}</ul>}
      {queries.length > 0 && <Searches queries={queries} />}
      {google && (
        <p className="page-panel__text">
          <strong>{google.label}</strong>{google.facts.length > 0 && ` : ${google.facts.join(', ')}`}.
          {google.link && <> <a href={google.link} target="_blank" rel="noopener noreferrer" className="btn-link pages__link">Voir dans Search Console</a></>}
        </p>
      )}
      <p><a href={page.pageUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm">Ouvrir la page</a></p>
    </div>
  )
}

function Figures({ page: { impressions, clicks, position, targetPosition, focusKeyword } }: { page: TrackedPage }) {
  const figures = [
    { label: 'Affichages', value: formatMetric(impressions) },
    { label: 'Clics', value: formatMetric(clicks) },
    { label: 'Place moyenne', value: position === null ? '—' : ordinal(position) },
    ...(focusKeyword ? [{ label: 'Recherche visée', value: targetPosition === null ? 'jamais montrée' : ordinal(targetPosition) }] : []),
  ]
  return (
    <dl className="result-figures">
      {figures.map(({ label, value }) => (
        <div key={label}>
          <dt className="page-row__weekday">{label}</dt>
          <dd className="page-row__date">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const Searches = ({ queries }: { queries: TrackedPage['queries'] }) => (
  <details className="page-panel__fold">
    <summary>{queries.length > 1 ? `Les ${queries.length} recherches qui la montrent` : 'La recherche qui la montre'}</summary>
    <div className="scroll-x">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Recherche</th>
            <th scope="col">Rapport avec la page</th>
            <th scope="col" className="cell-num">Affichages</th>
            <th scope="col" className="cell-num">Clics</th>
            <th scope="col" className="cell-num">Place</th>
          </tr>
        </thead>
        <tbody>
          {queries.map(({ query, kind, impressions, clicks, position }) => (
            <tr key={query}>
              <th scope="row" className="cell-strong">{query}</th>
              <td>{KINDS[kind]}</td>
              <td className="cell-num">{formatMetric(impressions)}</td>
              <td className="cell-num">{formatMetric(clicks)}</td>
              <td className="cell-num">{ordinal(position)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </details>
)
