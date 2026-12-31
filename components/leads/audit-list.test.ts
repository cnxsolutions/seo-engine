import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AuditItem } from '@/lib/leads/audit-list'
import { AuditList } from './AuditList'

const ITEM: AuditItem = {
  leadId: 'lead-1', companyName: 'Plomberie <b>Fictive</b>', town: 'Troyes', domain: 'plomberie-fictive.test', auditedAt: '2026-12-30T01:30:00Z', viewedAt: null,
  state: 'behind', note: null, gaps: [{ title: 'Plus d’avis', detail: '130 avis, vous 0.' }], speed: 70, standing: null, message: 'ready',
  auditUrl: 'https://leads.example.test/a/jeton?apercu=1',
}
const render = (overrides: Partial<AuditItem> = {}) => renderToStaticMarkup(createElement(AuditList, { items: [{ ...ITEM, ...overrides }] }))

describe('AuditList — un audit se lit sans son e-mail (P9h)', () => {
  it('montre l’audit, ce que le concurrent a de plus et le lien vers la page du prospect', () => {
    const html = render()
    expect(html).toContain('Un concurrent devant')
    expect(html).toContain('Ce que son concurrent a de plus (1)')
    expect(html).toContain('Vitesse sur téléphone : 70 sur 100')
    expect(html).toContain('href="https://leads.example.test/a/jeton?apercu=1"')
    expect(html).toContain('href="/leads/envois"')
  })

  it('un nom venu d’ailleurs reste du texte (R13)', () => {
    expect(render()).not.toContain('<b>Fictive</b>')
  })

  it('sans écart : la raison, aucun e-mail, et pas de titre au-dessus de rien', () => {
    const html = render({ state: 'no_search', gaps: [], note: 'Pas de concurrent à montrer.', message: null })
    expect(html).toContain('Pas de concurrent à montrer.')
    expect(html).toContain('Aucun e-mail')
    expect(html).not.toContain('Ce que son concurrent a de plus')
    expect(html).not.toContain('/leads/envois')
  })

  it('dit qu’un audit sans concurrent est incomplet, et quand il sera complété', () => {
    const awaiting = render({ state: 'awaiting', note: 'Sa place sera lue lundi à 13 h 20.' })
    expect(awaiting).toContain('Audit incomplet')
    expect(awaiting).toContain('Sa place sera lue lundi à 13 h 20.')
    expect(render({ state: 'tonight' })).toContain('Audit incomplet')
  })

  it('un ancien audit n’annonce pas de test de vitesse à venir', () => {
    expect(render({ state: 'old', speed: null })).not.toContain('Vitesse')
    expect(render({ state: 'awaiting', speed: null })).toContain('Vitesse pas encore testée')
  })
})
