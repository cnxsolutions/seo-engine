// ─────────────────────────────────────────────────────────────────────────────
// « Google » — the figures of the site, its business profile, the account (U6)
// ─────────────────────────────────────────────────────────────────────────────
//
// One line each: where it stands and what it changes (lib/google/connection-state.ts).
// The rest — what was read, from which day to which — is folded: it is only
// looked at when something is wrong. /api/google/sync, /select and /callback come
// back here with their verdict in the address.

import { Search, Store } from 'lucide-react'
import { Button, EmptyState, Notice, formatDayLong, formatMetric } from '@/components/ui'
import { getAuthenticatedClient } from '@/lib/google/client'
import { figuresLine, PROFILE_REQUEST, profileLine } from '@/lib/google/connection-state'
import { getGscCoverage, type GscCoverage } from '@/lib/google/performance'
import { getGoogleSyncState, probeGbpAccess, type GbpAccessProbe, type GoogleSyncState } from '@/lib/google/sync'
import { pagesHref } from '@/lib/pages/state'
import { readGbpPostStats } from '../gbp-stats'
import { DisconnectGoogleButton } from './DisconnectGoogleButton'
import { SettingsFacts, SettingsRow } from './SettingsRow'

export async function GoogleConnection({ siteId }: { siteId: string }) {
  const state = await getGoogleSyncState(siteId).catch((error: unknown) => {
    console.error('[reglages] Google :', error instanceof Error ? error.message : error)
    return null
  })
  if (!state) return <Notice tone="critical" title="Connexion Google illisible" body="Son état n’a pas pu être lu. Rechargez la page dans un instant." />

  const connect = `/api/google/auth?site_id=${siteId}`
  if (!state.connected) {
    return (
      <EmptyState
        variant="not-connected"
        title="Ce site n’est pas relié à Google"
        description="Sans Google, impossible de savoir ce que ses pages rapportent. Il faut un compte qui a accès à ce site dans Search Console."
        action={{ label: 'Relier Google', href: connect }}
      />
    )
  }

  const [coverage, posts, probe] = await Promise.all([getGscCoverage(siteId), readGbpPostStats(siteId), askWhetherProfilesAnswer(siteId, state)])
  const now = new Date()
  const figures = figuresLine(state, coverage, now)
  const profile = profileLine(state, probe, posts, now)
  const choose = `/sites/${siteId}/google/select`

  return (
    <div className="panel">
      <SettingsRow
        title="Affichages et clics"
        state={figures}
        actions={
          <>
            {state.gscProperty && <SyncButton siteId={siteId} scope="gsc" label="Mettre à jour" />}
            <Button variant={state.gscProperty ? 'ghost' : 'primary'} icon={Search} href={choose}>{state.gscProperty ? 'Changer de site' : 'Choisir le site'}</Button>
          </>
        }
      >
        {figures.text}
      </SettingsRow>

      <SettingsRow
        title="Fiche de l’établissement"
        state={profile}
        actions={
          state.gbpLocationId ? (
            <>
              <SyncButton siteId={siteId} scope="gbp" label="Relire la fiche" />
              <Button variant="ghost" icon={Store} href={pagesHref(siteId, { vue: 'fiche' })}>Voir les posts</Button>
            </>
          ) : profile.label === 'Pas encore ouverte' ? (
            <a href={PROFILE_REQUEST} target="_blank" rel="noreferrer" className="btn-secondary">Faire la demande à Google</a>
          ) : (
            <Button variant="secondary" icon={Store} href={choose}>Choisir la fiche</Button>
          )
        }
      >
        {profile.text}
      </SettingsRow>

      <SettingsRow
        title="Compte relié"
        actions={
          <>
            <Button variant="secondary" href={connect}>Reconnecter</Button>
            <DisconnectGoogleButton siteId={siteId} />
          </>
        }
      >
        {state.email ?? 'Adresse inconnue'}
      </SettingsRow>

      <details className="settings-fold">
        <summary>Détail de la dernière lecture</summary>
        <Reading state={state} coverage={coverage} />
      </details>
    </div>
  )
}

const SyncButton = ({ siteId, scope, label }: { siteId: string; scope: 'gsc' | 'gbp'; label: string }) => (
  <form action="/api/google/sync" method="POST">
    <input type="hidden" name="site_id" value={siteId} />
    <input type="hidden" name="scope" value={scope} />
    <Button type="submit" variant="secondary">{label}</Button>
  </form>
)

function Reading({ state: { gsc, gscProperty, scopes, historyAvailable }, coverage }: { state: GoogleSyncState; coverage: GscCoverage }) {
  const span = (from: string | null, to: string | null) => (from && to ? `du ${formatDayLong(from)} au ${formatDayLong(to)}` : null)
  const kept = coverage.readable ? [`${formatMetric(coverage.rowCount)} lignes`, span(coverage.firstDate, coverage.lastDate)].filter(Boolean).join(', ') : 'illisible'
  return (
    <>
      <SettingsFacts
        facts={[
          { label: 'Site suivi dans Search Console', value: gscProperty ?? 'aucun' },
          { label: 'Dernière lecture', value: span(gsc.rangeStart, gsc.rangeEnd) ?? (historyAvailable ? 'aucune' : 'non enregistrée : la base n’est pas à jour') },
          { label: 'Lignes reçues', value: formatMetric(gsc.rows ?? 0) },
          { label: 'Conservé en tout', value: kept },
          { label: 'Autorisations accordées', value: formatMetric(scopes.length) },
        ]}
      />
      {gsc.truncated && <Notice inline tone="warning" title="Lecture plafonnée" body="Google en sait davantage que ce qui a été lu : les chiffres affichés sont un minimum." />}
    </>
  )
}

/**
 * Without a profile and without any attempt on record, « none on this account »
 * and « Google does not answer for profiles » look the same and call for opposite
 * gestures: worth one call, on a screen nobody opens in a loop.
 */
async function askWhetherProfilesAnswer(siteId: string, { gbp, gbpLocationId, scopes }: GoogleSyncState): Promise<GbpAccessProbe | null> {
  if (gbp.status !== null || gbpLocationId || !scopes.some((scope) => scope.includes('business.manage'))) return null
  try {
    return await probeGbpAccess((await getAuthenticatedClient(siteId)).fetch)
  } catch (error) {
    console.error('[reglages] fiche Google :', error instanceof Error ? error.message : error)
    return null
  }
}
