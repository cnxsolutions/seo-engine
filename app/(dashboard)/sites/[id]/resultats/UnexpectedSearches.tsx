import { formatMetric, shortenUrl } from '@/components/ui'
import { ordinal } from '@/lib/google/rank'
import type { UnexpectedQuery } from '@/lib/google/tracking'
import { fateLabel } from '@/lib/results/state'

/** What Google shows the pages for although none of them aimed at it: where the next subjects come from. */
export function UnexpectedSearches({ searches }: { searches: readonly UnexpectedQuery[] }) {
  if (searches.length === 0) return null
  return (
    <details className="panel results-fold">
      <summary>{searches.length > 1 ? `${searches.length} recherches inattendues` : 'Une recherche inattendue'}</summary>
      <p className="pages__note">Google montre vos pages pour ces recherches, sans qu’elles les aient visées. Celles qu’aucune page ne traite entrent dans la prochaine recherche de mots-clés.</p>
      <div className="scroll-x">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Recherche</th>
              <th scope="col" className="cell-num">Affichages</th>
              <th scope="col" className="cell-num">Meilleure place</th>
              <th scope="col">Page montrée</th>
              <th scope="col">Ce que l’outil en fait</th>
            </tr>
          </thead>
          <tbody>
            {searches.map((search) => (
              <tr key={search.query}>
                <th scope="row" className="cell-strong">{search.query}</th>
                <td className="cell-num">{formatMetric(search.impressions)}</td>
                <td className="cell-num">{ordinal(search.position)}</td>
                <td className="results-cell--wide">
                  {pageName(search.pages[0].pageUrl)}
                  {search.pages.length > 1 && ` et ${search.pages.length - 1} autre${search.pages.length > 2 ? 's' : ''}`}
                </td>
                <td className="results-cell--wide">{fateLabel(search, pageName)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

/** An address a sentence can carry: the root of the site has a name. */
function pageName(url: string): string {
  try {
    if (new URL(url).pathname.replace(/\/+$/, '') === '') return 'la page d’accueil'
  } catch {
    // Not an address: shown as it is.
  }
  return shortenUrl(url)
}
