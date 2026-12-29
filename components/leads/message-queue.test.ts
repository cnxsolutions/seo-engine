import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { QueueMessage } from '@/lib/leads/messages'
import { MessageQueue } from './MessageQueue'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {}, push() {} }) }))

const ITEM: QueueMessage = {
  id: 'm1', step: 1, status: 'ready', outcome: null, companyName: 'PLOMBERIE DU LAC', companyLabel: null, subjectLabel: null, town: 'TROYES', activity: '43.22A',
  leadId: 'l1', domain: 'plomberie-du-lac.example', match: 'siren', siteClass: 'faible', email: null, emailPage: null, score: 70, contactUntil: '2027-01-05',
  gaps: [{ title: 'Il a 130 avis.', detail: 'Vous n’en avez pas encore.' }], auditUrl: null,
  preview: { subject: 'Objet', html: '<p>Bonjour <a href="https://leads.example/desinscription/x">Ne plus recevoir</a></p><script>alert(1)</script>' },
  previewError: null, error: null, validatedAt: null, validatedBy: null, sentAt: null, outcomeAt: null, auditViewedAt: null, standing: null,
}
const render = (item: Partial<QueueMessage>) => renderToStaticMarkup(createElement(MessageQueue, { items: [{ ...ITEM, ...item }] }))

describe('la file montre l e-mail tel que le prospect le verra (P9c)', () => {
  it('dans un cadre ferme : ni script, ni lien qui s ouvre', () => {
    const html = render({})
    expect(html).toMatch(/<iframe[^>]* sandbox=""/)
    expect(html).not.toContain('<script>')
    expect(html).toContain('Il a 130 avis.')
  })

  it('sans rendu possible, dit pourquoi et ne se valide pas', () => {
    const html = render({ preview: null, previewError: 'aucun écart prouvé avec un concurrent', gaps: [] })
    expect(html).not.toContain('<iframe')
    expect(html).toContain('Impossible de préparer cet e-mail : aucun écart prouvé avec un concurrent.')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Valider/)
  })
})
