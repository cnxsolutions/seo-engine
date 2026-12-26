// ─────────────────────────────────────────────────────────────────────────────
// « Fiche Google » — which profile is this site's, and when it was read (F1)
// ─────────────────────────────────────────────────────────────────────────────
//
// Nothing here depends on the Google account of the figures: the profiles are
// those of the server's Chrome (docs/cadrage-fiches-google.md). One line, its
// buttons, and the choice folded once it is made. Phrases: lib/gbp/state.ts.

import { Button, Notice } from '@/components/ui'
import { latestMeasure, listProfiles, type Measure, type Profile } from '@/lib/gbp/profile-store'
import { profileLine, suggestedProfile } from '@/lib/gbp/state'
import { resultsHref } from '@/lib/results/state'
import { CheckButton } from './CheckButton'
import { PostingForm } from './PostingForm'
import { ProfilePicker, type ProfileChoice } from './ProfilePicker'
import { SettingsRow } from './SettingsRow'

export async function GoogleProfile({ site }: { site: { id: string; name: string; url: string } }) {
  const read = await readProfiles(site.id).catch((error: unknown) => {
    console.error('[reglages] fiche Google :', error instanceof Error ? error.message : error)
    return null
  })
  if (!read) return <Notice tone="critical" title="Fiche Google illisible" body="Son état n’a pas pu être lu. Rechargez la page dans un instant." />

  const { profiles, linked, measure } = read
  const search = <CheckButton address="/api/gbp/profiles" label={profiles.length > 0 ? 'Relire la liste' : 'Chercher les fiches'} busy="Lecture de Google…" />

  if (profiles.length === 0) {
    return (
      <div className="panel">
        <SettingsRow title="Fiche de l’établissement" state={{ tone: 'neutral', label: 'À chercher' }} actions={search}>
          L’outil n’a encore lu aucune fiche. Il cherche celles que gère son compte Google : ses avis, ses vues et ses appels se suivront ensuite d’ici.
        </SettingsRow>
      </div>
    )
  }

  const choices = profiles.filter(({ site_id: taken }) => !taken || taken === site.id).map(choiceOf)
  if (!linked) {
    return (
      <div className="panel">
        <SettingsRow title="Fiche de l’établissement" state={{ tone: 'neutral', label: 'Aucune' }} actions={search}>
          Choisissez celle de ce site : l’outil lira ses avis, ses vues et ses appels chaque semaine. Sans elle, les pages se publient normalement.
        </SettingsRow>
        <div className="settings-fold">
          <ProfilePicker siteId={site.id} choices={choices} current={null} suggested={suggestedProfile(site, profiles)} />
        </div>
      </div>
    )
  }

  const line = profileLine(linked, measure, new Date())
  return (
    <div className="panel">
      <SettingsRow
        title="Fiche de l’établissement"
        state={line}
        actions={
          <>
            <CheckButton address={`/api/sites/${site.id}/profile`} label="Lire maintenant" busy="Lecture de la fiche…" />
            {measure && <Button variant="ghost" href={resultsHref(site.id, { vue: 'fiche' })}>Voir ses chiffres</Button>}
          </>
        }
      >
        {line.text}
      </SettingsRow>
      <div className="settings-fold">
        <PostingForm key={`${linked.posting} ${linked.posting_every_days}`} siteId={site.id} posting={linked.posting} everyDays={linked.posting_every_days} />
      </div>
      <details className="settings-fold">
        <summary>Changer de fiche</summary>
        <ProfilePicker siteId={site.id} choices={choices} current={linked.id} suggested={null} />
        {search}
      </details>
    </div>
  )
}

async function readProfiles(siteId: string): Promise<{ profiles: Profile[]; linked: Profile | null; measure: Measure | null }> {
  const profiles = await listProfiles()
  const linked = profiles.find(({ site_id: site }) => site === siteId) ?? null
  return { profiles, linked, measure: linked && (await latestMeasure(linked.id)) }
}

const choiceOf = ({ id, business_name: name, address_line: address, verified }: Profile): ProfileChoice => ({
  id,
  label: [name, address, !verified && 'pas validée'].filter(Boolean).join(', '),
})
