// ─────────────────────────────────────────────────────────────────────────────
// Les recherches qui montrent le site : celles à portée d'abord, puis le reste
//
// Tout le site, pas seulement les pages de l'outil. La première chose dite est
// la plus utile : les recherches où une page existe déjà, juste sous la première
// page de Google. La faire monter coûte moins cher que d'en écrire une autre.
// ─────────────────────────────────────────────────────────────────────────────

import type { ReactNode } from 'react'
import { LineChart } from '@/components/charts'
import { EmptyState, MagnitudeBar, StatTile, formatDay, formatDayLong, formatMetric, shortenUrl } from '@/components/ui'
import type { PerformanceMetrics, PositionBand } from '@/app/api/dashboard/metrics'
import { counted } from '@/lib/home/state'
import { ordinal } from '@/lib/google/rank'
import { resultsHref } from '@/lib/results/state'

/** Under it, a share of clicks says nothing. */
const MIN_AFFICHAGES_FOR_A_SHARE = 50

const share = (clicks: number, impressions: number) => formatMetric((clicks / Math.max(impressions, 1)) * 100, 'percent', { decimals: 1 })

export function SearchFigures({ metrics, siteId }: { metrics: PerformanceMetrics; siteId: string }) {
  if (metrics.availability !== 'ok') return <Unavailable metrics={metrics} siteId={siteId} />
  const { coverage, totals, striking, bands, zeroClickPages, perDay } = metrics
  const top = bands[0]

  return (
    <div className="results">
      <p className="pages__note">
        Mesures de Google du {formatDayLong(coverage.firstDate ?? '')} au {formatDayLong(coverage.lastDate ?? '')}. Il les donne avec deux à trois jours de retard : la fin de la courbe n’est pas une chute.
      </p>

      <div className="kpi-row">
        <StatTile label="Affichages" value={totals.impressions} hint="Vues dans Google" />
        <StatTile label="Clics" value={totals.clicks} hint="Visites du site" />
        <StatTile label="Part de clics" value={share(totals.clicks, totals.impressions)} hint="Sur cent affichages" />
        <StatTile label="Place moyenne" value={ordinal(totals.position)} hint="Toutes recherches" />
      </div>

      <Block
        title="Les recherches à portée"
        text={striking.total === 0
          ? `Aucune recherche ne montre le site entre la ${ordinal(striking.minPosition)} et la ${ordinal(striking.maxPosition)} place sur la période.`
          : `${counted(striking.total, 'recherche')} où le site est entre la ${ordinal(striking.minPosition)} et la ${ordinal(striking.maxPosition)} place : ${counted(striking.impressions, 'affichage')}, ${counted(striking.clicks, 'clic')}. Faire monter une page qui existe coûte moins cher que d’en écrire une.${
            top.impressions >= MIN_AFFICHAGES_FOR_A_SHARE ? ` Aux trois premières places, ce site reçoit ${share(top.clicks, top.impressions)} de clics.` : ''}`}
      >
        {striking.queries.length > 0 && (
          <Table heads={['Recherche', 'Page', 'Place', 'Affichages', 'Clics']} numbers={2}>
            {striking.queries.map(({ query, pageUrl, position, impressions, clicks }) => (
              <tr key={`${query} ${pageUrl}`}>
                <th scope="row" className="cell-strong">{query}</th>
                <td><PageLink url={pageUrl} /></td>
                <td className="cell-num">{ordinal(position)}</td>
                <td className="cell-num">{formatMetric(impressions)}</td>
                <td className="cell-num">{formatMetric(clicks)}</td>
              </tr>
            ))}
          </Table>
        )}
        {striking.total > striking.queries.length && <p className="pages__note">Les {striking.queries.length} plus vues sur {formatMetric(striking.total)}.</p>}
      </Block>

      <div className="dashboard-grid">
        <Block title="Vues, jamais cliquées" text={zeroClickPages.length === 0
          ? 'Toutes les pages assez montrées ont reçu au moins un clic.'
          : 'Des pages montrées dix fois ou plus, sans un clic : leur titre ne donne pas envie, ou leur place est trop loin.'}
        >
          {zeroClickPages.length > 0 && (
            <Table heads={['Page', 'Place', 'Affichages']} numbers={1}>
              {zeroClickPages.map(({ pageUrl, topQuery, position, impressions }) => (
                <tr key={pageUrl}>
                  <th scope="row">
                    <PageLink url={pageUrl} />
                    {topQuery && <span className="results-cell__note">surtout pour « {topQuery} »</span>}
                  </th>
                  <td className="cell-num">{ordinal(position)}</td>
                  <td className="cell-num">{formatMetric(impressions)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Block>
        <Bands bands={bands} />
      </div>

      <div className="dashboard-grid">
        <Block title="Affichages par jour">
          <LineChart series={[{ id: 'impressions', name: 'Affichages', slot: 1, points: perDay.map(({ date, impressions }) => ({ label: formatDay(date), value: impressions })) }]} area height={190} />
        </Block>
        <Block title="Clics par jour">
          <LineChart series={[{ id: 'clicks', name: 'Clics', slot: 2, points: perDay.map(({ date, clicks }) => ({ label: formatDay(date), value: clicks })) }]} area height={190} />
        </Block>
      </div>
    </div>
  )
}

function Bands({ bands }: { bands: readonly PositionBand[] }) {
  const max = Math.max(...bands.map(({ impressions }) => impressions), 1)
  return (
    <Block title="À quelle place le site apparaît">
      <Table heads={['Place', 'Affichages', 'Clics', 'Recherches']} numbers={1}>
        {bands.map(({ id, label, impressions, clicks, couples }) => (
          <tr key={id}>
            <th scope="row" className="cell-strong results-cell--band">{label}</th>
            <td>
              <span className="results-bar"><span className="num">{formatMetric(impressions)}</span><MagnitudeBar value={impressions} max={max} /></span>
            </td>
            <td className="cell-num">{formatMetric(clicks)}</td>
            <td className="cell-num">{formatMetric(couples)}</td>
          </tr>
        ))}
      </Table>
    </Block>
  )
}

const Block = ({ title, text, children }: { title: string; text?: string; children: ReactNode }) => (
  <section className="panel results-block">
    <h3 className="pages__title">{title}</h3>
    {text && <p className="pages__note">{text}</p>}
    {children}
  </section>
)

/** `numbers`: the first column that holds figures, aligned on the right from there. */
const Table = ({ heads, numbers, children }: { heads: readonly string[]; numbers: number; children: ReactNode }) => (
  <div className="scroll-x">
    <table className="data-table">
      <thead><tr>{heads.map((head, index) => <th key={head} scope="col" className={index >= numbers ? 'cell-num' : undefined}>{head}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  </div>
)

const PageLink = ({ url }: { url: string }) => (
  <a href={url} target="_blank" rel="noopener noreferrer" className="btn-link results-cell__page">{shortenUrl(url)}</a>
)

/** Four ways of having no figure, never a row of zeros: a zero is a measure. */
function Unavailable({ metrics: { availability }, siteId }: { metrics: PerformanceMetrics; siteId: string }) {
  switch (availability) {
    case 'no-property':
      return (
        <EmptyState
          variant="not-connected"
          title="Le site reste à choisir dans Search Console"
          description="Google est relié, mais l’outil ne sait pas lequel de vos sites lire."
          action={{ label: 'Choisir le site', href: `/sites/${siteId}/google/select` }}
        />
      )
    case 'connected-no-data':
      return <EmptyState variant="no-data" title="Premiers chiffres attendus" description="Google est relié. Ses mesures arrivent quelques jours après, dès qu’il montre une page du site." />
    case 'unreadable':
      return (
        <EmptyState
          variant="error"
          title="Recherches illisibles"
          description="Les mesures de ce site n’ont pas pu être lues. Aucun chiffre n’est montré plutôt que des zéros."
          action={{ label: 'Réessayer', href: resultsHref(siteId, { vue: 'recherches' }) }}
        />
      )
    default:
      return (
        <EmptyState
          variant="not-connected"
          title="Google n’est pas relié à ce site"
          description="Sans lui, rien n’est mesuré. Ce n’est pas un site que personne ne voit."
          action={{ label: 'Relier Google', href: `/sites/${siteId}/reglages#google` }}
        />
      )
  }
}
