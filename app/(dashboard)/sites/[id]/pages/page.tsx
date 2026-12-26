// ─────────────────────────────────────────────────────────────────────────────
// « Pages » : de la page prévue à la page en ligne (U4, docs/cadrage-ux.md)
//
// Une ligne par page, son état, un geste. Le calendrier est une autre vue de la
// même liste ; l'inventaire du site et les posts de la fiche Google s'ouvrent
// d'ici. Les anciens onglets « Calendrier » et « Publication » y mènent.
// ─────────────────────────────────────────────────────────────────────────────

import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { EmptyState } from '@/components/ui'
import { monthLabel, readMonth, shiftMonth } from '@/lib/pages/month'
import { readPagesFacts } from '@/lib/pages/read'
import { countPages, EMPTY_FILTERS, filterPages, PAGE_FILTERS, pagesHref, readFilter, sitePages, type PageFilter, type SitePage } from '@/lib/pages/state'
import { PageFilters } from '../PageFilters'
import { Pager, pageOf, ROWS } from '../Pager'
import { loadSite } from '../site-data'
import { TabIntro } from '../TabIntro'
import { MonthGrid } from './MonthGrid'
import { PagesList } from './PagesList'
import { PostsCard } from './PostsCard'
import { ProfilePosts } from './ProfilePosts'
import { SiteInventory } from './SiteInventory'
import './pages.css'

export const dynamic = 'force-dynamic'

type View = 'liste' | 'calendrier'

interface Asked {
  view: View
  filter: PageFilter
  /** `YYYY-MM`, for the calendar. */
  month: string | undefined
  /** From 1. */
  page: number
}

