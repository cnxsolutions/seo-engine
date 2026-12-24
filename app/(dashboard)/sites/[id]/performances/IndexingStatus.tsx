// ─────────────────────────────────────────────────────────────────────────────
// L'onglet « Indexation » — chaque page connue du site est-elle dans Google ?
//
// Demande du propriétaire (17/11/2026) : vérifier les pages de chaque site,
// voir si elles sont indexées, et renvoyer automatiquement celles qui ne le
// sont pas. Depuis le 05/12 (L10), le moteur clique aussi « Demander
// l'indexation » pour les pages jamais explorées (lib/indexing/request.ts) ;
// si la session Google s'arrête, le bandeau le dit et « Reprendre » relance. Le job de 5 h (lib/indexing/check.ts) inspecte les pages dues via
// l'API URL Inspection ; cet écran lit ce qu'il a enregistré (page_indexing)
// et dit, pour chaque page, qui doit agir : le moteur (sitemap renvoyé) ou le
// site (noindex, 404, canonique, contenu).
//
// Composant serveur : la lecture se fait avec la clé de service, rien ne
// traverse vers le client sauf le bouton « Vérifier maintenant ».
// ─────────────────────────────────────────────────────────────────────────────

import { ExternalLink, PlugZap, ScanSearch } from 'lucide-react'
import { TONE_BADGE } from '@/components/tone-badge'
import { EmptyState, Notice, SourceNote, TabNav, formatDayLong, shortenUrl } from '@/components/ui'
import { getGoogleConnection } from '@/lib/google/client'
import { describeIndexState, INDEX_GROUP_LABELS } from '@/lib/indexing/describe'
import { countIndexStates, lastInspectionAt, listIndexingPage, type PageIndexingRow } from '@/lib/indexing/store'
import { indexerFromEnv } from '@/lib/indexing/requester'
import { supabaseIndexRequestStore, type IndexRequestSession } from '@/lib/indexing/request-store'
import { INDEX_STATE_GROUPS, type IndexStateGroup } from '@/src/core/domain/indexing/status'
import { CheckIndexingButton } from './CheckIndexingButton'
import { ResumeIndexRequestsButton } from './ResumeIndexRequestsButton'
import './performances.css'

const PAGE_SIZE = 50

/** Tab order, and the order in which the first non-empty group is opened by default. */
const GROUP_ORDER: readonly IndexStateGroup[] = ['to_fix', 'not_indexed', 'unchecked', 'indexed']

