// GET /api/generations/[id]/research (SERP-7) — la fiche d'une page, et rien de
// la base dans une erreur.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/serp/generation-research', () => ({ readGenerationResearch: vi.fn() }))

const { readGenerationResearch } = await import('@/lib/serp/generation-research')
const { GET } = await import('./route')

const ID = '6f1c2b0e-8d4a-4c5e-9b7a-2f3e4d5c6b7a'
const call = (id: string) => GET(new Request(`http://localhost/api/generations/${id}/research`), { params: Promise.resolve({ id }) })

describe('GET /api/generations/[id]/research', () => {
  beforeEach(() => {
    vi.mocked(readGenerationResearch).mockReset()
  })

  it('rend la fiche et la couverture', async () => {
    vi.mocked(readGenerationResearch).mockResolvedValue({ sheet: null, coverage: null })
    const response = await call(ID)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ sheet: null, coverage: null })
    expect(readGenerationResearch).toHaveBeenCalledWith(ID)
  })

  it('un identifiant qui n’en est pas un : 404, sans lire la base', async () => {
    const response = await call('42; drop table generations')
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'Rédaction introuvable.' })
    expect(readGenerationResearch).not.toHaveBeenCalled()
  })

  it('une génération inconnue : 404', async () => {
    vi.mocked(readGenerationResearch).mockResolvedValue(null)
    expect((await call(ID)).status).toBe(404)
  })

  it('une panne de la base : 500, et le message de la base reste dans le journal', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(readGenerationResearch).mockRejectedValue(new Error('relation "generations" does not exist'))
    const response = await call(ID)
    expect(response.status).toBe(500)
    const body = JSON.stringify(await response.json())
    expect(body).toContain('Lecture de la fiche impossible')
    expect(body).not.toMatch(/relation|generations/)
    quiet.mockRestore()
  })
})
