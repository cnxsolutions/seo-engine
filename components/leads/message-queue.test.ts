import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { QueueMessage } from '@/lib/leads/messages'
import { MessageQueue } from './MessageQueue'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {}, push() {} }) }))

const ITEM: QueueMessage = {
  id: 'm1', step: 1, status: 'ready', outcome: null, companyName: 'PLOMBERIE DU LAC', companyLabel: null, subjectLabel: null, town: 'TROYES', activity: '43.22A',
  leadId: 'l1', domain: 'plomberie-du-lac.example', match: 'siren', siteClass: 'faible', email: null, emailPage: null, score: 70, contactUntil: '2027-01-05',
  launch: false, gaps: [{ title: 'Il a 130 avis.', detail: 'Vous n’en avez pas encore.' }], auditUrl: null,
  preview: { subject: 'Objet', html: '<p>Bonjour <a href="https://leads.example/desinscription/x">Ne plus recevoir</a></p><script>alert(1)</script>' },
  previewError: null, error: null, validatedAt: null, validatedBy: null, sentAt: null, outcomeAt: null, auditViewedAt: null, standing: null, standingNote: null, blockedNote: null,
}
const render = (item: Partial<QueueMessage>) => renderToStaticMarkup(createElement(MessageQueue, { items: [{ ...ITEM, ...item }] }))

describe('la file montre l e-mail tel que le prospect le verra (P9c)', () => {
  it('dans un cadre ferme : aucun script, et ses liens s ouvrent dans un autre onglet', () => {
    const html = render({})
    expect(html).toMatch(/<iframe[^>]* sandbox="allow-popups allow-popups-to-escape-sandbox"/)
    expect(html).not.toContain('<script>')
    expect(html).toContain('Il a 130 avis.')
  })

  it('sans rendu possible, dit pourquoi et ne se valide pas', () => {
    const html = render({ preview: null, previewError: 'aucun écart prouvé avec un concurrent', gaps: [] })
    expect(html).not.toContain('<iframe')
    expect(html).toContain('Impossible de préparer cet e-mail : aucun écart prouvé avec un concurrent.')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*Valider/)
  })

  it('pour un site en preparation, dit ce que l e-mail propose, et se valide (P10)', () => {
    const html = render({ launch: true, gaps: [{ title: 'Être trouvé dès l’ouverture', detail: 'Votre fiche Google.' }] })
    expect(html).toContain('Son site est en préparation : ce que l’e-mail lui propose')
    expect(html).not.toContain('Ce que son concurrent a de plus')
    expect(html).toContain('Valider')
  })

  it('dit quand sa place sera lue sur Google Maps', () => {
    expect(render({ standingNote: 'Sa place sur Google Maps sera lue demain à 13 h 20.' })).toContain('sera lue demain à 13 h 20')
  })

  it('un e-mail qui attend un nouvel audit dit pourquoi, et ne propose rien a valider (P9g)', () => {
    const html = render({ blockedNote: 'L’outil réessaie cette nuit à 1 h 30.', preview: null, auditUrl: 'https://leads.example/a/x' })
    expect(html).toContain('Audit à refaire')
    expect(html).toContain('L’outil réessaie cette nuit à 1 h 30.')
    for (const absent of ['>À valider<', 'Valider', 'Corriger', 'https://leads.example/a/x', 'Il a 130 avis.']) expect(html).not.toContain(absent)
    expect(html).toContain('Écarter…')
  })
})
