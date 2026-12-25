'use client'

// ─────────────────────────────────────────────────────────────────────────────
// Une page ouverte : ce qu'on en sait, et ce qu'on peut en faire
//
// Prévue, son plan et sa date. Écrite, son texte et l'accord pour la publier.
// Arrêtée, les raisons en français et le geste qui la débloque.
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from 'react'
import Link from 'next/link'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button, Notice } from '@/components/ui'
import { longDay } from '@/lib/keywords/labels'
import { sentLabel, type Sent } from '@/lib/pages/publication'
import { shortPage, type Refusal } from '@/lib/pages/refusal'
import type { Landing, SitePage } from '@/lib/pages/state'
import { ask, reasonOf } from '../ask'
import { PageReader } from './PageReader'

type Gesture = { siteId: string; page: SitePage; onDone: (sent: Sent) => void }

export function PagePanel({ siteId, page, onDone }: Gesture) {
  const { keyword, path, state, outline, notes, refusal, textId, gestures } = page
  const toCome = state === 'planned' || state === 'writing'
  const reader = textId && <PageReader textId={textId} asksToCompare={state === 'review'} />

  return (
    <div className="page-panel">
      {keyword && (
        <p className="page-panel__text">
          Elle répond à la recherche « {keyword} »{path && !page.url ? <>, à l’adresse <span className="page-panel__path">{path}</span></> : ''}.
        </p>
      )}
      {refusal && <Reasons refusal={refusal} />}
      {notes.map((note) => <p key={note} className="page-panel__text">{note}</p>)}
      {toCome && outline.length > 0 && (
        <div>
          <h4 className="page-panel__title">Ce que la page dira</h4>
          <ul className="page-panel__list">{outline.map((line, index) => <li key={index}>{line}</li>)}</ul>
        </div>
      )}
      {refusal && reader ? <details className="page-panel__fold"><summary>Lire le texte de la page</summary>{reader}</details> : reader}

      {gestures.some((gesture) => gesture === 'move' || gesture === 'cancel') && <PlannedGestures page={page} onDone={onDone} />}
      {gestures.includes('publish') && <SendGesture page={page} label={PUBLISH[page.landing].label} hint={PUBLISH[page.landing].hint} onDone={onDone} />}
      {gestures.includes('send-again') && <SendGesture page={page} label="Renvoyer la page" onDone={onDone} />}
      {gestures.includes('write-again') && <WriteAgain page={page} onDone={onDone} />}
      {refusal && <WhereToGo siteId={siteId} refusal={refusal} />}
      {refusal?.recorded && (
        <details className="page-panel__fold">
          <summary>Message d’origine</summary>
          <p className="page-panel__recorded">{refusal.recorded}</p>
        </details>
      )}
    </div>
  )
}

function Reasons({ refusal: { reasons, cause } }: { refusal: Refusal }) {
  return (
    <div>
      <h4 className="page-panel__title">{cause === 'breakdown' ? 'Ce qui s’est passé' : 'Pourquoi elle n’est pas en ligne'}</h4>
      <ul className="page-panel__list">
        {reasons.map(({ text, page }) => (
          <li key={`${text} ${page}`}>
            {text.charAt(0).toUpperCase() + text.slice(1)}
            {page && <> : {page.startsWith('http') ? <a href={page} target="_blank" rel="noopener noreferrer" className="btn-link pages__link">{shortPage(page)}</a> : <span className="page-panel__path">{shortPage(page)}</span>}</>}.
          </li>
        ))}
      </ul>
    </div>
  )
}

function WhereToGo({ siteId, refusal: { cause } }: { siteId: string; refusal: Refusal }) {
  if (cause === 'credentials') return <p><Link href={`/sites/${siteId}/reglages`} className="btn-link pages__link">Ouvrir les réglages du site</Link></p>
  if (cause === 'taken' || cause === 'occupied') return <p><Link href={`/sites/${siteId}/sujets`} className="btn-link pages__link">Choisir une autre recherche</Link></p>
  return null
}

// ─── A written page ──────────────────────────────────────────────────────────

