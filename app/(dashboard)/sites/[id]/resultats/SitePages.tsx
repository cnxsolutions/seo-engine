// ─────────────────────────────────────────────────────────────────────────────
// Toutes les pages du site dans Google : les connaît-il, et sinon, qui doit agir
//
// Deux sortes d'attente, jamais confondues : ce que l'outil fait seul (vérifier
// chaque nuit, signaler à Google une page qu'il n'a pas lue) et ce que personne
// ne corrigera à la place du propriétaire (une page interdite à Google, une page
// introuvable, une page lue et pas retenue).
//
// « Illisible » n'est jamais « rien à signaler » : une table qui ne se lit pas
// s'affiche en erreur.
// ─────────────────────────────────────────────────────────────────────────────

import { EmptyState, Notice, formatDayLong, shortenUrl } from '@/components/ui'
import { TONE_BADGE } from '@/components/tone-badge'
import { getGoogleConnection } from '@/lib/google/client'
import { describeIndexState, INDEX_GROUP_LABELS } from '@/lib/indexing/describe'
import { supabaseIndexRequestStore, type IndexRequestSession } from '@/lib/indexing/request-store'
import { indexerFromEnv } from '@/lib/indexing/requester'
import { countIndexStates, listIndexingPage, type PageIndexingRow } from '@/lib/indexing/store'
import { countGroup, googleFacts, resultsHref } from '@/lib/results/state'
import { INDEX_STATE_GROUPS, type IndexStateGroup } from '@/src/core/domain/indexing/status'
import { PageFilters } from '../PageFilters'
import { Pager, pageOf, ROWS } from '../Pager'
import { CheckIndexingButton } from './CheckIndexingButton'
import { ResumeIndexRequestsButton } from './ResumeIndexRequestsButton'
import { rhythmLabel } from '@/lib/schedule/labels'
import { AGENDA } from '@/src/core/domain/schedule/agenda'

/** In the order they are read, and the first that holds a page is the one opened. */
const FILTERS = [
  { id: 'a-corriger', group: 'to_fix' },
  { id: 'pas-dans-google', group: 'not_indexed' },
  { id: 'a-verifier', group: 'unchecked' },
  { id: 'dans-google', group: 'indexed' },
].map(({ id, group }) => ({ id, group: group as IndexStateGroup, label: INDEX_GROUP_LABELS[group as IndexStateGroup] }))

export async function SitePages({ siteId, asked, page: wanted }: { siteId: string; asked: string | undefined; page: number }) {
  const read = await readSitePages(siteId, asked, wanted).catch((error: unknown) => {
    console.error('[résultats] pages du site illisibles :', error instanceof Error ? error.message : error)
    return null
  })
  if (!read) {
    return (
      <EmptyState
        variant="error"
        title="Pages illisibles"
        description="Ce que Google sait des pages de ce site n’a pas pu être lu. Cela ne veut pas dire qu’il les ignore : réessayez dans un instant."
        action={{ label: 'Réessayer', href: resultsHref(siteId, { vue: 'site' }) }}
      />
    )
  }

  const { connected, session, counts, total, active, page, rows } = read
  if (!connected) {
    return (
      <EmptyState
        variant="not-connected"
        title="Google n’est pas relié à ce site"
        description="C’est Search Console qui dit quelles pages Google connaît. Reliez le compte Google du site, puis choisissez le site à lire."
        action={{ label: 'Relier Google', href: `/sites/${siteId}/reglages#google` }}
      />
    )
  }

  const now = new Date()
  return (
    <section aria-label="Pages du site dans Google" className="pages">
      {session && session.status !== 'ok' && <Stopped session={session} />}
      <div className="pages__bar">
        <p className="pages__note">
          L’outil vérifie les pages {rhythmLabel(AGENDA.indexCheck)} et signale à Google celles qu’il n’a pas encore lues{session ? `, ${rhythmLabel(AGENDA.indexRequests)}, une par passage` : ''}. Le reste se corrige sur le site.
        </p>
        <CheckIndexingButton siteId={siteId} />
      </div>
      {total === 0 ? (
        <p className="panel pages__empty">
          <strong>Aucune page vérifiée pour l’instant</strong>
          La première vérification relève les pages écrites par l’outil et celles trouvées en lisant le site, puis interroge Google sur chacune.
        </p>
      ) : (
        <>
          <PageFilters
            label="Pages à montrer"
            filters={FILTERS}
            active={active.id}
            counts={counts}
            hrefOf={(etat) => resultsHref(siteId, { vue: 'site', etat })}
          />
          {rows.length > 0
            ? <ul className="panel page-rows">{rows.map((row) => <SitePageRow key={row.id} row={row} now={now} />)}</ul>
            : <p className="panel pages__empty"><strong>Aucune page dans ce cas</strong></p>}
          <Pager page={page} total={counts[active.id]} hrefOf={(next) => resultsHref(siteId, { vue: 'site', etat: active.id, page: next })} />
        </>
      )}
    </section>
  )
}

