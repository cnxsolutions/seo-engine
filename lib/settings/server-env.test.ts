import { describe, expect, it } from 'vitest'
import { resolveGroup } from '@/src/core/domain/settings/groups'
import { serverValues } from './server-env'

describe('serverValues — prospection (P1)', () => {
  it('reste coupee tant que le serveur ne dit pas exactement « true »', () => {
    for (const flag of [undefined, '', 'TRUE', 'oui', '1', 'yes']) {
      expect(serverValues('prospection', { SIRENE_API_KEY: 'cle', LEADS_ENABLED: flag }).enabled, String(flag)).toBe(false)
    }
    expect(serverValues('prospection', { SIRENE_API_KEY: 'cle', LEADS_ENABLED: 'true' })).toEqual({ enabled: true, sireneKey: 'cle' })
  })

  it("sans cle Sirene, le groupe n'est configure nulle part : l'interrupteur seul ne lance rien", () => {
    const resolved = resolveGroup('prospection', null, serverValues('prospection', { LEADS_ENABLED: 'true' }))
    expect(resolved).toMatchObject({ source: 'none', values: {} })
  })
})