export default async function PagesTab({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  const text = (key: string) => (typeof query[key] === 'string' ? query[key] : undefined)
  const page = Math.max(1, Math.trunc(Number(text('page'))) || 1)

  if (text('vue') === 'fiche') {
    return (
      <>
        <TabIntro title="Les posts de la fiche Google" subtitle={<>Des nouvelles courtes, montrées à côté des avis. <BackToPages siteId={id} /></>} />
        <Suspense fallback={<Reading what="des posts" />}>
          <ProfilePosts siteId={id} />
        </Suspense>
      </>
    )
  }
  // `origin`: a filter of the former inventory, whose links still open it.
  if (text('vue') === 'site' || text('q') || text('origin')) {
    return (
      <>
        <TabIntro
          title="Les pages du site"
          subtitle={<>Ce que l’outil a trouvé sur le site : il n’écrit pas une page qui existe déjà. <BackToPages siteId={id} /></>}
        />
        <Suspense key={`${text('q')} ${page}`} fallback={<Reading />}>
          <SiteInventory siteId={id} search={text('q')?.trim() ?? ''} page={page} />
        </Suspense>
      </>
    )
  }

  const asked: Asked = { view: text('vue') === 'calendrier' ? 'calendrier' : 'liste', filter: readFilter(text('etat')), month: text('mois'), page }
  return (
    <>
      <TabIntro
        title="Les pages, de la prévue à la publiée"
        subtitle="D’abord ce qui attend votre accord, puis ce qui va s’écrire, puis ce qui est fait."
      />
      <Suspense key={JSON.stringify(asked)} fallback={<Reading />}>
        <Pages siteId={id} asked={asked} />
      </Suspense>
      <Suspense fallback={null}>
        <PostsCard siteId={id} />
      </Suspense>
    </>
  )
}

const Reading = ({ what = 'des pages' }: { what?: string }) => <p className="meta" role="status">Lecture {what}…</p>

const BackToPages = ({ siteId }: { siteId: string }) => (
  <Link href={pagesHref(siteId)} className="btn-link pages__link">Revenir aux pages écrites par l’outil</Link>
)

async function Pages({ siteId, asked: { view, filter, month: wanted, page: askedPage } }: { siteId: string; asked: Asked }) {
  const site = await loadSite(siteId)
  if (!site) notFound()
  const now = new Date()
  const facts = await readPagesFacts(site).catch((error: unknown) => {
    console.error('[pages] lecture impossible :', error instanceof Error ? error.message : error)
    return null
  })
  if (!facts) {
    return (
      <EmptyState
        variant="error"
        title="Pages illisibles"
        description="Les pages de ce site n’ont pas pu être lues. Rien n’a été modifié : réessayez dans un instant."
        action={{ label: 'Réessayer', href: pagesHref(siteId, { etat: filter === 'toutes' ? undefined : filter }) }}
      />
    )
  }

  const all = sitePages(facts, now)
  const counts = countPages(all)
  const found = filterPages(all, filter)
  const etat = filter === 'toutes' ? undefined : filter
  const calendar = view === 'calendrier'
  const month = readMonth(wanted, now)
  const shownPage = pageOf(askedPage, found.length)
  const shown = calendar ? inMonth(found, month) : found.slice((shownPage - 1) * ROWS, shownPage * ROWS)
  const hrefOf = (query: Record<string, string | number | undefined>) =>
    pagesHref(siteId, { vue: calendar ? 'calendrier' : undefined, etat, mois: calendar ? wanted : undefined, ...query })

  return (
    <section aria-label="Pages du site" className="pages">
      <div className="pages__bar">
        <PageFilters label="Pages à montrer" filters={PAGE_FILTERS} active={filter} counts={counts} hrefOf={(id) => hrefOf({ etat: id === 'toutes' ? undefined : id })} />
        <Link href={calendar ? pagesHref(siteId, { etat }) : pagesHref(siteId, { vue: 'calendrier', etat })} className="btn-link pages__link">
          {calendar ? 'Voir en liste' : 'Voir en calendrier'}
        </Link>
      </div>

      {calendar && (
        <>
          <div className="pages__month">
            <h3 className="pages__title">{monthLabel(month)}</h3>
            <span className="pages__links">
              <Link href={hrefOf({ mois: shiftMonth(month, -1) })} className="btn-secondary btn-sm">Mois précédent</Link>
              <Link href={hrefOf({ mois: shiftMonth(month, 1) })} className="btn-secondary btn-sm">Mois suivant</Link>
            </span>
          </div>
          <MonthGrid month={month} pages={shown} now={now} />
        </>
      )}

      {shown.length > 0 ? (
        <PagesList siteId={siteId} pages={shown} now={now.toISOString()} />
      ) : (
        <p className="panel pages__empty">
          <strong>{calendar ? 'Aucune page ce mois-ci' : EMPTY_FILTERS[filter].title}</strong>
          {calendar ? 'Regardez un autre mois, ou revenez à la liste.' : EMPTY_FILTERS[filter].body}
          {!calendar && (filter === 'toutes' || filter === 'prevues') && <Link href={`/sites/${siteId}/sujets`} className="btn-link pages__link">Voir les sujets</Link>}
        </p>
      )}

      {calendar ? <Undated pages={found} /> : <Pager page={shownPage} total={found.length} hrefOf={(page) => hrefOf({ page })} />}
      {filter === 'en-ligne' && !calendar && (
        <p className="pages__note">
          Cette liste ne montre que les pages écrites par l’outil. <Link href={pagesHref(siteId, { vue: 'site' })} className="btn-link pages__link">Voir toutes les pages du site</Link>
        </p>
      )}
    </section>
  )
}

const inMonth = (pages: readonly SitePage[], month: string) =>
  pages.filter(({ day }) => day?.startsWith(month)).sort((a, b) => (a.day ?? '').localeCompare(b.day ?? ''))

/** A paused campaign has pages without a day: the calendar says they exist. */
function Undated({ pages }: { pages: readonly SitePage[] }) {
  const count = pages.filter(({ day }) => !day).length
  if (count === 0) return null
  return <p className="pages__note">{count > 1 ? `${count} pages attendent` : '1 page attend'} la reprise d’une campagne en pause pour avoir une date : {count > 1 ? 'elles sont' : 'elle est'} dans la liste.</p>
}
