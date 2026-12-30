import { describe, expect, it } from 'vitest'
import { saveReadings, type StoredSiteReading } from './sites'

const reading = (domain: string): StoredSiteReading => ({
  domain, siteClass: 'faible', siteUrl: `https://${domain}/`, sirensFound: [], email: null, emailPage: null, nameSeen: true, addressSeen: null,
})

/** A base that refuses a whole write as soon as one reading of `bad` still carries its values. */
function base(bad: readonly string[]) {
  const kept = new Map<string, StoredSiteReading>()
  const sizes: number[] = []
  const write = async (batch: readonly StoredSiteReading[]) => {
    sizes.push(batch.length)
    if (batch.some((entry) => bad.includes(entry.domain) && entry.siteUrl !== null)) return 'refused' as const
    for (const entry of batch) kept.set(entry.domain, entry)
    return 'saved' as const
  }
  return { kept, sizes, write }
}

describe('saveReadings', () => {
  const all = Array.from({ length: 600 }, (_, index) => reading(`site-${index}.fr`))

  it('ecrit par lots quand rien n est refuse', async () => {
    const { kept, sizes, write } = base([])
    expect(await saveReadings(all, write)).toEqual([])
    expect(sizes).toEqual([500, 100])
    expect(kept.size).toBe(600)
  })

  it('une lecture refusee ne perd que la sienne : gardee comme lue, sans rien en dire', async () => {
    const { kept, sizes, write } = base(['site-307.fr', 'site-599.fr'])
    expect(await saveReadings(all, write)).toEqual(['site-307.fr', 'site-599.fr'])
    expect(kept.size).toBe(600)
    expect(kept.get('site-306.fr')).toEqual(reading('site-306.fr'))
    expect(kept.get('site-307.fr')).toEqual({
      domain: 'site-307.fr', siteClass: null, siteUrl: null, sirensFound: [], email: null, emailPage: null, nameSeen: null, addressSeen: null,
    })
    expect(sizes.length).toBeLessThan(45)
  })

  it('une base qui ne repond plus arrete tout, sans decouper', async () => {
    let writes = 0
    const down = async () => {
      writes += 1
      throw new Error('lectures non enregistrées : connexion perdue')
    }
    await expect(saveReadings(all, down)).rejects.toThrow('connexion perdue')
    expect(writes).toBe(1)
  })
})
