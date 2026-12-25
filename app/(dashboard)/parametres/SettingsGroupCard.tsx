'use client'

import { useState } from 'react'
import { RotateCcw, Save, ShieldCheck } from 'lucide-react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button, FormField, Notice, formatDay } from '@/components/ui'
import { useScreenRefresh } from '@/components/use-screen-refresh'
import { GROUP_TEXT, SETTINGS_TEXT, SOURCE_TEXT } from '@/lib/settings/labels'
import type { FieldView, GroupView, SettingSource } from '@/src/core/domain/settings/groups'

const SOURCE_BADGE: Record<SettingSource, string> = {
  screen: 'badge badge-success',
  server: 'badge badge-info',
  none: 'badge badge-muted',
}

type Draft = Record<string, string | boolean>
type Outcome = { tone: 'good' | 'critical'; title: string; text: string }

/** What the form starts from: plain values as saved (or as the server has them), secrets always blank. */
function draftOf(group: GroupView): Draft {
  const draft: Draft = {}
  for (const field of group.fields) {
    if (!('value' in field)) draft[field.key] = ''
    else if (field.kind === 'boolean') draft[field.key] = field.value === true
    else draft[field.key] = field.value === null ? '' : String(field.value)
  }
  return draft
}

/** The body the routes read: a port is a number, a box is a boolean, the rest is text. */
function bodyOf(group: GroupView, draft: Draft): { values: Record<string, string | number | boolean> } {
  const values: Record<string, string | number | boolean> = {}
  for (const field of group.fields) {
    const value = draft[field.key]
    values[field.key] = field.kind === 'port' ? Number(value) : value
  }
  return { values }
}

async function call(url: string, method: 'PUT' | 'DELETE' | 'POST', body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    return { ok: false, data: { error: SETTINGS_TEXT.unreachable } }
  }
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  return { ok: response.ok, data }
}

function secretPlaceholder(group: GroupView, field: Extract<FieldView, { set: boolean }>): string {
  if (!field.set) return ''
  return group.source === 'screen' ? SETTINGS_TEXT.secretKept(field.hint) : SETTINGS_TEXT.secretOnServer
}

/** Above a secret that is set, what a blank field means; otherwise the field's own hint. */
function hintOf(group: GroupView, field: FieldView, own: string | undefined): string | undefined {
  if (!('set' in field) || !field.set) return own
  return group.source === 'screen' ? SETTINGS_TEXT.secretKeptHint : SETTINGS_TEXT.secretOnServerHint
}

