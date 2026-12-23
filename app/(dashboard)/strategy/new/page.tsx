'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Globe2, Loader2, ScanSearch, Target } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { FormField, Notice, PageHeader } from '@/components/ui'
import type { AnalysisRun, Campaign, Site, SiteType } from '@/lib/types'
import { AI_MODEL_OPTIONS, DEFAULT_GENERATION_MODEL } from '@/lib/ai/provider'
import { CAMPAIGN_SCOPE_OPTIONS, type CampaignScope } from '@/lib/geo/scope'
import '../strategy.css'

const FREQUENCIES = [
  { value: 'daily', label: 'Tous les jours' },
  { value: 'every_2_days', label: 'Tous les 2 jours' },
  { value: 'every_3_days', label: 'Tous les 3 jours' },
  { value: 'weekly', label: 'Hebdomadaire' },
]

type Step = 0 | 1 | 2

export default function NewStrategyWorkflowPage() {
  const router = useRouter()
  const [step, setStep] = useState<Step>(0)
  const [sites, setSites] = useState<Site[]>([])
  const [selectedSiteId, setSelectedSiteId] = useState('')
  const [createSiteMode, setCreateSiteMode] = useState(false)
  const [siteType, setSiteType] = useState<SiteType>('wordpress')
  const [siteForm, setSiteForm] = useState({
    name: '',
    url: '',
    wp_username: '',
    wp_app_password: '',
    github_repo: '',
    github_token: '',
    github_branch: '',
  })
  const [contextForm, setContextForm] = useState({
    name: '',
    business_type: '',
    business_name: '',
    keywords: '',
    // National: no commune, no department (lib/geo/scope.ts).
    scope: 'local' as CampaignScope,
    // Blank: each commune's department is resolved on its own (lib/geo/departments.ts).
    department: '',
    communes: '',
    schedule_frequency: 'every_2_days',
    schedule_time: '09:00',
    ai_model: DEFAULT_GENERATION_MODEL,
    publish_status: 'draft',
    target_length: '800',
    cycle_duration_days: '14',
    competitor_urls: '',
    auto_publish: false,
  })
  const [analysisRun, setAnalysisRun] = useState<AnalysisRun | null>(null)
  const [loading, setLoading] = useState('')
  const [error, setError] = useState('')
  /**
   * Le site d'où l'on vient (`?site=`), une fois vérifié dans la liste. Le
   * retour et la fin du parcours ramènent à SON onglet Stratégie : une
   * stratégie se crée depuis la page du site, et doit y revenir.
   */
  const [originSiteId, setOriginSiteId] = useState<string | null>(null)

  useEffect(() => {
    // `?site=` pre-selects the site the operator came from (its Stratégie tab,
    // « Nouvelle stratégie »). Checked against the loaded list: an unknown id
    // leaves the selector empty rather than pointing the campaign at nothing,
    // and the back link then falls back to the /strategy site picker.
    const query = new URLSearchParams(window.location.search)
    const requested = query.get('site')
    // `?nom=&ville=` : a prospect who became a client (SUIV-4), whose site was
    // just created. They only fill the fields the operator then checks.
    const knownName = query.get('nom')?.trim()
    const knownTown = query.get('ville')?.trim()
    if (knownName || knownTown) {
      setContextForm((prev) => ({
        ...prev,
        business_name: knownName || prev.business_name,
        communes: knownTown || prev.communes,
      }))
    }

    fetch('/api/sites').then((res) => res.json()).then((data) => {
      const loadedSites: Site[] = data.sites ?? []
      setSites(loadedSites)
      setCreateSiteMode(loadedSites.length === 0)
      if (requested && loadedSites.some((site) => site.id === requested)) {
        setSelectedSiteId(requested)
        setOriginSiteId(requested)
      }
    }).catch(() => null)
  }, [])

  const selectedSite = useMemo(
    () => sites.find((site) => site.id === selectedSiteId) || null,
    [selectedSiteId, sites]
  )

  const canContinueSite = createSiteMode
    ? Boolean(siteForm.name && siteForm.url && (siteType === 'wordpress'
      ? siteForm.wp_username && siteForm.wp_app_password
      : siteForm.github_repo && siteForm.github_token))
    : Boolean(selectedSiteId)

  const national = contextForm.scope === 'national'
  const canAnalyze = Boolean(contextForm.business_type && contextForm.business_name && (national || contextForm.communes))

  const chooseScope = (scope: CampaignScope) => {
    setContextForm((prev) => ({ ...prev, scope }))
  }

  const updateSiteForm = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSiteForm((prev) => ({ ...prev, [event.target.name]: event.target.value }))
  }

  const updateContextForm = (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const target = event.target
    if (target.name === 'auto_publish') {
      const checked = (target as HTMLInputElement).checked
      setContextForm((prev) => ({ ...prev, [target.name]: checked }))
      return
    }
    setContextForm((prev) => ({ ...prev, [target.name]: target.value }))
  }

  const ensureSite = async () => {
    if (!createSiteMode && selectedSite) return selectedSite

    const res = await fetch('/api/sites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: siteType, ...siteForm }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Création du site impossible')
    setSites((prev) => [data.site, ...prev])
    setSelectedSiteId(data.site.id)
    setCreateSiteMode(false)
    return data.site as Site
  }

  const runAnalysis = async () => {
    setError('')
    setLoading('analysis')
    try {
      const site = await ensureSite()
      const res = await fetch('/api/analysis-runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          siteId: site.id,
          siteUrl: site.url,
          businessType: contextForm.business_type,
          businessName: contextForm.business_name,
          targetCities: national ? [] : splitList(contextForm.communes),
          competitorUrls: splitList(contextForm.competitor_urls).slice(0, 5),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Analyse impossible')
      setAnalysisRun(data.analysisRun)
      setStep(2)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur analyse')
    } finally {
      setLoading('')
    }
  }

  /** The campaign, then its offer sheet: nothing is planned before subjects are chosen (M5b). */
  const createCampaign = async () => {
    if (!analysisRun) return
    setError('')
    setLoading('campaign')
    try {
      const site = selectedSite || await ensureSite()
      const res = await fetch(`/api/analysis-runs/${analysisRun.id}/campaign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          site_id: site.id,
          name: contextForm.name || `SEO ${contextForm.business_type} ${national ? '' : splitList(contextForm.communes)[0] || ''}`.trim(),
          business_type: contextForm.business_type,
          business_name: contextForm.business_name,
          keywords: splitList(contextForm.keywords),
          scope: contextForm.scope,
          department: national ? '' : contextForm.department,
          communes: national ? [] : splitList(contextForm.communes),
          schedule_frequency: contextForm.schedule_frequency,
          schedule_time: contextForm.schedule_time,
          ai_model: contextForm.ai_model,
          publish_status: contextForm.publish_status,
          auto_publish: contextForm.auto_publish,
          target_length: Number(contextForm.target_length) || 800,
          cycle_duration_days: Number(contextForm.cycle_duration_days) || 14,
        }),
      })
      const data: { campaign?: Campaign; error?: string } = await res.json()
      if (!res.ok || !data.campaign) throw new Error(data.error || 'Création de la stratégie impossible')
      // `loading` stays set until the page changes: a second click would create a second campaign.
      router.push(`/strategy/${data.campaign.id}/offre`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Création de la stratégie impossible')
      setLoading('')
    }
  }

  return (
    <div className="strategy-wizard">
      <PageHeader
        icon={Target}
        badge="Stratégie"
        title="Nouvelle stratégie"
        subtitle="Le site et ses concurrents sont analysés, puis vous validez la fiche offre et choisissez les sujets que vos clients cherchent."
        backHref={originSiteId ? `/sites/${originSiteId}/strategie` : '/strategy'}
      />

      <Stepper step={step} />

      {error && <Notice tone="critical" title="Étape impossible" body={error} />}

      {step === 0 && (
        <div className="glass-card wizard-step">
          <div className="wizard-mode">
            <button onClick={() => setCreateSiteMode(false)} aria-pressed={!createSiteMode} className={createSiteMode ? 'btn-ghost' : 'btn-primary'} disabled={sites.length === 0}>Site existant</button>
            <button onClick={() => setCreateSiteMode(true)} aria-pressed={createSiteMode} className={createSiteMode ? 'btn-primary' : 'btn-ghost'}>Créer un site</button>
          </div>

          {!createSiteMode ? (
            <FormField label="Site cible">
              <select value={selectedSiteId} onChange={(event) => setSelectedSiteId(event.target.value)} className="input">
                <option value="">Choisir un site</option>
                {sites.map((site) => <option key={site.id} value={site.id}>{site.name} ({site.type === 'nextjs' ? 'Next.js' : 'WordPress'})</option>)}
              </select>
            </FormField>
          ) : (
            <>
              <div className="wizard-toggles">
                <button onClick={() => setSiteType('wordpress')} aria-pressed={siteType === 'wordpress'} className={siteType === 'wordpress' ? 'btn-primary' : 'btn-ghost'}><Globe2 size={15} /> WordPress</button>
                <button onClick={() => setSiteType('nextjs')} aria-pressed={siteType === 'nextjs'} className={siteType === 'nextjs' ? 'btn-primary' : 'btn-ghost'}>Next.js</button>
              </div>
              <div className="wizard-grid">
                <FormField label="Nom du site"><input name="name" value={siteForm.name} onChange={updateSiteForm} className="input" /></FormField>
                <FormField label="URL"><input name="url" value={siteForm.url} onChange={updateSiteForm} className="input" placeholder="https://example.com" /></FormField>
              </div>
              {siteType === 'wordpress' ? (
                <div className="wizard-grid">
                  <FormField label="Utilisateur WordPress"><input name="wp_username" value={siteForm.wp_username} onChange={updateSiteForm} className="input" /></FormField>
                  <FormField label="Application Password"><input name="wp_app_password" type="password" value={siteForm.wp_app_password} onChange={updateSiteForm} className="input" /></FormField>
                </div>
              ) : (
                <div className="wizard-grid wizard-grid--3">
                  <FormField label="Repo GitHub"><input name="github_repo" value={siteForm.github_repo} onChange={updateSiteForm} className="input" placeholder="owner/repo" /></FormField>
                  <FormField label="Token GitHub"><input name="github_token" type="password" value={siteForm.github_token} onChange={updateSiteForm} className="input" /></FormField>
                  <FormField label="Branche cible"><input name="github_branch" value={siteForm.github_branch} onChange={updateSiteForm} className="input" placeholder="seo-engine" /></FormField>
                </div>
              )}
            </>
          )}

          <div className="wizard-nav wizard-nav--end">
            <button onClick={() => setStep(1)} disabled={!canContinueSite} className="btn-primary">Continuer <ArrowRight size={15} /></button>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="glass-card wizard-step">
          <div className="wizard-grid">
            <FormField label="Nom de la stratégie"><input name="name" value={contextForm.name} onChange={updateContextForm} className="input" placeholder="SEO Plombier Troyes" /></FormField>
            <FormField label="Nom du business"><input name="business_name" value={contextForm.business_name} onChange={updateContextForm} className="input" /></FormField>
            <FormField label="Type d’activité"><input name="business_type" value={contextForm.business_type} onChange={updateContextForm} className="input" placeholder="plombier, coach, avocat..." /></FormField>
            {!national && <FormField label="Département" hint="facultatif, déduit de chaque commune"><input name="department" value={contextForm.department} onChange={updateContextForm} className="input" /></FormField>}
          </div>
          <div>
            <div className="field-label">Portée</div>
            <div className="wizard-toggles">
              {CAMPAIGN_SCOPE_OPTIONS.map((option) => (
                <button key={option.value} onClick={() => chooseScope(option.value)} aria-pressed={contextForm.scope === option.value} className={contextForm.scope === option.value ? 'btn-primary' : 'btn-ghost'}>
                  {option.label}
                </button>
              ))}
            </div>
            <p className="meta wizard-hint">
              {CAMPAIGN_SCOPE_OPTIONS.find((option) => option.value === contextForm.scope)?.hint}
            </p>
          </div>
          {!national && (
            <FormField label="Communes ou zones" hint="séparées par une virgule">
              <input name="communes" value={contextForm.communes} onChange={updateContextForm} className="input" placeholder="Troyes, Sainte-Savine, La Chapelle-Saint-Luc" />
            </FormField>
          )}
          <FormField label="Mots-clés de base" hint="séparés par une virgule">
            <input name="keywords" value={contextForm.keywords} onChange={updateContextForm} className="input" placeholder="depannage, urgence, devis" />
          </FormField>
          <FormField label="URLs concurrentes" hint="une par ligne, 5 maximum">
            <textarea name="competitor_urls" value={contextForm.competitor_urls} onChange={(event) => setContextForm((prev) => ({ ...prev, competitor_urls: event.target.value }))} className="input wizard-textarea" />
          </FormField>
          <div className="wizard-grid wizard-grid--4">
            <FormField label="Fréquence"><select name="schedule_frequency" value={contextForm.schedule_frequency} onChange={updateContextForm} className="input">{FREQUENCIES.map((frequency) => <option key={frequency.value} value={frequency.value}>{frequency.label}</option>)}</select></FormField>
            <FormField label="Durée du cycle"><select name="cycle_duration_days" value={contextForm.cycle_duration_days} onChange={updateContextForm} className="input"><option value="7">7 jours</option><option value="14">14 jours</option><option value="21">21 jours</option><option value="30">30 jours</option></select></FormField>
            <FormField label="Modèle IA"><select name="ai_model" value={contextForm.ai_model} onChange={updateContextForm} className="input">{AI_MODEL_OPTIONS.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}</select></FormField>
            <FormField label="Longueur"><select name="target_length" value={contextForm.target_length} onChange={updateContextForm} className="input"><option value="800">800 mots</option><option value="1200">1200 mots</option><option value="2000">2000 mots</option></select></FormField>
          </div>
          <label className="wizard-check">
            <input type="checkbox" name="auto_publish" checked={contextForm.auto_publish} onChange={updateContextForm} />
            Publier automatiquement le jour prévu
          </label>
          <div className="wizard-nav">
            <button onClick={() => setStep(0)} className="btn-ghost">Retour</button>
            <button onClick={runAnalysis} disabled={!canAnalyze || loading === 'analysis'} className="btn-primary">
              {loading === 'analysis' ? <Loader2 size={15} className="animate-spin" /> : <ScanSearch size={15} />} Analyser site + concurrents
            </button>
          </div>
        </div>
      )}

      {step === 2 && analysisRun && (
        <div className="glass-card wizard-step">
          {/* L9 : une analyse faite sans IA ne se fait plus passer pour l'autre. */}
          {analysisRun.analysis_data.gapAnalysis.source === 'fallback' && (
            <Notice
              tone="serious"
              inline
              title="Analyse simplifiée : l’IA n’a pas répondu"
              body={
                'Les mots-clés ci-dessous sont des mots relevés tels quels dans les titres des concurrents, sans tri. ' +
                'Ils ne serviront pas de point de départ à la recherche de mots-clés. Relancez l’analyse quand l’IA répond (Paramètres, « Vérifier la clé »).'
              }
            >
              {analysisRun.analysis_data.gapAnalysis.fallbackReason && (
                <p className="meta">Cause : {analysisRun.analysis_data.gapAnalysis.fallbackReason}</p>
              )}
            </Notice>
          )}
          <div className="wizard-stats">
            {/* « 0 pages » sur un site que l'analyse n'a pas su lire annoncerait
                au propriétaire que son site est vide — au moment précis où le
                moteur s'apprête à écrire par-dessus ses pages. */}
            <Stat
              label="Pages site"
              value={analysisRun.analysis_data.site.pagesCrawled || 'Aucune page lue'}
              hint={
                analysisRun.analysis_data.site.pagesCrawled === 0
                  ? 'L’analyse n’a extrait aucune page : plan du site introuvable ou accès bloqué. Le moteur produira sans connaître l’existant.'
                  : undefined
              }
            />
            <Stat label="Concurrents" value={analysisRun.analysis_data.competitors.length} />
            <Stat label="Mots-clés manquants" value={analysisRun.analysis_data.gapAnalysis.missingKeywords.length} />
            <Stat label="Opportunités locales" value={analysisRun.analysis_data.gapAnalysis.localOpportunities.length} />
          </div>
          <div className="wizard-grid">
            <SummaryBox title="Mots-clés manquants" items={analysisRun.analysis_data.gapAnalysis.missingKeywords.slice(0, 10)} />
            <SummaryBox title="Angles détectés" items={analysisRun.analysis_data.gapAnalysis.suggestedAngles.slice(0, 10)} />
          </div>
          <div className="wizard-nav">
            <button onClick={() => setStep(1)} className="btn-ghost">Retour</button>
            <button onClick={createCampaign} disabled={loading === 'campaign'} className="btn-primary">
              {loading === 'campaign' ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />} Créer la stratégie et remplir la fiche offre
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Stepper({ step }: { step: Step }) {
  const labels = ['Site', 'Contexte', 'Analyse']
  return (
    <ol className="wizard-stepper">
      {labels.map((label, index) => {
        const reached = index <= step
        return (
          <li
            key={label}
            aria-current={index === step ? 'step' : undefined}
            className={`wizard-stepper__step${reached ? ' wizard-stepper__step--reached' : ''}${index === step ? ' wizard-stepper__step--current' : ''}`}
          >
            {index + 1}. {label}
          </li>
        )
      })}
    </ol>
  )
}

/** `value` accepte une chaîne pour qu'un compteur puisse dire l'inconnu au lieu
 *  de rendre un 0 qui se lirait comme une mesure. Composant local à ce fichier :
 *  aucun autre appelant n'est concerné par l'élargissement. */
function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="stat-card">
      <div className="stat-value wizard-stat__value">{value}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="meta wizard-stat__hint">{hint}</div>}
    </div>
  )
}

function SummaryBox({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="inset">
      <div className="wizard-summary__title">{title}</div>
      <ul className="meta wizard-summary__list">
        {(items.length ? items : ['Aucun élément critique détecté']).map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

function splitList(value: string) {
  return value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean)
}
