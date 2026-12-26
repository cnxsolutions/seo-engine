// ─────────────────────────────────────────────────────────────────────────────
// « Résultats » : qu'est-ce que ça rapporte, et que reprendre (U5,
// docs/cadrage-ux.md)
//
// Trois chiffres, puis un verdict et une action par page. Le détail s'ouvre
// d'ici : les recherches du site, toutes ses pages dans Google, ce que l'outil a
// écrit. L'ancien onglet « Performances » et ses cinq vues y mènent.
// ─────────────────────────────────────────────────────────────────────────────

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense, type ReactNode } from 'react'
import { getPerformanceMetrics, getProductionMetrics, listDashboardSites, resolvePeriod } from '@/app/api/dashboard/metrics'
import { DashboardFilters } from '@/app/(dashboard)/dashboard/DashboardFilters'
import { ProductionTab } from '@/app/(dashboard)/dashboard/ProductionTab'
import { EmptyState, Notice, formatDayLong, formatMetric } from '@/components/ui'
import { pagesHref } from '@/lib/pages/state'
import { readResultsFacts } from '@/lib/results/read'
import {
  countResults, EMPTY_RESULTS, FIGURES_DAYS, filterResults, knownPages, pageResults, readResultFilter, RESULT_FILTERS, resultsHref, resultsTitle,
  type ResultFilter, type ResultsFacts,
} from '@/lib/results/state'
import { PageFilters } from '../PageFilters'
import { Pager, pageOf, ROWS } from '../Pager'
import { loadSite } from '../site-data'
import { TabIntro } from '../TabIntro'
import { MapsDetail } from './MapsDetail'
import { ProfileCard } from './ProfileCard'
import { ProfileDetail } from './ProfileDetail'
import { loadSiteMaps, loadSiteProfile } from './profile-data'
import { ResultRow } from './ResultRow'
import { SearchFigures } from './SearchFigures'
import { SitePages } from './SitePages'
import { UnexpectedSearches } from './UnexpectedSearches'
import './results.css'

export const dynamic = 'force-dynamic'