export async function IndexingStatus({ siteId, group, page }: { siteId: string; group?: string; page: number }) {
  const connection = await getGoogleConnection(siteId).catch(() => null)
  if (!connection) {
    return (
      <EmptyState
        variant="not-connected"
        icon={PlugZap}
        title="Google n’est pas connecté pour ce site"
        description="La vérification de l’indexation passe par Search Console : connecter le compte Google du site, puis choisir sa propriété."
        action={{ label: 'Connecter Google', href: `/sites/${siteId}/reglages` }}
      />
    )
  }
  if (!connection.gsc_site_url) {
    return (
      <EmptyState
        variant="not-connected"
        icon={PlugZap}
        title="Aucune propriété Search Console choisie"
        description="Google est connecté, mais le moteur ne sait pas quelle propriété Search Console interroger pour ce site."
        action={{ label: 'Choisir la propriété', href: `/sites/${siteId}/google/select` }}
      />
    )
  }

  const summary = await Promise.all([countIndexStates(siteId), lastInspectionAt(siteId)]).catch(logUnreadable)
  if (!summary) return <Unreadable />
  const [counts, lastCheck] = summary
  const requestsOn = indexerFromEnv() !== null
  const session = requestsOn ? await readRequestSession() : null

  const groupCount = (key: IndexStateGroup) => INDEX_STATE_GROUPS[key].reduce((total, state) => total + counts[state], 0)
  const total = GROUP_ORDER.reduce((sum, key) => sum + groupCount(key), 0)

  const header = (
    <>
      <SourceNote
        source={`Search Console · Inspection de l’URL (${connection.gsc_site_url})`}
        period={lastCheck ? `dernière vérification le ${formatDayLong(lastCheck)}` : 'aucune vérification encore'}
        note={<>{total} page{total > 1 ? 's' : ''} suivie{total > 1 ? 's' : ''}</>}
      />
      <p className="meta indexing-lede">
        Chaque nuit à 5 h, le moteur inspecte les pages dues — une page non indexée à J+2, J+4, J+7 puis chaque semaine,
        une page indexée chaque mois. Pour une page que Google n’a pas encore explorée, le moteur renvoie le sitemap
        (et IndexNow pour Bing){requestsOn && <> et clique « Demander l’indexation » dans Search Console, trois pages
        par site et par jour au plus</>}. Les autres cas se corrigent sur le site.
      </p>
      {session && <SessionStopped session={session} />}
      <div className="indexing-check">
        <CheckIndexingButton siteId={siteId} />
      </div>
    </>
  )

  if (total === 0) {
    return (
      <div>
        {header}
        <EmptyState
          icon={ScanSearch}
          title="Aucune page vérifiée pour l’instant"
          description="La première vérification relève toutes les pages publiées par le moteur et celles trouvées en lisant le site, puis interroge Google sur chacune."
        />
      </div>
    )
  }

  const requested = GROUP_ORDER.find((key) => key === group)
  const active = requested ?? GROUP_ORDER.find((key) => groupCount(key) > 0) ?? 'indexed'
  const currentPage = Math.max(1, Math.floor(page))
  const listing = await listIndexingPage(siteId, INDEX_STATE_GROUPS[active], {
    offset: (currentPage - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  }).catch(logUnreadable)
  if (!listing) return <Unreadable />
  const { rows, total: groupTotal } = listing
  const lastPage = Math.max(1, Math.ceil(groupTotal / PAGE_SIZE))
  const hrefFor = (key: IndexStateGroup, p = 1) =>
    `/sites/${siteId}/performances?${new URLSearchParams({ vue: 'indexation', etat: key, ...(p > 1 ? { p: String(p) } : {}) }).toString()}`

  return (
    <div>
      {header}

      <TabNav
        items={GROUP_ORDER.map((key) => ({ id: key, label: INDEX_GROUP_LABELS[key], href: hrefFor(key), count: groupCount(key) }))}
        active={active}
        ariaLabel="État d’indexation"
      />

      {rows.length === 0 ? (
        <p className="meta indexing-none">Aucune page dans cet état.</p>
      ) : (
        <ul className="indexing-list">
          {rows.map((row) => <IndexRow key={row.id} row={row} />)}
        </ul>
      )}

      {lastPage > 1 && (
        <nav aria-label="Pages de résultats" className="meta indexing-pager">
          {currentPage > 1 && <a href={hrefFor(active, currentPage - 1)}>← Précédentes</a>}
          <span>Page {currentPage} sur {lastPage}</span>
          {currentPage < lastPage && <a href={hrefFor(active, currentPage + 1)}>Suivantes →</a>}
        </nav>
      )}
    </div>
  )
}

/** The Google session of the indexer, or null when it cannot be read: the screen then simply says nothing of it. */
async function readRequestSession(): Promise<IndexRequestSession | null> {
  return supabaseIndexRequestStore.session().catch((error: unknown) => {
    console.warn('[indexing] session de demande illisible (migration 029 appliquée ?) :', error instanceof Error ? error.message : error)
    return null
  })
}

const SESSION_STOPPED_TITLES: Record<Exclude<IndexRequestSession['status'], 'ok'>, string> = {
  login_required: 'Demandes d’indexation arrêtées : la session Google est à reconnecter',
  challenge: 'Demandes d’indexation arrêtées : Google a demandé une vérification de sécurité',
}

/** The session is global: the same banner on every site, since no site gets a request any more. Nothing while it runs. */
function SessionStopped({ session }: { session: IndexRequestSession }) {
  if (session.status === 'ok') return null
  return (
    <Notice tone="critical" title={SESSION_STOPPED_TITLES[session.status]}>
      <p className="notice__body">
        Depuis le {formatDayLong(session.changed_at)}, plus aucune demande ne part, sur aucun site : le compte Google en
        jeu est le compte principal, le moteur ne réessaie jamais seul.
        {session.status === 'challenge' && session.detail && <> Google a affiché : « {session.detail} ».</>}
      </p>
      <p className="notice__body">
        Se reconnecter au compte Google sur le serveur (docs/deploiement.md, § 8.2), puis reprendre.
      </p>
      <ResumeIndexRequestsButton />
    </Notice>
  )
}

/** The cause goes to the server log, never on screen: a table name means nothing to whoever reads it. */
function logUnreadable(error: unknown): null {
  console.warn('[indexing] page_indexing illisible (migration 020 appliquée ?) :', error instanceof Error ? error.message : error)
  return null
}

function Unreadable() {
  return (
    <EmptyState
      variant="error"
      title="L’état d’indexation est illisible"
      description="Les vérifications enregistrées n’ont pas pu être lues. Ce n’est pas une absence d’indexation : rien ne peut être conclu tant qu’elles ne sont pas lisibles."
    />
  )
}

function IndexRow({ row }: { row: PageIndexingRow }) {
  const description = describeIndexState(row)

  return (
    <li className="panel indexing-row">
      <div className="indexing-row__head">
        <a href={row.url} target="_blank" rel="noopener noreferrer" className="cell-strong indexing-row__link">
          {shortenUrl(row.url)}
          <ExternalLink size={12} aria-hidden="true" className="external-mark" />
        </a>
        <span className={`${TONE_BADGE[description.tone]} verdict-badge`}>{description.label}</span>
      </div>

      {row.coverage_state && (
        <p className="meta indexing-row__coverage">Google : « {row.coverage_state} »</p>
      )}

      <p className="indexing-row__advice">
        {description.advice}
      </p>

      <p className="meta indexing-row__facts">
        {row.generation_id && <span>Page du moteur</span>}
        {row.last_crawl_at && <span>Dernier passage de Google le {formatDayLong(row.last_crawl_at)}</span>}
        {row.inspected_at && <span>Vérifiée le {formatDayLong(row.inspected_at)}</span>}
        {row.state !== 'indexed' && <span>Prochaine vérification le {formatDayLong(row.next_check_at)}</span>}
        {row.last_resubmitted_at && <span>Sitemap renvoyé le {formatDayLong(row.last_resubmitted_at)}</span>}
        {row.index_requested_at && <span>Indexation demandée le {formatDayLong(row.index_requested_at)}</span>}
        {row.index_request_outcome === 'not_offered' && <span>Google ne propose pas de demander son indexation</span>}
        {row.index_request_outcome === 'failed' && row.next_index_request_at && (
          <span>Demande d’indexation en échec, nouvel essai le {formatDayLong(row.next_index_request_at)}</span>
        )}
        {row.inspection_link && (
          <a href={row.inspection_link} target="_blank" rel="noopener noreferrer">Ouvrir dans Search Console</a>
        )}
      </p>

      {row.last_error && (
        <p className="meta indexing-row__error" role="status">
          Dernier appel en échec : {row.last_error}
        </p>
      )}
    </li>
  )
}
