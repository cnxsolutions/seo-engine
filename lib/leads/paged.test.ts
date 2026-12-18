import { describe, expect, it } from 'vitest'
import { API_MAX_ROWS, readPaged } from './paged'

/** A table of `size` rows behind an API that cuts every answer at API_MAX_ROWS. */
function table(size: number) {
  const asked: Array<[number, number]> = []
  const page = async (from: number, to: number) => {
    asked.push([from, to])
    const last = Math.min(to, from + API_MAX_ROWS - 1, size - 1)
    return { data: Array.from({ length: Math.max(0, last - from + 1) }, (_, i) => from + i), error: null }
  }
  return { page, asked }
}

describe('readPaged', () => {
  it('lit page apres page jusqu a la limite demandee', async () => {
    const { page, asked } = table(5_000)
    const rows = await readPaged(2_500, 'entreprises', page)
    expect(rows).toHaveLength(2_500)
    expect(new Set(rows).size).toBe(2_500)
    expect(asked).toEqual([[0, 999], [1_000, 1_999], [2_000, 2_499]])
  })

  it('s arrete a la premiere page incomplete', async () => {
    const { page, asked } = table(1_200)
    expect(await readPaged(5_000, 'entreprises', page)).toHaveLength(1_200)
    expect(asked).toEqual([[0, 999], [1_000, 1_999]])
  })

  it('une table vide coute une requete', async () => {
    const { page, asked } = table(0)
    expect(await readPaged(5_000, 'entreprises', page)).toEqual([])
    expect(asked).toHaveLength(1)
  })

  it('une erreur nomme ce qui n a pas pu etre lu', async () => {
    await expect(readPaged(10, 'entreprises', async () => ({ data: null, error: { message: 'délai dépassé' } }))).rejects.toThrow(
      'entreprises illisibles : délai dépassé',
    )
  })
})
