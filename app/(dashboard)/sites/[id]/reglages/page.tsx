// ─────────────────────────────────────────────────────────────────────────────
// The « Réglages » tab: everything a site is set up with, on one screen (U6)
// ─────────────────────────────────────────────────────────────────────────────
//
// In the order one comes for: Google (its routes come back here with their
// verdict in the address), its business profile, the site and its access, what the tool has read of
// it, how its pages are published, who may open the client space, and last the
// deletion. Each part that reads something slow is its own <Suspense>: Google
// not answering must not hold the form.
//
// `loadSite()` selects SITE_SAFE_COLUMNS, no secret among them, and the form
// receives a projection written by hand: the two JSON readings of a site stay
// on the server.

import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { Notice } from '@/components/ui'
import { gestureNotice } from '@/lib/google/connection-state'
import { DeleteSiteZone } from '../../DeleteSiteZone'
import { EditSiteForm, type EditableSite } from '../../EditSiteForm'
import { loadSite, type SiteRow } from '../site-data'
import { TabIntro } from '../TabIntro'
import { ClientAccess } from './ClientAccess'
import { GoogleConnection } from './GoogleConnection'
import { GoogleProfile } from './GoogleProfile'
import { Publishing } from './Publishing'
import { SettingsSection } from './SettingsRow'
import { SiteReading } from './SiteReading'
import '../../sites.css'

export const dynamic = 'force-dynamic'

export default async function SiteSettingsPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  const site = await loadSite(id)
  if (!site) notFound()
  const notice = gestureNotice(query)

  return (
    <div className="settings">
      <TabIntro title="Réglages du site" subtitle="Ses chiffres Google, ses accès, la façon d’y publier, et qui peut ouvrir l’espace client." />

      <SettingsSection id="google" title="Google">
        {notice && <Notice {...notice} />}
        <Suspense fallback={<Reading what="de l’état de Google" />}><GoogleConnection siteId={site.id} /></Suspense>
      </SettingsSection>

      <SettingsSection id="fiche" title="Fiche Google">
        <Suspense fallback={<Reading what="de la fiche" />}><GoogleProfile site={{ id: site.id, name: site.name, url: site.url }} /></Suspense>
      </SettingsSection>

      <SettingsSection id="site" title="Le site et ses accès">
        <EditSiteForm site={editable(site)} />
      </SettingsSection>

      <SettingsSection id="analyse" title="Lecture du site">
        <Suspense fallback={<Reading what="des pages connues" />}><SiteReading siteId={site.id} /></Suspense>
      </SettingsSection>

      <SettingsSection id="modele" title="Publication">
        <Publishing site={site} />
      </SettingsSection>

      <SettingsSection id="acces-client" title="Accès client">
        <Suspense fallback={<Reading what="des accès" />}><ClientAccess siteId={site.id} /></Suspense>
      </SettingsSection>

      <SettingsSection id="suppression" title="Supprimer le site">
        <DeleteSiteZone siteId={site.id} siteName={site.name} />
      </SettingsSection>
    </div>
  )
}

const editable = (site: SiteRow): EditableSite => ({
  id: site.id,
  name: site.name,
  type: site.type,
  url: site.url,
  is_active: site.is_active,
  wp_username: site.wp_username ?? '',
  wp_page_template: site.wp_page_template ?? '',
  github_repo: site.github_repo ?? '',
  github_branch: site.github_branch ?? '',
  // As in the creation form: on, unless the row says otherwise.
  auto_promote: site.auto_promote ?? true,
  secret_on_file: site.has_credentials === true,
})

const Reading = ({ what }: { what: string }) => <p className="meta" role="status">Lecture {what}…</p>
