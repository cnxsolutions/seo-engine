// ─────────────────────────────────────────────────────────────────────────────
// Choosing which site to read in Search Console
//
// This is the step that makes synchronisation possible at all: a valid OAuth
// token says WHO we are, not WHICH property to query. Submitting this form
// therefore does two things — it records the choice, and it fires the first
// Search Console read (see app/api/google/select/route.ts).
//
// The business profile is not chosen here: it goes through the server's Chrome,
// from « Réglages » (reglages/GoogleProfile.tsx).
//
// Sous-page de l'onglet Réglages : le layout du site rend déjà son nom et la
// barre d'onglets (« Réglages » reste allumé ici), et le retour mène à la
// section Connexion Google de cet onglet.
// ─────────────────────────────────────────────────────────────────────────────

import { ArrowLeft, Search } from 'lucide-react'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { EmptyState } from '@/components/ui'
import { TabIntro } from '../../TabIntro'
import { getAuthenticatedClient, getGoogleConnection } from '@/lib/google/client'
import { listProperties, type GscProperty } from '@/lib/google/gsc'
import { createServiceClient } from '@/lib/supabase'
import '../../../sites.css'
import { rhythmLabel } from '@/lib/schedule/labels'
import { AGENDA } from '@/src/core/domain/schedule/agenda'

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

  const gscProperties = await safeList(() => listProperties(googleFetch))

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
        title="Le site à suivre dans Google"
        subtitle={`Ses affichages et ses clics sont ceux que l’outil montre pour ${site.name}.`}
      />

      <form action="/api/google/select" method="POST" className="google-select">
        <input type="hidden" name="site_id" value={id} />

        <section className="panel">
          <div className="panel__header">
            <div className="google-panel__title">
              <Search size={15} color="var(--accent)" />
              <h3 className="card-title">Affichages et clics</h3>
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
            Dès l’enregistrement, l’outil lit les 90 derniers jours : affichages, clics et places. Ensuite, {rhythmLabel(AGENDA.searchConsole)}.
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
}: {
  name: string
  value: string
  title: string
  detail?: string
  defaultChecked?: boolean
  recommended?: boolean
}) {
  return (
    <label className="card card--interactive radio-row">
      <input type="radio" name={name} value={value} defaultChecked={defaultChecked} className="choice-box" />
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

/** A listing failure must not take the page down: an empty list has its own message. */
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
