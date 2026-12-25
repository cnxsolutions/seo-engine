// ─────────────────────────────────────────────────────────────────────────────
// Choosing what to read from Google (its site in Search Console, its profile)
//
// This is the step that makes synchronisation possible at all: a valid OAuth
// token says WHO we are, not WHICH property to query. Submitting this form
// therefore does two things — it records the choice, and it fires the first
// Search Console read (see app/api/google/select/route.ts).
//
// The Business Profile half is allowed to be unavailable. On a recent Google
// Cloud project those APIs start with a quota of zero and answer 429 to every
// call; the page says so, in words, instead of showing an empty list that reads
// as "you own no business listing".
//
// Sous-page de l'onglet Réglages : le layout du site rend déjà son nom et la
// barre d'onglets (« Réglages » reste allumé ici), et le retour mène à la
// section Connexion Google de cet onglet.
// ─────────────────────────────────────────────────────────────────────────────

import { ArrowLeft, Search, Store } from 'lucide-react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { EmptyState, Notice } from '@/components/ui'
import { TabIntro } from '../../TabIntro'
import { getAuthenticatedClient, getGoogleConnection } from '@/lib/google/client'
import { PROFILE_NOT_OPENED, PROFILE_REQUEST } from '@/lib/google/connection-state'
import { listAllLocations, type GbpAccount, type GbpLocation } from '@/lib/google/gbp'
import { listProperties, type GscProperty } from '@/lib/google/gsc'
import { probeGbpAccess } from '@/lib/google/sync'
import { createServiceClient } from '@/lib/supabase'
import '../../../sites.css'

export const dynamic = 'force-dynamic'

export default async function GoogleSelectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  const { data: site } = await createServiceClient().from('sites').select('id, name, url').eq('id', id).maybeSingle()
  if (!site) notFound()

  const connection = await getGoogleConnection(id)
  // Reaching this page without a connection means the OAuth round-trip failed
  // silently; the status page is where that gets explained.
  if (!connection) redirect(`/sites/${id}/reglages`)

  // A refresh token Google has revoked makes this throw. Rendering a 500 there
  // would tell the operator nothing; the status page names the problem.
  const client = await loadGoogleClient(id)
  if (!client) {
    redirect(
      `/sites/${id}/reglages?error=${encodeURIComponent(
        'Google n’accepte plus ce compte : reconnectez-le.'
      )}`
    )
  }
  const googleFetch = client.fetch

  // Search Console first, and on its own: it is the half the product actually
  // depends on, and it must not be delayed or hidden by a Business Profile
  // failure that has nothing to do with it.
  const gscProperties = await safeList(() => listProperties(googleFetch))

  // Probing without the scope would report a 403 as if the API were down, when
  // the real answer is "this connection never asked for Business Profile".
  const hasGbpScope = (connection.scopes ?? []).some((scope) => scope.includes('business.manage'))
  const gbpProbe = hasGbpScope ? await probeGbpAccess(googleFetch) : null
  const gbpLocations = gbpProbe?.available ? await safeList(() => listAllLocations(googleFetch)) : []

  // Pre-checking the obvious answer removes the one click that stands between a
  // fresh connection and its first data. Computed once so two matching
  // properties cannot both come back checked.
  const preselectedGsc =
    connection.gsc_site_url ??
    gscProperties.find((property) => matchesSite(property.siteUrl, site.url))?.siteUrl ??
    (gscProperties.length === 1 ? gscProperties[0].siteUrl : null)

  return (
    <div>
      <Link href={`/sites/${id}/reglages#google`} className="btn-link google-select__back">
        <ArrowLeft size={12} aria-hidden="true" /> Retour aux réglages
      </Link>
      <TabIntro
        title="Ce que l’outil doit lire dans Google"
        subtitle={`Pour ${site.name} : le site à suivre, et la fiche de l’établissement s’il y en a une.`}
      />

      <form action="/api/google/select" method="POST" className="google-select">
        <input type="hidden" name="site_id" value={id} />

        <section className="panel">
          <div className="panel__header">
            <div className="google-panel__title">
              <Search size={15} color="var(--accent)" />
              <h3 className="card-title">Affichages et clics</h3>
              <span className="badge badge-info">Requis</span>
            </div>
          </div>

          <div className="panel__body">
            {gscProperties.length === 0 ? (
              <EmptyState
                bare
                variant="no-results"
                title="Ce compte n’a accès à aucun site"
                description="Donnez-lui l’accès à ce site dans Search Console, ou reliez le compte qui l’a déjà."
                action={{ label: 'Relier un autre compte', href: `/api/google/auth?site_id=${id}` }}
              />
            ) : (
              <div className="google-choices">
                {gscProperties.map((property: GscProperty) => (
                  <RadioRow
                    key={property.siteUrl}
                    name="gsc_site"
                    value={property.siteUrl}
                    defaultChecked={property.siteUrl === preselectedGsc}
                    title={property.siteUrl}
                    detail={permissionLabel(property.permissionLevel)}
                    recommended={matchesSite(property.siteUrl, site.url)}
                  />
                ))}
              </div>
            )}
          </div>

          <div className="panel__footer">
            Dès l’enregistrement, l’outil lit les 90 derniers jours : affichages, clics et places. Ensuite, chaque nuit.
          </div>
        </section>

        <section className="panel">
          <div className="panel__header">
            <div className="google-panel__title">
              <Store size={15} color="var(--ink-secondary)" />
              <h3 className="card-title">Fiche de l’établissement</h3>
              <span className="badge badge-muted">Facultatif</span>
            </div>
          </div>

          <div className="panel__body">
            {!hasGbpScope ? (
              <p className="meta">
                Le compte a été relié sans donner accès à ses fiches. Reconnectez-le depuis les réglages pour en choisir une.
              </p>
            ) : gbpProbe && !gbpProbe.available ? (
              <Notice
                inline
                tone="warning"
                title={gbpProbe.status === 'quota_exhausted' ? 'Pas encore ouverte' : 'Injoignable'}
                body={gbpProbe.status === 'quota_exhausted' ? PROFILE_NOT_OPENED : gbpProbe.message}
              >
                {gbpProbe.status === 'quota_exhausted' && (
                  <a href={PROFILE_REQUEST} target="_blank" rel="noreferrer" className="btn-link">Faire la demande à Google</a>
                )}
              </Notice>
            ) : gbpLocations.length === 0 ? (
              <p className="meta">
                Ce compte ne gère aucune fiche. Il doit en être propriétaire ou administrateur ; le site peut s’en passer.
              </p>
            ) : (
              <div className="google-choices">
                {gbpLocations.map(({ account, location }: { account: GbpAccount; location: GbpLocation }) => {
                  const locationId = location.name.split('/')[3]
                  const accountId = account.name.split('/')[1]
                  return (
                    <RadioRow
                      key={location.name}
                      name="gbp_location"
                      value={locationId}
                      defaultChecked={connection.gbp_location_id === locationId}
                      title={location.title}
                      detail={[location.websiteUri, `via ${account.accountName}`].filter(Boolean).join(' · ')}
                    >
                      <input type="hidden" name={`gbp_account_${locationId}`} value={accountId} />
                    </RadioRow>
                  )
                })}
              </div>
            )}
          </div>

          <div className="panel__footer">
            L’outil y publie des posts et lit ses avis et ses horaires. Les pages se publient aussi sans elle.
          </div>
        </section>

        <div className="google-select__submit">
          <button type="submit" className="btn-primary">Enregistrer</button>
        </div>
      </form>
    </div>
  )
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

