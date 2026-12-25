'use client'

import { Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, FieldError, FormField } from '@/components/ui'
import './sites.css'

/**
 * Resolves to `null` on success, to a sentence otherwise. A 409 is the one
 * answer worth reading: the API refuses while a page is being written or
 * published on this site, and says so.
 */
async function deleteSite(siteId: string): Promise<string | null> {
  try {
    const response = await fetch(`/api/sites/${siteId}`, { method: 'DELETE' })
    const { error } = (await response.json().catch(() => ({}))) as { error?: string }
    return response.ok ? null : error ?? `Suppression refusée (erreur ${response.status}).`
  } catch {
    return 'Impossible de joindre le serveur.'
  }
}

/**
 * The last section of a site's settings. Its campaigns go with it, so the
 * confirmation is its name typed back: a click on a red button is too cheap.
 */
export function DeleteSiteZone({ siteId, siteName }: { siteId: string; siteName: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Trimmed: a space pasted along with the name should not block someone who clearly means it.
  const matches = typed.trim() === siteName.trim()

  const remove = async () => {
    setDeleting(true)
    setError(null)
    const failure = await deleteSite(siteId)
    if (failure) {
      setError(failure)
      setDeleting(false)
      return
    }
    // The menu lists the sites: it has to forget this one too.
    router.push('/dashboard')
    router.refresh()
  }

  const cancel = () => {
    setOpen(false)
    setTyped('')
    setError(null)
  }

  return (
    <div className="panel danger-zone">
      <div className="panel__body danger-zone__body">
        <p className="danger-zone__text">
          Ses campagnes, leurs pages prévues, sa connexion Google et la liste de ses pages sont effacées, sans retour possible.
          Les pages déjà en ligne restent sur le site. Pour seulement tout arrêter, décochez « Site actif », plus haut.
        </p>
        {!open ? (
          <div><Button variant="danger" icon={Trash2} onClick={() => setOpen(true)}>Supprimer ce site…</Button></div>
        ) : (
          <div className="inset danger-zone__confirm">
            <FormField label="Tapez le nom du site pour confirmer" required htmlFor="confirm-site-name" hint={siteName}>
              <input id="confirm-site-name" className="input" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder={siteName} autoComplete="off" spellCheck={false} />
            </FormField>
            {error && <div role="alert"><FieldError>{error}</FieldError></div>}
            <div className="danger-zone__actions">
              <Button variant="danger" icon={Trash2} loading={deleting} disabled={!matches} onClick={remove}>Supprimer définitivement</Button>
              <Button variant="ghost" disabled={deleting} onClick={cancel}>Annuler</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
