'use client'

import { useEffect, useState } from 'react'
import {
  ArrowRight, CheckCircle2, Code2, Eye, EyeOff, Globe, Globe2, PlugZap, type LucideIcon,
} from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Button, FormField, IconBox, Notice, PageHeader } from '@/components/ui'
import type { SiteType } from '@/lib/types'
import '../sites.css'

/**
 * Both connectors are alive: WordPress publishes through the REST API with an
 * application password, Next.js publishes by committing a page to a GitHub
 * repository. Neither is legacy — the form simply asks for the credentials the
 * chosen one needs.
 */
const SITE_TYPES: Array<{ type: SiteType; icon: LucideIcon; label: string; desc: string; color: string }> = [
  { type: 'wordpress', icon: Globe2, label: 'WordPress', desc: 'API REST + Application Password', color: 'var(--series-1)' },
  { type: 'nextjs', icon: Code2, label: 'Next.js', desc: 'Publication par commit GitHub', color: 'var(--series-7)' },
]

export default function NewSitePage() {
  const router = useRouter()
  const [siteType, setSiteType] = useState<SiteType>('wordpress')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; details?: string[] } | null>(null)
  const [error, setError] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  /** A prospect who became a client (SUIV-4): what the prospecting already knows of it. */
  const [prospect, setProspect] = useState<{ name: string; town: string; activity: string } | null>(null)
  const [form, setForm] = useState({
    name: '', url: '', wp_username: '', wp_app_password: '',
    github_repo: '', github_token: '', github_branch: '',
    // On by default whenever a branch is set. Off was the old behaviour and it
    // meant every published page sat in a branch nobody deployed.
    auto_promote: true,
  })

  // `?nom=&url=&ville=&activite=` come from « Devenu client » in the prospects'
  // e-mails (components/leads/MessageQueue.tsx). They only fill the fields:
  // the operator still checks them, and the credentials stay theirs to type.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const name = params.get('nom')?.trim()
    if (!name) return
    const url = params.get('url')?.trim() ?? ''
    setProspect({ name, town: params.get('ville')?.trim() ?? '', activity: params.get('activite')?.trim() ?? '' })
    setForm((prev) => ({ ...prev, name, url: /^https:\/\/[^\s/]+$/.test(url) ? url : prev.url }))
  }, [])

  const handle = (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({
      ...prev,
      [e.target.name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
    }))

  const testConnection = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await fetch('/api/sites/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: siteType, ...form }),
      })
      const data = await res.json()

      // The site NAME is not a diagnosis.
      //
      // `data.siteName || data.error` put the name first, so a connection that
      // reached the site and was refused by it displayed « Connexion refusée »
      // followed by the name of the site — the one thing that had worked. The
      // reason, which is the whole point of this button, never appeared.
      setTestResult(
        data.success
          ? { ok: true, message: data.siteName || 'Connexion établie', details: data.details }
          : { ok: false, message: data.error || 'Réponse inattendue', details: data.details }
      )
    } catch {
      setTestResult({ ok: false, message: 'Impossible de joindre le serveur' })
    } finally {
      setTesting(false)
    }
  }

  /**
   * The response used to be discarded: a rejected payload (missing credentials,
   * duplicate URL) still navigated to /sites, where the founder looked for a
   * site that had never been created.
   */
  const submit = async () => {
    setSaving(true)
    setError('')
    try {
      const res = await fetch('/api/sites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: siteType, ...form }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || `Enregistrement refusé (erreur ${res.status})`)
        return
      }
      // Straight into the new site's own section: its overview says what to do
      // next (connect Google, read the schema, create a strategy), and every
      // tab from there is about this site. The list is the fallback when the
      // response carries no id.
      const createdId = typeof data.site?.id === 'string' ? data.site.id : null
      // A prospect who became a client goes on to its strategy, with its name and town.
      if (createdId && prospect) {
        const next = new URLSearchParams({ site: createdId, nom: prospect.name })
        if (prospect.town) next.set('ville', prospect.town)
        router.push(`/strategy/new?${next.toString()}`)
        return
      }
      router.push(createdId ? `/sites/${createdId}` : '/sites')
    } catch {
      setError('Impossible de joindre le serveur')
    } finally {
      setSaving(false)
    }
  }

  // Testing needs the credentials; saving also needs a name to file the site under.
  const credentialsFilled = siteType === 'wordpress'
    ? Boolean(form.url && form.wp_username && form.wp_app_password)
    : Boolean(form.url && form.github_repo && form.github_token)
  const complete = credentialsFilled && Boolean(form.name)

  return (
    <div className="site-form">
      <PageHeader
        icon={Globe}
        badge="Sites"
        title="Ajouter un site"
        subtitle="Connectez le site qui recevra les pages générées. Les identifiants restent côté serveur : ils ne repartent jamais dans une réponse HTTP."
        backHref="/sites"
      />

      {prospect && (
        <Notice
          tone="info"
          title="Un prospect devenu client"
          body={`${prospect.name}${prospect.town ? `, ${prospect.town}` : ''}${prospect.activity ? ` (activité ${prospect.activity})` : ''}. Son nom et son adresse sont repris ci-dessous ; choisissez comment publier sur son site. La stratégie reprendra ensuite son nom et sa ville.`}
        />
      )}

      <div className="site-types">
        {SITE_TYPES.map(({ type, icon: Icon, label, desc, color }) => {
          const selected = siteType === type
          return (
            <button
              key={type}
              type="button"
              onClick={() => setSiteType(type)}
              aria-pressed={selected}
              className={`card card--interactive site-type${selected ? ' site-type--selected' : ''}`}
            >
              <IconBox icon={Icon} color={color} boxSize={34} size={17} />
              <span className="site-type__text">
                <span className="site-type__label">{label}</span>
                <span className="meta">{desc}</span>
              </span>
              {selected && <CheckCircle2 size={16} color="var(--accent)" className="site-type__check" />}
            </button>
          )
        })}
      </div>

      <div className="panel">
        <div className="panel__body site-form__fields">
          <FormField label="Nom du site" required htmlFor="site-name">
            <input suppressHydrationWarning id="site-name" name="name" value={form.name} onChange={handle} className="input" placeholder="BoxnFit – Site principal" />
          </FormField>

          <FormField label="URL du site" required htmlFor="site-url" hint="avec https://">
            <input suppressHydrationWarning id="site-url" name="url" value={form.url} onChange={handle} className="input" placeholder="https://boxnfit.fr" />
          </FormField>

          {siteType === 'wordpress' && (
            <>
              <FormField label="Nom d’utilisateur WordPress" required htmlFor="wp-user">
                <input suppressHydrationWarning id="wp-user" name="wp_username" value={form.wp_username} onChange={handle} className="input" placeholder="admin" />
              </FormField>
              <FormField
                label="Application Password"
                required
                htmlFor="wp-password"
                hint="WordPress → Utilisateurs → Profil → Application Passwords"
              >
                <div className="secret-input">
                  <input
                    suppressHydrationWarning
                    id="wp-password"
                    name="wp_app_password"
                    type={showPassword ? 'text' : 'password'}
                    value={form.wp_app_password}
                    onChange={handle}
                    className="input secret-input__field"
                    placeholder="xxxx xxxx xxxx xxxx xxxx xxxx"
                  />
                  <button
                    type="button"
                    className="btn-icon secret-input__toggle"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </FormField>
            </>
          )}

          {siteType === 'nextjs' && (
            <>
              <FormField label="Dépôt GitHub" required htmlFor="gh-repo" hint="format owner/repo">
                <input suppressHydrationWarning id="gh-repo" name="github_repo" value={form.github_repo} onChange={handle} className="input" placeholder="moncompte/mon-site-nextjs" />
              </FormField>
              <FormField label="Personal Access Token" required htmlFor="gh-token">
                <input suppressHydrationWarning id="gh-token" name="github_token" type="password" value={form.github_token} onChange={handle} className="input" placeholder="ghp_xxxxxxxxxxxx" />
              </FormField>
              <FormField
                label="Branche cible"
                htmlFor="gh-branch"
                hint="recommandé"
              >
                <input suppressHydrationWarning id="gh-branch" name="github_branch" value={form.github_branch} onChange={handle} className="input" placeholder="seo-engine" />
                <p className="meta site-form__note">
                  Laissée vide, les pages sont commitées sur la branche par défaut — en production, sans relecture ni
                  vérification de build. Une branche dédiée permet de relire avant de fusionner.
                </p>
              </FormField>

              {form.github_branch.trim() !== '' && (
                <FormField label="Mise en ligne" htmlFor="auto-promote">
                  <label htmlFor="auto-promote" className="check-row">
                    <input
                      suppressHydrationWarning
                      id="auto-promote"
                      name="auto_promote"
                      type="checkbox"
                      checked={form.auto_promote}
                      onChange={handle}
                      className="choice-box"
                    />
                    <span>Fusionner automatiquement dans la branche de production après publication</span>
                  </label>
                  {/*
                    Says what happens either way. Leaving this off silently is
                    what made every page published so far invisible: the branch
                    collected commits while the host kept deploying another one.
                  */}
                  <p className="meta site-form__note">
                    {form.auto_promote
                      ? `Chaque page publiée sera reportée sur la branche par défaut, donc déployée. La branche « ${form.github_branch.trim()} » garde la trace et permet de revenir en arrière.`
                      : `Les pages resteront sur « ${form.github_branch.trim()} » jusqu’à une fusion manuelle. Tant qu’elle n’a pas lieu, elles ne sont visibles nulle part.`}
                  </p>
                </FormField>
              )}
            </>
          )}

          {testResult && (
            <Notice
              inline
              tone={testResult.ok ? 'good' : 'critical'}
              title={testResult.ok ? 'Connexion réussie' : 'Connexion refusée'}
              body={[testResult.message, ...(testResult.details ?? [])]
                .filter((line, index, all) => line && all.indexOf(line) === index)
                .join(' · ')}
            />
          )}

          {error && <Notice inline tone="critical" title="Site non enregistré" body={error} />}
        </div>

        <div className="panel__footer site-form__actions">
          <Button variant="ghost" icon={PlugZap} loading={testing} onClick={testConnection} disabled={!credentialsFilled}>
            Tester la connexion
          </Button>
          <div className="site-form__spacer" />
          <Button iconRight={ArrowRight} loading={saving} onClick={submit} disabled={!complete}>
            Enregistrer le site
          </Button>
        </div>
      </div>
    </div>
  )
}

// The third copy of the notice — the one whose own comment said "same shape as
// the notice used on the Google page" — is gone. Both call sites above pass
// `inline`, which is what reproduces the `.inset` frame this copy hard-coded:
// they sit inside a `.panel__body`, where a second card frame would nest.
