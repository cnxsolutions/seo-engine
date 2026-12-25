'use client'

import { ArrowRight, CheckCircle2, Code2, Globe, Globe2, PlugZap, type LucideIcon } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState, type ChangeEvent } from 'react'
import { Button, IconBox, Notice, PageHeader } from '@/components/ui'
import type { SiteType } from '@/lib/types'
import { AccessFields, fieldValue, IdentityFields } from '../SiteFields'
import '../sites.css'

/**
 * Both connectors are alive: WordPress publishes through the REST API with an
 * application password, Next.js publishes by committing a page to a GitHub
 * repository. Neither is legacy — the form simply asks for the credentials the
 * chosen one needs.
 */
const SITE_TYPES: Array<{ type: SiteType; icon: LucideIcon; label: string; desc: string; color: string }> = [
  { type: 'wordpress', icon: Globe2, label: 'WordPress', desc: 'Avec un mot de passe d’application', color: 'var(--series-1)' },
  { type: 'nextjs', icon: Code2, label: 'Next.js', desc: 'Avec un dépôt GitHub', color: 'var(--series-7)' },
]

export default function NewSitePage() {
  const router = useRouter()
  const [siteType, setSiteType] = useState<SiteType>('wordpress')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; details?: string[] } | null>(null)
  const [error, setError] = useState('')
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

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const value = fieldValue(event)
    setForm((current) => ({ ...current, ...value }))
  }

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

      // The site NAME is not a diagnosis: put first, it hid the reason of a refusal.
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
   * duplicate URL) still left the form, for a site that had never been created.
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
      // Straight into the new site's own section, which starts with its first
      // campaign. The home page is the fallback when the response carries no id.
      const createdId = typeof data.site?.id === 'string' ? data.site.id : null
      // A prospect who became a client goes on to its strategy, with its name and town.
      if (createdId && prospect) {
        const next = new URLSearchParams({ site: createdId, nom: prospect.name })
        if (prospect.town) next.set('ville', prospect.town)
        router.push(`/strategy/new?${next.toString()}`)
        return
      }
      router.push(createdId ? `/sites/${createdId}/sujets` : '/dashboard')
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
        subtitle="Le site où l’outil publiera ses pages. Ses identifiants restent sur le serveur : ils ne s’affichent plus jamais ensuite."
        backHref="/dashboard"
      />

      {prospect && (
        <Notice
          tone="info"
          title="Un prospect devenu client"
          body={`${prospect.name}${prospect.town ? `, ${prospect.town}` : ''}${prospect.activity ? ` (activité ${prospect.activity})` : ''}. Son nom et son adresse sont repris ci-dessous ; choisissez comment publier sur son site. Sa campagne reprendra ensuite son nom et sa ville.`}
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
          <IdentityFields form={form} onChange={change} />
          <AccessFields type={siteType} form={form} onChange={change} />

          {testResult && (
            <Notice
              inline
              tone={testResult.ok ? 'good' : 'critical'}
              title={testResult.ok ? 'Connexion réussie' : 'Connexion refusée'}
              body={testResult.details?.length ? testResult.details.join(' ') : testResult.message}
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
