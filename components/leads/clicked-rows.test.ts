import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rowState, shownRows } from './clicked-rows'

const READY = { id: 'm1', status: 'ready', outcome: null } as const
const OTHER = { id: 'm2', status: 'ready', outcome: null } as const

describe('shownRows — une ligne cliquee', () => {
  const clicked = new Map([[READY.id, rowState(READY)]])

  it('quitte la liste aussitot, elle seule', () => {
    expect(shownRows([READY, OTHER], clicked)).toEqual([OTHER])
  })

  it('valide, l e-mail se montre dans « Valides »', () => {
    expect(shownRows([{ ...READY, status: 'validated' }], clicked)).toHaveLength(1)
  })

  it('« A repondu » sur un e-mail envoye : la ligne revient avec sa suite', () => {
    const sent = { id: 'm3', status: 'sent', outcome: null } as const
    const gesture = new Map([[sent.id, rowState(sent)]])
    expect(shownRows([sent], gesture)).toEqual([])
    expect(shownRows([{ ...sent, outcome: 'replied' }], gesture)).toHaveLength(1)
  })
})

it('les ecrans de la prospection se relisent par useScreenRefresh, jamais par router.refresh() seul', () => {
  const bare = readdirSync(__dirname).filter((file) => file.endsWith('.tsx') && readFileSync(`${__dirname}/${file}`, 'utf8').includes('router.refresh()'))
  expect(bare).toEqual([])
})
