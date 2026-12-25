'use client'

// The fields of a site, shared by its creation and its settings. The one
// difference: a secret already on file is never sent back by the server, so the
// settings leave it empty and « empty » means « unchanged ».

import { Eye, EyeOff } from 'lucide-react'
import { useState, type ChangeEvent } from 'react'
import { FormField } from '@/components/ui'
import type { SiteType } from '@/lib/types'

export interface SiteFormValues {
  name: string
  url: string
  wp_username: string
  wp_app_password: string
  github_repo: string
  github_token: string
  github_branch: string
  auto_promote: boolean
}

type Change = (event: ChangeEvent<HTMLInputElement>) => void

/** The new value of the field an event comes from: a tick box holds a yes or a no. */
export const fieldValue = ({ target }: ChangeEvent<HTMLInputElement>) => ({ [target.name]: target.type === 'checkbox' ? target.checked : target.value })

export function IdentityFields({ form, onChange }: { form: Pick<SiteFormValues, 'name' | 'url'>; onChange: Change }) {
  return (
    <>
      <FormField label="Nom du site" required htmlFor="site-name">
        <input suppressHydrationWarning id="site-name" name="name" value={form.name} onChange={onChange} className="input" placeholder="Plomberie Martin" />
      </FormField>
      <FormField label="Adresse du site" required htmlFor="site-url" hint="avec https://">
        <input suppressHydrationWarning id="site-url" name="url" type="url" value={form.url} onChange={onChange} className="input" placeholder="https://www.plomberie-martin.fr" />
      </FormField>
    </>
  )
}

export function AccessFields({ type, form, onChange, onFile = false }: { type: SiteType; form: SiteFormValues; onChange: Change; onFile?: boolean }) {
  return type === 'wordpress'
    ? (
      <>
        <FormField label="Identifiant WordPress" required htmlFor="wp-user">
          <input suppressHydrationWarning id="wp-user" name="wp_username" value={form.wp_username} onChange={onChange} className="input" placeholder="admin" autoComplete="off" />
        </FormField>
        <SecretField
          id="wp-password" name="wp_app_password" label="Mot de passe d’application" value={form.wp_app_password} onChange={onChange} onFile={onFile}
          placeholder="xxxx xxxx xxxx xxxx xxxx xxxx"
          note="Il se crée dans WordPress : Utilisateurs, Profil, Mots de passe d’application. Ce n’est pas le mot de passe du compte."
        />
      </>
    )
    : (
      <>
        <FormField label="Dépôt GitHub" required htmlFor="gh-repo" hint="compte/dépôt">
          <input suppressHydrationWarning id="gh-repo" name="github_repo" value={form.github_repo} onChange={onChange} className="input" placeholder="plomberie-martin/site" autoComplete="off" />
        </FormField>
        <SecretField
          id="gh-token" name="github_token" label="Jeton d’accès GitHub" value={form.github_token} onChange={onChange} onFile={onFile}
          placeholder="ghp_xxxxxxxxxxxx"
          note="Il se crée dans GitHub : Settings, Developer settings, Personal access tokens. Il doit pouvoir écrire dans ce dépôt."
        />
        <BranchFields branch={form.github_branch} promoted={form.auto_promote} onChange={onChange} />
      </>
    )
}

function SecretField({ id, name, label, value, placeholder, note, onChange, onFile }: {
  id: string
  name: string
  label: string
  value: string
  placeholder: string
  note: string
  onChange: Change
  onFile: boolean
}) {
  const [shown, setShown] = useState(false)
  return (
    <FormField label={label} required={!onFile} htmlFor={id}>
      <div className="secret-input">
        <input
          suppressHydrationWarning
          id={id}
          name={name}
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          className="input secret-input__field"
          placeholder={onFile ? 'inchangé si vide' : placeholder}
          autoComplete="new-password"
          aria-describedby={`${id}-note`}
        />
        <button type="button" className="btn-icon secret-input__toggle" onClick={() => setShown(!shown)} aria-label={`${shown ? 'Masquer' : 'Afficher'} : ${label.toLowerCase()}`}>
          {shown ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
      <p id={`${id}-note`} className="meta site-form__note">{onFile ? 'Celui qui est enregistré ne s’affiche jamais. Laissez vide pour le garder.' : note}</p>
    </FormField>
  )
}

/** Where the pages land, and whether anyone sees them there: a branch nobody merges is a site that never changes. */
function BranchFields({ branch, promoted, onChange }: { branch: string; promoted: boolean; onChange: Change }) {
  const name = branch.trim()
  return (
    <>
      <FormField label="Branche où écrire" htmlFor="gh-branch" hint="recommandé">
        <input suppressHydrationWarning id="gh-branch" name="github_branch" value={branch} onChange={onChange} className="input" placeholder="seo-engine" autoComplete="off" />
        <p className="meta site-form__note">
          {name ? 'Les pages y sont écrites d’abord : elle garde la trace de chacune et permet de revenir en arrière.' : 'Laissée vide, chaque page part directement sur le site en ligne, sans vérification possible.'}
        </p>
      </FormField>
      {name && (
        <FormField label="Mise en ligne" htmlFor="auto-promote">
          <label htmlFor="auto-promote" className="check-row">
            <input suppressHydrationWarning id="auto-promote" name="auto_promote" type="checkbox" checked={promoted} onChange={onChange} className="choice-box" />
            <span>Mettre chaque page en ligne dès sa publication</span>
          </label>
          <p className="meta site-form__note">
            {promoted
              ? 'La page est reportée sur la branche principale, et le site se met à jour.'
              : `Les pages restent sur « ${name} » : personne ne les voit tant que vous ne les fusionnez pas dans GitHub.`}
          </p>
        </FormField>
      )}
    </>
  )
}