const PUBLISH: Readonly<Record<Landing, { label: string; hint: string }>> = {
  online: { label: 'Publier la page', hint: 'Elle sera visible de vos visiteurs, à l’adresse prévue.' },
  draft: { label: 'Envoyer en brouillon', hint: 'Elle arrive dans l’administration du site, où vous la publiez vous-même.' },
  copy: { label: 'Envoyer au site', hint: 'Elle arrive sur une copie du site, à mettre en ligne vous-même.' },
}

function SendGesture({ page, label, hint, onDone }: { page: SitePage; label: string; hint?: string; onDone: (sent: Sent) => void }) {
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try {
      const response = await fetch('/api/publish/generation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ generationId: page.textId }),
      })
      onDone(sentLabel(response.status, await response.json().catch(() => ({})), page.landing))
    } catch {
      onDone({ tone: 'critical', title: 'Réponse perdue', body: 'Le serveur n’a pas répondu. Rechargez la liste avant de recommencer : la page est peut-être déjà partie.' })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="page-panel__gestures">
      <Button onClick={send} loading={busy} disabled={busy}>{busy ? 'Envoi au site…' : label}</Button>
      {hint && <p className="page-panel__text">{hint}</p>}
    </div>
  )
}

function WriteAgain({ page, onDone }: { page: SitePage; onDone: (sent: Sent) => void }) {
  const { busy, error, run } = useGesture()
  const again = () => run(async () => {
    await ask(`/api/calendar/${page.slotId}/retry`, 'POST')
    onDone({ tone: 'good', title: 'Page à écrire à nouveau', body: `« ${page.title} » s’écrit dans le quart d’heure.` })
  })
  return (
    <div className="page-panel__gestures">
      <Button variant="secondary" onClick={again} loading={busy} disabled={busy}>Écrire à nouveau</Button>
      {error && <Notice inline tone="critical" title="Action non effectuée" body={error} />}
    </div>
  )
}

// ─── A page to come ──────────────────────────────────────────────────────────

function PlannedGestures({ page, onDone }: { page: SitePage; onDone: (sent: Sent) => void }) {
  const { busy, error, run } = useGesture()
  const [day, setDay] = useState(page.day ?? '')
  const [confirming, setConfirming] = useState(false)
  const url = `/api/calendar/${page.slotId}`

  const move = () => run(async () => {
    await ask(url, 'PATCH', { scheduled_date: day })
    onDone({ tone: 'good', title: 'Date changée', body: `« ${page.title} » s’écrira le ${longDay(day)}.` })
  })
  const cancel = () => run(async () => {
    await ask(url, 'DELETE')
    setConfirming(false)
    onDone({ tone: 'good', title: 'Page retirée', body: `« ${page.title} » ne sera pas écrite.` })
  })

  return (
    <div className="page-panel__gestures">
      {page.gestures.includes('move') && (
        <form className="page-panel__move" onSubmit={(event) => { event.preventDefault(); void move() }}>
          <label htmlFor={`day-${page.id}`} className="field-label">Jour d’écriture</label>
          <input id={`day-${page.id}`} type="date" className="input" required value={day} onChange={(event) => setDay(event.target.value)} />
          <Button type="submit" variant="secondary" loading={busy && !confirming} disabled={busy || day === page.day}>Changer la date</Button>
        </form>
      )}
      {page.gestures.includes('cancel') && (
        <button type="button" className="btn-link pages__link" onClick={() => setConfirming(true)}>Ne pas écrire cette page</button>
      )}
      {error && !confirming && <Notice inline tone="critical" title="Action non effectuée" body={error} />}
      <ConfirmDialog
        open={confirming}
        title="Ne pas écrire cette page ?"
        subject={page.title}
        confirmLabel="Ne pas l’écrire"
        busy={busy}
        error={error}
        onConfirm={cancel}
        onClose={() => setConfirming(false)}
      >
        Elle quitte le calendrier. Sa recherche ne sera plus proposée, sauf si vous la reprenez dans « Sujets », parmi celles que vous avez refusées.
      </ConfirmDialog>
    </div>
  )
}

/** One request at a time, and the server's refusal in words. */
function useGesture() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (gesture: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await gesture()
    } catch (reason) {
      setError(reasonOf(reason))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}