function RadioRow({
  name,
  value,
  title,
  detail,
  defaultChecked,
  recommended,
  children,
}: {
  name: string
  value: string
  title: string
  detail?: string
  defaultChecked?: boolean
  recommended?: boolean
  children?: ReactNode
}) {
  return (
    <label className="card card--interactive radio-row">
      <input type="radio" name={name} value={value} defaultChecked={defaultChecked} className="choice-box" />
      {children}
      <span className="radio-row__text">
        <span className="radio-row__head">
          <strong className="radio-row__title">{title}</strong>
          {recommended && <span className="badge badge-success">C’est ce site</span>}
        </span>
        {detail && <span className="meta radio-row__detail">{detail}</span>}
      </span>
    </label>
  )
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Search Console's permission levels, as the operator reads them. An unknown level is shown as Google sent it. */
const PERMISSION_LABELS: Record<string, string> = {
  siteOwner: 'Accès propriétaire',
  siteFullUser: 'Accès complet',
  siteRestrictedUser: 'Accès restreint',
  siteUnverifiedUser: 'Accès non vérifié',
}

function permissionLabel(level: string): string {
  return PERMISSION_LABELS[level] ?? `Accès ${level}`
}

async function loadGoogleClient(siteId: string) {
  try {
    return await getAuthenticatedClient(siteId)
  } catch (err) {
    console.error('[ERROR] [google-select] Jeton Google inutilisable', {
      siteId,
      reason: err instanceof Error ? err.message : String(err),
    })
    return null
  }
}

/**
 * A listing failure must not take the whole page down: the other half of the
 * form is still usable, and an empty list already has a dedicated message.
 */
async function safeList<T>(read: () => Promise<T[]>): Promise<T[]> {
  try {
    return await read()
  } catch (err) {
    console.error('[WARN] [google-select] Listing Google impossible', err instanceof Error ? err.message : err)
    return []
  }
}

/** Highlights the property that matches the site's own domain — the usual right answer. */
function matchesSite(propertyUrl: string, siteUrl: string): boolean {
  const host = (value: string) =>
    value
      .replace(/^sc-domain:/, '')
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/\/.*$/, '')
      .toLowerCase()

  return host(propertyUrl) === host(siteUrl)
}
