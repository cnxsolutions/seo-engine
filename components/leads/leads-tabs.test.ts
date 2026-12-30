import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { activeLeadsTab, LEADS_TABS } from './leads-tabs'

describe('les onglets de la prospection', () => {
  it('menent chacun a un ecran qui existe, et y sont allumes', () => {
    for (const { id, href } of LEADS_TABS) {
      expect(existsSync(join(resolve(__dirname, '../../app/(dashboard)'), href, 'page.tsx'))).toBe(true)
      expect(activeLeadsTab(href)).toBe(id)
      expect(activeLeadsTab(`${href}/`)).toBe(id)
    }
  })

  it('n en allument aucun ailleurs', () => {
    expect(activeLeadsTab('/horaires')).toBeNull()
    expect(activeLeadsTab('/leads/inconnu')).toBeNull()
  })
})
