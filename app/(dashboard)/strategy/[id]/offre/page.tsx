'use client'

// ─────────────────────────────────────────────────────────────────────────────
// La fiche offre d'une campagne (M1, docs/cadrage-mots-cles.md OFF-1 à OFF-3)
//
// Ce que l'entreprise vend, où, comment, ses garanties, ses preuves, ce qu'elle
// accepte de dire de ses prix et ce qu'elle ne fait pas. Validée, c'est la
// seule source de faits sur l'entreprise que le planificateur et le rédacteur
// reçoivent ; en brouillon, rien ne la lit.
//
// « Pré-remplir depuis le site » rend une PROPOSITION de l'IA dans le
// formulaire, sans rien enregistrer : c'est l'opérateur qui l'enregistre ou la
// valide, après relecture. Remplacer un formulaire déjà rempli se confirme.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, ClipboardList, Loader2, Plus, Save, Sparkles, Trash2 } from 'lucide-react'
import { useParams, useRouter } from 'next/navigation'
import { Button, EmptyState, FormField, Notice, PageHeader } from '@/components/ui'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { formatDayLong } from '@/lib/dates'
import type { Campaign } from '@/lib/types'
import {
  OFFER_LIMITS,
  isEmptyOffer,
  normalizeOfferFields,
  validationProblems,
  type OfferProfileDto,
  type OfferProfileFields,
  type PricingPolicy,
} from '@/src/core/domain/offer/profile'
import '../../strategy.css'

// ─── État du formulaire ──────────────────────────────────────────────────────
//
// Les listes sont tenues en texte, une entrée par ligne, comme les mots-clés de
// la campagne ; le domaine les découpe et les nettoie à l'envoi.

interface ServiceRow {
  /** Clé de rendu seulement : un service n'a pas d'identifiant en base. */
  key: number
  name: string
  description: string
  audience: string
}

interface FormState {
  services: ServiceRow[]
  areas: string
  approach: string
  guarantees: string
  proofs: string
  pricingPolicy: PricingPolicy
  priceRanges: string
  exclusions: string
}

let nextServiceKey = 0
const blankService = (): ServiceRow => ({ key: nextServiceKey++, name: '', description: '', audience: '' })

function fromFields(fields: OfferProfileFields): FormState {
  return {
    services: fields.services.length > 0
      ? fields.services.map((service) => ({ key: nextServiceKey++, ...service }))
      : [blankService()],
    areas: fields.areas.join('\n'),
    approach: fields.approach,
    guarantees: fields.guarantees.join('\n'),
    proofs: fields.proofs.join('\n'),
    pricingPolicy: fields.pricingPolicy,
    priceRanges: fields.priceRanges.join('\n'),
    exclusions: fields.exclusions.join('\n'),
  }
}

/** La même lecture que le serveur : ce que l'écran annonce est ce qui sera enregistré. */
function toFields(form: FormState): OfferProfileFields {
  return normalizeOfferFields({
    services: form.services.map(({ name, description, audience }) => ({ name, description, audience })),
    areas: form.areas,
    approach: form.approach,
    guarantees: form.guarantees,
    proofs: form.proofs,
    pricingPolicy: form.pricingPolicy,
    priceRanges: form.priceRanges,
    exclusions: form.exclusions,
  })
}

const PRICING_OPTIONS: Array<{ value: PricingPolicy; label: string; hint: string }> = [
  { value: 'never', label: 'Ne jamais citer de prix', hint: 'Les pages disent « sur devis », sans montant.' },
  { value: 'ranges', label: 'Fourchettes autorisées', hint: 'Seules celles listées ici peuvent apparaître, telles quelles.' },
]

// ─── Page ────────────────────────────────────────────────────────────────────

