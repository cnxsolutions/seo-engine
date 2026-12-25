'use client'

import { Save } from 'lucide-react'
import { useState, type ChangeEvent } from 'react'
import { Button, FormField, Notice } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import type { SiteType } from '@/lib/types'
import { AccessFields, fieldValue, IdentityFields } from './SiteFields'
import './sites.css'

/**
 * Everything the form needs, and NOTHING the page must not have.
 *
 * Built by the server page from `listSites()`, which selects
 * `SITE_SAFE_COLUMNS` — the two secret columns are not in it, so they cannot
 * leak into the HTML even by accident. The form therefore starts every secret
 * field EMPTY and the API treats an empty secret as « unchanged ».
 */
export interface EditableSite {
  id: string
  name: string
  type: SiteType
  url: string
  is_active: boolean
  wp_username: string
  wp_page_template: string
  github_repo: string
  github_branch: string
  auto_promote: boolean
  /** Its password or its token is stored: « empty » then means « unchanged ». */
  secret_on_file: boolean
}

const opened = (site: EditableSite) => ({ ...site, wp_app_password: '', github_token: '' })

/**
 * Only the fields of the site's own connector: a stray value on the other one is
 * the kind of row nobody notices until a publication reads it. An empty secret
 * is left out, which reads as « nothing was said ».
 */
function changes(form: ReturnType<typeof opened>): Record<string, string | boolean> {
  const common = { name: form.name.trim(), url: form.url.trim(), is_active: form.is_active }
  return form.type === 'wordpress'
    ? { ...common, wp_username: form.wp_username.trim(), wp_page_template: form.wp_page_template.trim(), ...(form.wp_app_password && { wp_app_password: form.wp_app_password }) }
    : { ...common, github_repo: form.github_repo.trim(), github_branch: form.github_branch.trim(), auto_promote: form.auto_promote, ...(form.github_token && { github_token: form.github_token }) }
}

export function EditSiteForm({ site }: { site: EditableSite }) {
  const { refresh } = useScreenRefresh()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [form, setForm] = useState(() => opened(site))

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const value = fieldValue(event)
    setSaved(false)
    setForm((current) => ({ ...current, ...value }))
  }

  const submit = async () => {
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const response = await fetch(`/api/sites/${site.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes(form)),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setError(data.error || `Enregistrement refusé (erreur ${response.status})`)
        return
      }
      // Once stored, a secret is not shown again. The name, the address and the state are also in the header.
      setForm((current) => ({ ...current, wp_app_password: '', github_token: '' }))
      setSaved(true)
      refresh()
    } catch {
      setError('Impossible de joindre le serveur')
    } finally {
      setSaving(false)
    }
  }

  const complete = [form.name, form.url, site.type === 'wordpress' ? form.wp_username : form.github_repo].every((value) => value.trim())

  return (
    <div className="panel">
      <div className="panel__body site-form__fields">
        <IdentityFields form={form} onChange={change} />
        <FormField label="État" htmlFor="site-active">
          <label htmlFor="site-active" className="check-row">
            <input suppressHydrationWarning id="site-active" name="is_active" type="checkbox" checked={form.is_active} onChange={change} className="choice-box" />
            <span>Site actif</span>
          </label>
          <p className="meta site-form__note">
            {form.is_active
              ? 'L’outil écrit et publie sur ce site, selon ses campagnes.'
              : 'Rien ne s’écrit et rien ne se publie sur ce site. Ses campagnes restent en place.'}
          </p>
        </FormField>
        <AccessFields type={site.type} form={form} onChange={change} onFile={site.secret_on_file} />
        {site.type === 'wordpress' && (
          <FormField label="Modèle de page" htmlFor="wp-template" hint="facultatif">
            <input suppressHydrationWarning id="wp-template" name="wp_page_template" value={form.wp_page_template} onChange={change} className="input" placeholder="page-landing.php" />
            <p className="meta site-form__note">Le fichier de modèle du thème donné aux pages publiées. Vide, le thème choisit.</p>
          </FormField>
        )}

        <div role="status">{saved && <Notice inline tone="good" title="Modifications enregistrées" body="Le site a été mis à jour." />}</div>
        {error && <div role="alert"><Notice inline tone="critical" title="Modifications non enregistrées" body={error} /></div>}
      </div>

      <div className="panel__footer site-form__actions">
        <Button variant="ghost" disabled={saving} onClick={() => { setForm(opened(site)); setError(''); setSaved(false) }}>Annuler les changements</Button>
        <div className="site-form__spacer" />
        <Button icon={Save} loading={saving} onClick={submit} disabled={!complete}>Enregistrer</Button>
      </div>
    </div>
  )
}
