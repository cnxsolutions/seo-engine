// ─────────────────────────────────────────────────────────────────────────────
// « Publication » — will the pages reach the site, and look like it? (U6)
// ─────────────────────────────────────────────────────────────────────────────
//
// The answer kept from the last check, never a read of the site: opening the
// settings must not call it (lib/sites/model.ts). The home page sends here a
// site whose pages would not look like the others.

import { repositoryModel, wordPressModel, type SiteModel } from '@/lib/sites/model'
import type { SiteRow } from '../site-data'
import { CheckButton } from './CheckButton'
import { SettingsFacts, SettingsRow } from './SettingsRow'

const NO_ACCESS: SiteModel = { tone: 'warning', label: 'Accès manquant', text: 'Complétez d’abord les accès du site, ci-dessus : sans eux, aucune page ne peut y être publiée.', facts: [] }

export function Publishing({ site }: { site: SiteRow }) {
  const repository = site.type === 'nextjs'
  const model = !site.has_credentials
    ? NO_ACCESS
    : repository ? repositoryModel(site.repo_profile) : wordPressModel(site.cms_schema, site.cms_schema_read_at ?? null, new Date())

  return (
    <div className="panel">
      <SettingsRow
        title={repository ? 'Mise en page des nouvelles pages' : 'Compte WordPress'}
        state={model}
        actions={site.has_credentials && (
          <CheckButton
            address={repository ? `/api/sites/${site.id}/analyze` : `/api/schema/extract/${site.id}`}
            label={repository ? (model.facts.length > 0 ? 'Analyser à nouveau' : 'Analyser le site') : 'Vérifier'}
            busy={repository ? 'Analyse en cours…' : 'Vérification…'}
          />
        )}
      >
        {model.text}
      </SettingsRow>
      {model.facts.length > 0 && (
        <details className="settings-fold">
          <summary>{repository ? 'Ce que l’analyse a trouvé' : 'Ce que la vérification a trouvé'}</summary>
          <SettingsFacts facts={model.facts} />
        </details>
      )}
    </div>
  )
}
