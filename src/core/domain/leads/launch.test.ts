import { describe, expect, it } from 'vitest'
import type { AuditPlace } from './audit'
import { launchSteps, toolFor, type AuditLaunch } from './launch'

describe('toolFor — l outil du metier, d apres le code NAF', () => {
  it.each([
    ['43.22A', 'jobs'],
    ['81.21Z', 'jobs'],
    ['45.11Z', 'vehicles'],
    ['47.91B', 'shop'],
    ['49.41A', 'transport'],
    ['56.10A', 'orders'],
    ['85.53Z', 'training'],
    ['86.90E', 'appointments'],
    ['96.02A', 'appointments'],
    ['69.20Z', 'crm'],
  ])('%s → %s', (activity, tool) => {
    expect(toolFor(activity)).toBe(tool)
  })

  it('un code fourre-tout ne dit rien du metier : l outil que toute entreprise peut utiliser', () => {
    for (const activity of ['85.59A', '96.09Z', '82.99Z', '74.90B', null, '']) expect(toolFor(activity), String(activity)).toBe('crm')
  })

  it('qui ecrit des logiciels n en recoit pas en offre', () => {
    for (const activity of ['62.01Z', '63.11Z']) expect(toolFor(activity)).toBeNull()
  })
})

describe('launchSteps — ce qui doit etre pret le jour de l ouverture', () => {
  const launch: AuditLaunch = { announced: 'bientôt en ligne', noindex: false, words: 12, tool: 'crm' }
  const place = (outcome: AuditPlace['outcome']): AuditPlace => ({ query: 'plombier Troyes', outcome, rank: null, resultsRead: 57, readOn: '2026-12-30', own: null, leaders: [] })

  it('la fiche Google, sauf si Google le connait deja', () => {
    expect(launchSteps(launch, null)).toEqual(['profile', 'pages', 'reviews'])
    expect(launchSteps(launch, place('absent'))).toContain('profile')
    expect(launchSteps(launch, place('ranked'))).toEqual(['pages', 'reviews'])
  })

  it('cache a Google : l etape qui le leve', () => {
    expect(launchSteps({ ...launch, noindex: true }, null)).toEqual(['profile', 'pages', 'reviews', 'noindex'])
  })
})