async function readSitePages(siteId: string, asked: string | undefined, wanted: number) {
  const [connection, states, session] = await Promise.all([getGoogleConnection(siteId), countIndexStates(siteId), requestSession()])
  const counts = Object.fromEntries(FILTERS.map(({ id, group }) => [id, countGroup(states, group)])) as Record<string, number>
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0)
  const active = FILTERS.find(({ id }) => id === asked) ?? FILTERS.find(({ id }) => counts[id] > 0) ?? FILTERS[0]
  const page = pageOf(wanted, counts[active.id])
  const { rows } = await listIndexingPage(siteId, INDEX_STATE_GROUPS[active.group], { offset: (page - 1) * ROWS, limit: ROWS })
  return { connected: Boolean(connection?.gsc_site_url), session, counts, total, active, page, rows }
}

/** Null when this server asks nothing of Google. */
const requestSession = async (): Promise<IndexRequestSession | null> => (indexerFromEnv() ? supabaseIndexRequestStore.session() : null)

function SitePageRow({ row, now }: { row: PageIndexingRow; now: Date }) {
  const { label, tone, problem, action } = describeIndexState(row, now)
  const { facts, link } = googleFacts(row, now)
  const details = [
    row.generation_id && 'écrite par l’outil',
    ...facts,
    row.state !== 'indexed' && `prochaine vérification le ${formatDayLong(row.next_check_at)}`,
  ].filter(Boolean).join(', ')
  return (
    <li className="page-row">
      <div className="page-row__line result-line result-line--site">
        <span className={`${TONE_BADGE[tone]} page-row__badge`}>{label}</span>
        <div className="page-row__main">
          <h3 className="page-row__title">{shortenUrl(row.url)}</h3>
          <p className="page-row__text">{problem}</p>
          <p className="result-line__action result-line__action--due">{action}</p>
          <p className="page-row__text result-line__facts">
            {details.charAt(0).toUpperCase() + details.slice(1)}
            {link && <>{details && ' · '}<a href={link} target="_blank" rel="noopener noreferrer" className="btn-link page-row__details">Voir dans Search Console</a></>}
          </p>
          {row.last_error && <p className="page-row__text">La dernière vérification n’a pas abouti, l’outil réessaie.</p>}
        </div>
        <a href={row.url} target="_blank" rel="noopener noreferrer" className="btn-secondary page-row__action">Ouvrir la page</a>
      </div>
    </li>
  )
}

/** One Google account for every site: the same notice on each, since none is announced any more. */
function Stopped({ session: { status, changed_at: since, detail } }: { session: IndexRequestSession }) {
  return (
    <Notice tone="critical" title={status === 'challenge' ? 'Google demande une vérification' : 'Google demande de se reconnecter'}>
      <p className="notice__body">
        Depuis le {formatDayLong(since)}, plus aucune page n’est signalée à Google, sur aucun site. C’est votre compte Google principal : l’outil ne réessaie jamais seul.
        {status === 'challenge' && detail && <> Google a affiché : « {detail} ».</>}
      </p>
      <p className="notice__body">Reconnectez-vous d’abord sur le serveur (docs/deploiement.md, § 8.2), puis reprenez ici.</p>
      <div className="results-resume"><ResumeIndexRequestsButton /></div>
    </Notice>
  )
}
