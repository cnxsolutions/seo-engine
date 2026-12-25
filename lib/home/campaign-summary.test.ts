import { describe, expect, it } from 'vitest'
import { publicationModeOf, rhythmLabel } from './campaign-summary'

const NINE = 9 * 60

describe('rhythmLabel', () => {
  it('says how often and at what hour', () => {
    expect(rhythmLabel({ schedule_frequency: 'every_2_days' }, NINE)).toBe('une page tous les 2 jours, à 9 h')
    expect(rhythmLabel({ schedule_frequency: 'weekly' }, 14 * 60 + 30)).toBe('une page par semaine, à 14 h 30')
    expect(rhythmLabel({ schedule_frequency: undefined }, NINE)).toBe('une page par jour, à 9 h')
  })

  it('names the days chosen one by one', () => {
    expect(rhythmLabel({ schedule_frequency: 'custom', schedule_days: [1, 4] }, NINE)).toBe('une page le lundi et le jeudi, à 9 h')
    expect(rhythmLabel({ schedule_frequency: 'custom', schedule_days: [] }, NINE)).toBe('une page les jours choisis, à 9 h')
  })

  it('has no hour to give without a rhythm', () => {
    expect(rhythmLabel({ schedule_frequency: 'manual' }, NINE)).toBe('aucune page prévue d’avance')
  })
})

describe('publicationModeOf', () => {
  it('waits for the operator unless the campaign publishes by itself', () => {
    expect(publicationModeOf({ type: 'wordpress' }, { auto_publish: false, publish_status: 'publish' })).toBe('manuelle, après relecture')
    expect(publicationModeOf({ type: 'wordpress' }, { auto_publish: true, publish_status: 'draft' })).toBe('automatique, en brouillon WordPress')
    expect(publicationModeOf({ type: 'nextjs', auto_promote: true }, { auto_publish: true, publish_status: 'publish' })).toBe('automatique, en ligne directement')
    expect(publicationModeOf({ type: 'nextjs', auto_promote: false }, { auto_publish: true, publish_status: 'publish' })).toContain('à mettre en ligne vous-même')
  })
})