export function SettingsGroupCard({ group, canSave, redirectUri }: { group: GroupView; canSave: boolean; redirectUri: string | null }) {
  const { refresh } = useScreenRefresh()
  const text = GROUP_TEXT[group.id]
  const [draft, setDraft] = useState<Draft>(() => draftOf(group))
  const [busy, setBusy] = useState<'save' | 'check' | 'revert' | null>(null)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null)
  const [confirming, setConfirming] = useState<'revert' | 'client' | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)

  const base = `/api/parametres/${group.id}`
  const set = (key: string, value: string | boolean) => setDraft((current) => ({ ...current, [key]: value }))

  const refused = (data: Record<string, unknown>, title: string) => {
    const message = typeof data.error === 'string' ? data.error : SETTINGS_TEXT.failed
    if (typeof data.field === 'string' && data.field) setFieldError({ field: data.field, message })
    setOutcome({ tone: 'critical', title, text: message })
  }

  const save = async () => {
    setBusy('save')
    setOutcome(null)
    setFieldError(null)
    const { ok, data } = await call(base, 'PUT', bodyOf(group, draft))
    setBusy(null)
    setConfirming(null)
    if (!ok) return refused(data, 'Non enregistré')
    setOutcome({ tone: 'good', title: 'Enregistré', text: SETTINGS_TEXT.saved })
    setDraft((current) => {
      const next = { ...current }
      for (const field of group.fields) if (field.kind === 'secret' || field.kind === 'secret_json') next[field.key] = ''
      return next
    })
    refresh()
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const savedClient = group.fields.find((field) => field.key === 'clientId')
    const changesClient = group.id === 'google_oauth' && savedClient?.kind === 'text' && savedClient.value !== null
      && String(savedClient.value) !== String(draft.clientId).trim()
    if (changesClient) {
      setDialogError(null)
      setConfirming('client')
      return
    }
    void save()
  }

  const check = async () => {
    setBusy('check')
    setOutcome(null)
    setFieldError(null)
    const { ok, data } = await call(`${base}/verification`, 'POST', bodyOf(group, draft))
    setBusy(null)
    if (!ok) return refused(data, 'Vérification impossible')
    const passed = data.ok === true
    setOutcome({
      tone: passed ? 'good' : 'critical',
      title: passed ? 'Vérification réussie' : 'Vérification échouée',
      text: typeof data.message === 'string' ? data.message : '',
    })
  }

  const revert = async () => {
    setBusy('revert')
    setDialogError(null)
    const { ok, data } = await call(base, 'DELETE')
    setBusy(null)
    if (!ok) {
      setDialogError(typeof data.error === 'string' ? data.error : SETTINGS_TEXT.failed)
      return
    }
    setConfirming(null)
    // The form now shows what the server has, not what was just forgotten.
    if (data.group) setDraft(draftOf(data.group as GroupView))
    setOutcome({ tone: 'good', title: 'Valeurs du serveur', text: SETTINGS_TEXT.reverted })
    refresh()
  }

  const errorOf = (key: string) => (fieldError?.field === key ? fieldError.message : undefined)

  return (
    <section className="card settings-group" aria-labelledby={`settings-${group.id}`}>
      <header className="settings-group__head">
        <h2 className="card-title" id={`settings-${group.id}`}>{text.title}</h2>
        <span className={SOURCE_BADGE[group.source]}>{SOURCE_TEXT[group.source]}</span>
        {group.updatedAt && <span className="meta">{SETTINGS_TEXT.updatedOn(formatDay(group.updatedAt))}</span>}
      </header>
      <p className="meta settings-group__description">{text.description}</p>

      {group.unreadable && <Notice tone="serious" inline title="Valeurs illisibles" body={SETTINGS_TEXT.unreadable} />}

      <form className="settings-group__form" onSubmit={submit} noValidate>
        <div className="settings-group__fields">
          {group.fields.map((field) => {
            const id = `settings-${group.id}-${field.key}`
            const label = text.fields[field.key]
            if (field.kind === 'boolean') {
              return (
                <FormField key={field.key} label={label.label} hint={hintOf(group, field, label.hint)} htmlFor={id} error={errorOf(field.key)}>
                  <label htmlFor={id} className="settings-check">
                    <input
                      id={id}
                      type="checkbox"
                      className="choice-box"
                      checked={draft[field.key] === true}
                      onChange={(event) => set(field.key, event.target.checked)}
                    />
                    <span>Oui</span>
                  </label>
                </FormField>
              )
            }
            if (field.kind === 'secret_json') {
              return (
                <div key={field.key} className="settings-group__wide">
                  <FormField label={label.label} hint={hintOf(group, field, label.hint)} htmlFor={id} error={errorOf(field.key)}>
                    <textarea
                      id={id}
                      className="input settings-json"
                      rows={5}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={secretPlaceholder(group, field)}
                      value={String(draft[field.key])}
                      onChange={(event) => set(field.key, event.target.value)}
                    />
                  </FormField>
                </div>
              )
            }
            const secret = field.kind === 'secret'
            return (
              <FormField key={field.key} label={label.label} hint={hintOf(group, field, label.hint)} htmlFor={id} error={errorOf(field.key)}>
                <input
                  id={id}
                  className="input"
                  type={secret ? 'password' : field.kind === 'email' ? 'email' : field.kind === 'port' ? 'number' : 'text'}
                  inputMode={field.kind === 'port' ? 'numeric' : undefined}
                  autoComplete={secret ? 'new-password' : 'off'}
                  spellCheck={false}
                  placeholder={secret ? secretPlaceholder(group, field) : undefined}
                  value={String(draft[field.key])}
                  onChange={(event) => set(field.key, event.target.value)}
                />
              </FormField>
            )
          })}
        </div>

        {redirectUri && (
          <div className="settings-group__redirect">
            <span className="field-label">{SETTINGS_TEXT.redirectLabel}</span>
            <code className="settings-group__code">{redirectUri}</code>
          </div>
        )}

        <div className="settings-group__actions">
          <Button type="submit" icon={Save} loading={busy === 'save'} disabled={!canSave || busy !== null}>
            {SETTINGS_TEXT.save}
          </Button>
          {text.check && (
            <Button variant="secondary" icon={ShieldCheck} loading={busy === 'check'} disabled={busy !== null} onClick={() => void check()}>
              {text.check}
            </Button>
          )}
          {group.source === 'screen' && (
            <Button
              variant="ghost"
              icon={RotateCcw}
              disabled={busy !== null}
              onClick={() => {
                setDialogError(null)
                setConfirming('revert')
              }}
            >
              {SETTINGS_TEXT.revert}
            </Button>
          )}
        </div>
      </form>

      {outcome && (
        <div aria-live="polite">
          <Notice tone={outcome.tone} inline title={outcome.title} body={outcome.text} />
        </div>
      )}

      <ConfirmDialog
        open={confirming === 'revert'}
        title={SETTINGS_TEXT.revertTitle}
        subject={text.title}
        confirmLabel={SETTINGS_TEXT.revert}
        confirmIcon={RotateCcw}
        busy={busy === 'revert'}
        error={dialogError}
        onConfirm={() => void revert()}
        onClose={() => setConfirming(null)}
      >
        <p>{SETTINGS_TEXT.revertBody}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirming === 'client'}
        title={SETTINGS_TEXT.clientChangeTitle}
        subject={text.title}
        confirmLabel={SETTINGS_TEXT.clientChangeConfirm}
        tone="primary"
        busy={busy === 'save'}
        error={null}
        onConfirm={() => void save()}
        onClose={() => setConfirming(null)}
      >
        <p>{SETTINGS_TEXT.clientChangeBody}</p>
      </ConfirmDialog>
    </section>
  )
}