export default async function ResultsTab({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  const text = (key: string) => (typeof query[key] === 'string' ? query[key] : undefined)
  const page = Math.max(1, Math.trunc(Number(text('page'))) || 1)
  const days = resolvePeriod(text('days'))

  switch (text('vue')) {
    case 'site':
      return (
        <Detail siteId={id} title="Les pages du site dans Google" text="Toutes celles que l’outil connaît, qu’il les ait écrites ou non.">
          <Suspense key={`${text('etat')} ${page}`} fallback={<Reading what="des pages" />}>
            <SitePages siteId={id} asked={text('etat')} page={page} />
          </Suspense>
        </Detail>
      )
    case 'recherches':
      return (
        <Detail siteId={id} title="Les recherches qui montrent le site" text="Ce que les gens tapent dans Google quand il leur montre une page du site." days={days}>
          <Suspense key={days} fallback={<Reading what="des recherches" />}>
            <Searches siteId={id} days={days} />
          </Suspense>
        </Detail>
      )
    case 'ecrites':
      return (
        <Detail siteId={id} title="Ce que l’outil a écrit" text="Pages écrites, refusées et publiées pour ce site." days={days}>
          <Suspense key={days} fallback={<Reading what="des pages écrites" />}>
            <Written siteId={id} days={days} />
          </Suspense>
        </Detail>
      )
    case 'fiche':
      return (
        <Detail siteId={id} title="La fiche Google" text="Ce que les clients en disent, et ce qu’ils y font.">
          <Suspense key={`${text('etat')} ${page}`} fallback={<Reading what="de la fiche" />}>
            <ProfileDetail siteId={id} asked={text('etat')} page={page} />
          </Suspense>
        </Detail>
      )
    case 'maps':
      return (
        <Detail siteId={id} title="Sa place sur Google Maps" text="À quel rang la fiche sort quand un client cherche ce qu’elle vend.">
          <Suspense fallback={<Reading what="des places" />}>
            <MapsDetail siteId={id} />
          </Suspense>
        </Detail>
      )
  }

  const filter = readResultFilter(text('etat'))
  // Read along with the results, and shown with them: a card with its own
  // Suspense inside theirs made React fail as it put both in place.
  void Promise.all([loadSiteProfile(id), loadSiteMaps(id)])
  return (
    <div className="results">
      <Suspense key={`${filter} ${page}`} fallback={<Reading what="des résultats" />}>
        <Results siteId={id} filter={filter} asked={page}>
          <ProfileCard siteId={id} />
        </Results>
      </Suspense>
      <More siteId={id} />
    </div>
  )
}

const Reading = ({ what }: { what: string }) => <p className="meta" role="status">Lecture {what}…</p>

/** A detail opened from the screen: its title, the way back, its period. */
function Detail({ siteId, title, text, days, children }: { siteId: string; title: string; text: string; days?: number; children: ReactNode }) {
  return (
    <>
      <TabIntro title={title} subtitle={<>{text} <Link href={resultsHref(siteId)} className="btn-link pages__link">Revenir aux résultats</Link></>} />
      {days && (
        <Suspense fallback={<div className="dashboard__filters-placeholder" />}>
          <DashboardFilters days={days} />
        </Suspense>
      )}
      {children}
    </>
  )
}

const Searches = async ({ siteId, days }: { siteId: string; days: number }) => (
  <SearchFigures siteId={siteId} metrics={await getPerformanceMetrics(siteId, days, await listDashboardSites())} />
)

const Written = async ({ siteId, days }: { siteId: string; days: number }) => (
  <ProductionTab metrics={await getProductionMetrics(siteId, days)} siteId={siteId} />
)

// ─── The screen ──────────────────────────────────────────────────────────────

/** `children`: what the Google profile brings, told with the figures of the site. */
async function Results({ siteId, filter, asked, children }: { siteId: string; filter: ResultFilter; asked: number; children: ReactNode }) {
  const site = await loadSite(siteId)
  if (!site) notFound()
  const now = new Date()
  const facts = await readResultsFacts(site, now).catch((error: unknown): ResultsFacts | null => {
    console.error('[résultats] lecture impossible :', error instanceof Error ? error.message : error)
    return null
  })
  if (!facts) {
    return (
      <>
        <EmptyState
          variant="error"
          title="Résultats illisibles"
          description="Les mesures de ce site n’ont pas pu être lues. Cela ne veut pas dire que personne ne le voit : réessayez dans un instant."
          action={{ label: 'Réessayer', href: resultsHref(siteId, { etat: filter === 'toutes' ? undefined : filter }) }}
        />
        {children}
      </>
    )
  }

  return (
    <>
      <div>
        <TabIntro
          title={resultsTitle(facts)}
          subtitle={facts.lastDataDate ? `Mesures de Google jusqu’au ${formatDayLong(facts.lastDataDate)} : il les donne avec deux à trois jours de retard.` : undefined}
        />
        <Connection siteId={siteId} facts={facts} />
      </div>
      {facts.lastDataDate && <Figures siteId={siteId} facts={facts} />}
      {children}
      {facts.lastDataDate && (
        <>
          <PagesToFollow siteId={siteId} facts={facts} now={now} filter={filter} asked={asked} />
          <UnexpectedSearches searches={facts.unexpected} />
        </>
      )}
    </>
  )
}

function Connection({ siteId, facts: { connection, lastDataDate } }: { siteId: string; facts: ResultsFacts }) {
  if (connection === 'none') {
    return (
      <Notice
        tone="warning"
        title="Google n’est pas relié à ce site"
        body={lastDataDate ? 'Les chiffres ci-dessous s’arrêtent au jour où il l’était.' : 'Sans lui, rien n’est mesuré. Ce n’est pas un site que personne ne voit.'}
        action={{ label: 'Relier Google', href: `/sites/${siteId}/reglages#google` }}
      />
    )
  }
  if (connection === 'no_property') {
    return (
      <Notice
        tone="warning"
        title="Le site reste à choisir dans Search Console"
        body="Google est relié, mais l’outil ne sait pas lequel de vos sites lire."
        action={{ label: 'Choisir le site', href: `/sites/${siteId}/google/select` }}
      />
    )
  }
  if (lastDataDate) return null
  return <Notice tone="info" title="Premiers chiffres attendus" body="Google est relié. Ses mesures arrivent quelques jours après, dès qu’il montre une page du site." />
}

function Figures({ siteId, facts: { totals, states } }: { siteId: string; facts: ResultsFacts }) {
  const { known, total, hint } = knownPages(states)
  const period = `${FIGURES_DAYS} derniers jours`
  return (
    <dl className="results-figures">
      <Figure value={formatMetric(totals.impressions)} label={`affichage${totals.impressions > 1 ? 's' : ''} dans Google`} hint={period} />
      <Figure value={formatMetric(totals.clicks)} label={`clic${totals.clicks > 1 ? 's' : ''}`} hint={period} />
      <Figure
        value={total > 0 ? `${formatMetric(known)} sur ${formatMetric(total)}` : '—'}
        label="pages du site connues de Google"
        hint={<>{hint}. <Link href={resultsHref(siteId, { vue: 'site' })} className="results-figure__link">Voir ces pages</Link></>}
      />
    </dl>
  )
}

const Figure = ({ value, label, hint }: { value: string; label: string; hint: ReactNode }) => (
  <div className="results-figure">
    <dt className="results-figure__label">{label}</dt>
    <dd className="results-figure__value">{value}</dd>
    <dd className="results-figure__hint">{hint}</dd>
  </div>
)

function PagesToFollow({ siteId, facts, now, filter, asked }: { siteId: string; facts: ResultsFacts; now: Date; filter: ResultFilter; asked: number }) {
  const all = pageResults(facts, now)
  const found = filterResults(all, filter)
  const page = pageOf(asked, found.length)
  const etat = filter === 'toutes' ? undefined : filter
  const { notVisible } = facts

  return (
    <section aria-labelledby="results-pages" className="pages">
      <div>
        <h3 id="results-pages" className="pages__title">Ce qu’il faut faire, page par page</h3>
        <p className="pages__note">Les pages écrites par l’outil depuis six mois, celles à reprendre en premier.</p>
      </div>
      {all.length > 0 && (
        <PageFilters
          label="Pages à montrer"
          filters={RESULT_FILTERS}
          active={filter}
          counts={countResults(all)}
          hrefOf={(id) => resultsHref(siteId, { etat: id === 'toutes' ? undefined : id })}
        />
      )}
      {found.length > 0 ? (
        <ul className="panel page-rows">
          {found.slice((page - 1) * ROWS, page * ROWS).map((result) => <ResultRow key={result.page.generationId} result={result} />)}
        </ul>
      ) : (
        <p className="panel pages__empty">
          <strong>{EMPTY_RESULTS[filter].title}</strong>
          {EMPTY_RESULTS[filter].body}
          {all.length === 0 && <Link href={pagesHref(siteId)} className="btn-link pages__link">Voir les pages</Link>}
        </p>
      )}
      <Pager page={page} total={found.length} hrefOf={(next) => resultsHref(siteId, { etat, page: next })} />
      {notVisible > 0 && (
        <p className="pages__note">
          {notVisible > 1 ? `${notVisible} pages envoyées au site n’y sont pas encore visibles : elles n’ont` : 'Une page envoyée au site n’y est pas encore visible : elle n’a'} donc pas de résultat.{' '}
          <Link href={pagesHref(siteId, { etat: 'prevues' })} className="btn-link pages__link">Voir pourquoi</Link>
        </p>
      )}
    </section>
  )
}

const DETAILS = [
  { vue: 'recherches', title: 'Les recherches qui montrent le site', text: 'Les plus proches de la première page, les pages vues sans clic, et jour par jour.' },
  { vue: 'site', title: 'Les pages du site dans Google', text: 'Celles qu’il connaît, celles à corriger, celles qu’il n’a pas encore lues.' },
  { vue: 'ecrites', title: 'Ce que l’outil a écrit', text: 'Pages écrites, refusées et publiées, avec le journal des derniers jours.' },
] as const

function More({ siteId }: { siteId: string }) {
  return (
    <section aria-labelledby="results-more" className="pages">
      <h3 id="results-more" className="pages__title">Voir le détail</h3>
      <ul className="panel page-rows">
        {DETAILS.map(({ vue, title, text }) => <Door key={vue} title={title} text={text} href={resultsHref(siteId, { vue })} gesture="Ouvrir" />)}
        <Suspense fallback={null}>
          <ProfileDoor siteId={siteId} />
        </Suspense>
      </ul>
    </section>
  )
}

/** Without a profile, the screen says once, and last, that it could show one. */
async function ProfileDoor({ siteId }: { siteId: string }) {
  if ((await loadSiteProfile(siteId)).state !== 'none') return null
  return <Door title="La fiche Google de l’établissement" text="Aucune n’est reliée : ses avis, ses vues et ses appels ne sont pas suivis." href={`/sites/${siteId}/reglages#fiche`} gesture="Relier" />
}

const Door = ({ title, text, href, gesture }: { title: string; text: string; href: string; gesture: string }) => (
  <li className="page-row results-door">
    <div>
      <h4 className="page-row__title">{title}</h4>
      <p className="page-row__text">{text}</p>
    </div>
    <Link href={href} className="btn-secondary page-row__action" aria-label={`${gesture} : ${title}`}>{gesture}</Link>
  </li>
)
