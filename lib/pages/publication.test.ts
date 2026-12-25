import { describe, expect, it } from 'vitest'
import { sentLabel } from './publication'

describe('what became of a page sent to the site', () => {
  it('says who can see it', () => {
    expect(sentLabel(200, { live: true }, 'online').title).toBe('Page publiée')
    expect(sentLabel(200, { live: false }, 'draft')).toMatchObject({ tone: 'good', title: 'Page enregistrée en brouillon sur le site' })
    expect(sentLabel(200, { live: false }, 'online')).toMatchObject({ tone: 'warning', body: 'Les visiteurs la verront quand le site se sera mis à jour.' })
  })

  it('gives the reasons of the control, never its codes', () => {
    const { title, body } = sentLabel(422, { error: 'Page refusée', rejected: { reasons: ['TITLE_NEAR_DUPLICATE: Titre quasi identique a celui de https://exemple.fr/devis/ (91 %)', 'LENGTH_BELOW_TARGET: 400 mots'] } }, 'online')
    expect(title).toBe('Page refusée au contrôle')
    expect(body).toBe('Son titre est presque le même que celui d’une page du site (/devis). Le texte est trop court.')
  })

  it('gives the reason of the site', () => {
    expect(sentLabel(422, { error: '/devis existe deja sur ce site (page 12, statut publish) et le moteur ne l\'a pas ecrite', refusal: 'occupe', written: false }, 'online'))
      .toEqual({ tone: 'critical', title: 'Page non publiée', body: 'Une page du site a déjà cette adresse (/devis).' })
    expect(sentLabel(500, { error: 'TypeError: fetch' }, 'online').body).toBe('Le site n’a pas répondu comme prévu. Réessayez dans un instant.')
  })

  it('never invites to send twice a page the site already has', () => {
    expect(sentLabel(422, { error: 'Gateway Timeout', written: true }, 'online').body).toMatch(/en double/)
    expect(sentLabel(409, { error: 'Publication impossible depuis le statut « published ».' }, 'online').tone).toBe('warning')
  })
})