export default function OfferPage() {
  const router = useRouter()
  const { id } = useParams<{ id: string }>()

  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [saved, setSaved] = useState<OfferProfileDto | null>(null)
  const [form, setForm] = useState<FormState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState<'draft' | 'validate' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draftSaved, setDraftSaved] = useState(false)
  const [prefilling, setPrefilling] = useState(false)
  const [prefillError, setPrefillError] = useState<string | null>(null)
  const [confirmingPrefill, setConfirmingPrefill] = useState(false)
  const [pagesRead, setPagesRead] = useState<string[] | null>(null)

  const backHref = campaign?.site_id ? `/sites/${campaign.site_id}/strategie` : '/strategy'

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const [campaignRes, offerRes] = await Promise.all([fetch(`/api/campaigns/${id}`), fetch(`/api/campaigns/${id}/offer`)])
      const campaignData = await campaignRes.json().catch(() => ({}))
      if (!campaignRes.ok || !campaignData.campaign) throw new Error(campaignData.error || `Erreur ${campaignRes.status}`)
      const offerData = await offerRes.json().catch(() => ({}))
      if (!offerRes.ok) throw new Error(offerData.error || `Erreur ${offerRes.status}`)
      const offer = (offerData.offer ?? null) as OfferProfileDto | null
      setCampaign(campaignData.campaign as Campaign)
      setSaved(offer)
      setForm(fromFields(offer?.fields ?? normalizeOfferFields(null)))
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Fiche illisible')
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  const update = (patch: Partial<FormState>) => {
    setDraftSaved(false)
    setForm((prev) => (prev ? { ...prev, ...patch } : prev))
  }

  const handle = (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    update({ [event.target.name]: event.target.value } as Partial<FormState>)
  }

  const updateService = (key: number, patch: Partial<Omit<ServiceRow, 'key'>>) => {
    setDraftSaved(false)
    setForm((prev) => (prev
      ? { ...prev, services: prev.services.map((service) => (service.key === key ? { ...service, ...patch } : service)) }
      : prev))
  }

  const removeService = (key: number) => {
    setDraftSaved(false)
    setForm((prev) => {
      if (!prev) return prev
      const services = prev.services.filter((service) => service.key !== key)
      return { ...prev, services: services.length > 0 ? services : [blankService()] }
    })
  }

  const runPrefill = async () => {
    setPrefilling(true)
    setPrefillError(null)
    try {
      const res = await fetch(`/api/campaigns/${id}/offer/prefill`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.proposal) {
        setPrefillError(data.error || `Pré-remplissage impossible (erreur ${res.status})`)
        return
      }
      const proposal = data.proposal as { fields: OfferProfileFields; pagesRead: string[] }
      setForm(fromFields(proposal.fields))
      setPagesRead(proposal.pagesRead)
      setDraftSaved(false)
      setConfirmingPrefill(false)
    } catch {
      setPrefillError('Impossible de joindre le serveur')
    } finally {
      setPrefilling(false)
    }
  }

  const askPrefill = () => {
    if (form && !isEmptyOffer(toFields(form))) {
      setPrefillError(null)
      setConfirmingPrefill(true)
      return
    }
    runPrefill()
  }

  const submit = async (validate: boolean) => {
    if (!form) return
    const fields = toFields(form)
    const problems = validate ? validationProblems(fields) : []
    if (problems.length > 0) {
      setError(problems.join(' '))
      return
    }

    setSaving(validate ? 'validate' : 'draft')
    setError(null)
    try {
      const res = await fetch(`/api/campaigns/${id}/offer`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields, validate }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.offer) {
        setError(data.error || `Enregistrement refusé (erreur ${res.status})`)
        return
      }
      if (validate) {
        // The first validation opens the next step: choosing what to write about.
        router.push(saved?.validatedAt ? backHref : `/strategy/${id}/mots-cles`)
        router.refresh()
        return
      }
      const offer = data.offer as OfferProfileDto
      setSaved(offer)
      setForm(fromFields(offer.fields))
      setPagesRead(null)
      setDraftSaved(true)
    } catch {
      setError('Impossible de joindre le serveur')
    } finally {
      setSaving(null)
    }
  }

  const busy = saving !== null || prefilling

  return (
    <div className="campaign-form">
      <PageHeader
        icon={ClipboardList}
        badge="Stratégie"
        title="Fiche offre"
        subtitle={campaign ? campaign.name : 'Lecture de la campagne…'}
        meta={campaign?.site ? <span>Site : {campaign.site.name}</span> : undefined}
        backHref={backHref}
      />

      {loadError && (
        <EmptyState
          variant="error"
          title="Fiche illisible"
          description={loadError}
          action={{ label: 'Réessayer', onClick: () => load() }}
          secondaryAction={{ label: 'Retour aux stratégies', href: backHref }}
        />
      )}

      {!loadError && (!campaign || !form) && (
        <div className="glass-card loading-card">
          <Loader2 size={22} className="animate-spin" color="var(--ink-faint)" />
          <span className="meta">Chargement de la fiche…</span>
        </div>
      )}

      {campaign && form && (
        <>
          <OfferStatus offer={saved} draftSaved={draftSaved} />

          <div className="campaign-form__sections">
            {/* ── Pré-remplissage ── */}
            <section className="panel">
              <div className="panel__body offer-prefill">
                <p className="meta offer-prefill__text">
                  L’IA lit les pages du site déjà analysées — jamais celles écrites par le moteur — et propose une fiche.
                  Rien n’est enregistré : relisez chaque ligne, surtout les preuves, les garanties et les prix.
                </p>
                <Button variant="secondary" icon={Sparkles} loading={prefilling} disabled={saving !== null} onClick={askPrefill}>
                  Pré-remplir depuis le site
                </Button>
                {prefilling && (
                  <p className="meta offer-prefill__wait" role="status">Lecture des pages et rédaction de la proposition, une vingtaine de secondes…</p>
                )}
                {prefillError && !confirmingPrefill && (
                  <Notice inline tone="critical" title="Pré-remplissage impossible" body={prefillError} />
                )}
                {pagesRead && (
                  <Notice
                    inline
                    tone="info"
                    title="Proposition de l’IA, non enregistrée"
                    body={`Tirée de ${pagesRead.length} page${pagesRead.length > 1 ? 's' : ''} du site : ${pagesRead.join(', ')}. Corrigez-la, puis enregistrez ou validez.`}
                  />
                )}
              </div>
            </section>

            {/* ── Services ── */}
            <section className="panel">
              <div className="panel__header"><h2 className="card-title">Services vendus</h2></div>
              <div className="panel__body campaign-form__body">
                <p className="meta">Ce que le client achète, pour cette campagne seulement. Les pages ne présentent que ces services.</p>
                {form.services.map((service, index) => (
                  <fieldset key={service.key} className="campaign-form__fieldset offer-service">
                    <legend className="field-label">Service {index + 1}</legend>
                    <div className="campaign-form__grid">
                      <FormField label="Nom" htmlFor={`service-name-${service.key}`}>
                        <input id={`service-name-${service.key}`} className="input" value={service.name} maxLength={OFFER_LIMITS.serviceName}
                          onChange={(event) => updateService(service.key, { name: event.target.value })} placeholder="Réfection de toiture" />
                      </FormField>
                      <FormField label="Pour qui" htmlFor={`service-audience-${service.key}`} hint="facultatif">
                        <input id={`service-audience-${service.key}`} className="input" value={service.audience} maxLength={OFFER_LIMITS.serviceAudience}
                          onChange={(event) => updateService(service.key, { audience: event.target.value })} placeholder="particuliers, syndics…" />
                      </FormField>
                    </div>
                    <FormField label="Description" htmlFor={`service-description-${service.key}`} hint="une phrase">
                      <textarea id={`service-description-${service.key}`} className="input" rows={2} value={service.description} maxLength={OFFER_LIMITS.serviceDescription}
                        onChange={(event) => updateService(service.key, { description: event.target.value })} />
                    </FormField>
                    <div>
                      <Button variant="ghost" size="sm" icon={Trash2} onClick={() => removeService(service.key)} ariaLabel={`Retirer le service ${index + 1}`}>
                        Retirer
                      </Button>
                    </div>
                  </fieldset>
                ))}
                {form.services.length < OFFER_LIMITS.services && (
                  <div>
                    <Button variant="ghost" size="sm" icon={Plus} onClick={() => update({ services: [...form.services, blankService()] })}>
                      Ajouter un service
                    </Button>
                  </div>
                )}
              </div>
            </section>

            {/* ── Zones et façon de travailler ── */}
            <section className="panel">
              <div className="panel__header"><h2 className="card-title">Où et comment</h2></div>
              <div className="panel__body campaign-form__body">
                <div className="campaign-form__grid">
                  <FormField label="Zones servies" htmlFor="areas" hint="une par ligne">
                    <textarea id="areas" name="areas" className="input" rows={5} value={form.areas} onChange={handle} />
                  </FormField>
                  <FormField label="Façon de travailler" htmlFor="approach" hint="étapes, méthode, suivi">
                    <textarea id="approach" name="approach" className="input" rows={5} value={form.approach} maxLength={OFFER_LIMITS.approach} onChange={handle} />
                  </FormField>
                </div>
              </div>
            </section>

            {/* ── Garanties et preuves ── */}
            <section className="panel">
              <div className="panel__header"><h2 className="card-title">Garanties et preuves</h2></div>
              <div className="panel__body campaign-form__body">
                <p className="meta">Seuls faits chiffrés que les pages pourront citer, mot pour mot. Une ligne absente ici n’existe pas pour le rédacteur.</p>
                <div className="campaign-form__grid">
                  <FormField label="Garanties" htmlFor="guarantees" hint="une par ligne">
                    <textarea id="guarantees" name="guarantees" className="input" rows={5} value={form.guarantees} onChange={handle}
                      placeholder={'Devis gratuit sous 48 h\nGarantie décennale'} />
                  </FormField>
                  <FormField label="Preuves" htmlFor="proofs" hint="années, certifications, réalisations">
                    <textarea id="proofs" name="proofs" className="input" rows={5} value={form.proofs} onChange={handle}
                      placeholder={'Entreprise fondée en 2009\nCertifiée RGE Qualibat'} />
                  </FormField>
                </div>
              </div>
            </section>

            {/* ── Prix ── */}
            <section className="panel">
              <div className="panel__header"><h2 className="card-title">Prix</h2></div>
              <div className="panel__body campaign-form__body">
                <fieldset className="campaign-form__fieldset">
                  <legend className="field-label">Ce que les pages peuvent dire des prix</legend>
                  <div className="campaign-form__scopes">
                    {PRICING_OPTIONS.map((option) => (
                      <label key={option.value} htmlFor={`pricing-${option.value}`} className="check-label">
                        <input id={`pricing-${option.value}`} type="radio" name="pricingPolicy" value={option.value}
                          checked={form.pricingPolicy === option.value} onChange={() => update({ pricingPolicy: option.value })} className="choice-box" />
                        <span>
                          {option.label}
                          <span className="meta check-label__aside">{option.hint}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                {form.pricingPolicy === 'ranges' && (
                  <FormField label="Fourchettes" htmlFor="price-ranges" hint="une par ligne">
                    <textarea id="price-ranges" name="priceRanges" className="input" rows={4} value={form.priceRanges} onChange={handle}
                      placeholder="Site vitrine : à partir de 990 € HT" />
                  </FormField>
                )}
              </div>
            </section>

            {/* ── Exclusions et enregistrement ── */}
            <section className="panel">
              <div className="panel__header"><h2 className="card-title">Ce que l’entreprise ne fait pas</h2></div>
              <div className="panel__body campaign-form__body">
                <FormField label="Sujets exclus" htmlFor="exclusions" hint="une par ligne — jamais présentés comme une offre">
                  <textarea id="exclusions" name="exclusions" className="input" rows={4} value={form.exclusions} onChange={handle}
                    placeholder={'Dépannage d’urgence la nuit\nVente de matériaux'} />
                </FormField>
              </div>

              <div className="panel__footer campaign-form__actions">
                {error && <Notice inline tone="critical" title="Fiche non enregistrée" body={error} />}
                <div className="campaign-form__spacer" />
                <Button variant="ghost" href={backHref} disabled={busy}>Annuler</Button>
                <Button variant="secondary" icon={Save} loading={saving === 'draft'} disabled={busy} onClick={() => submit(false)}>
                  Enregistrer le brouillon
                </Button>
                <Button icon={CheckCircle2} loading={saving === 'validate'} disabled={busy} onClick={() => submit(true)}>
                  Valider la fiche
                </Button>
              </div>
            </section>
          </div>

          <ConfirmDialog
            open={confirmingPrefill}
            title="Remplacer le formulaire ?"
            subject={campaign.name}
            confirmLabel="Remplacer par la proposition"
            confirmIcon={Sparkles}
            tone="primary"
            busy={prefilling}
            error={prefillError}
            errorTitle="Pré-remplissage impossible"
            onConfirm={runPrefill}
            onClose={() => setConfirmingPrefill(false)}
          >
            <p>
              La proposition de l’IA remplace tout ce que contient le formulaire. La fiche enregistrée ne change pas tant que
              vous n’enregistrez pas.
            </p>
          </ConfirmDialog>
        </>
      )}
    </div>
  )
}

// ─── L'état de la fiche ──────────────────────────────────────────────────────

function OfferStatus({ offer, draftSaved }: { offer: OfferProfileDto | null; draftSaved: boolean }) {
  if (!offer) {
    return (
      <Notice
        tone="info"
        title="Aucune fiche pour cette campagne"
        body="Le rédacteur ne sait de l’entreprise que son nom et son activité. Pré-remplissez la fiche depuis le site, relisez-la, puis validez-la."
      />
    )
  }
  if (!offer.validatedAt) {
    return (
      <Notice
        tone="warning"
        title={draftSaved ? 'Brouillon enregistré' : 'Brouillon, pas encore utilisé'}
        body="Le planificateur et le rédacteur ne lisent la fiche qu’une fois validée."
      />
    )
  }
  return (
    <Notice
      tone="good"
      title={`Fiche validée le ${formatDayLong(offer.validatedAt)}`}
      body="Le planificateur et le rédacteur s’en servent comme seule source de faits sur l’entreprise. L’enregistrer en brouillon la retire de la génération jusqu’à la prochaine validation."
    />
  )
}
