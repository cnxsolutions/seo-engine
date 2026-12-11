import { afterEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ inValues: [] as string[][], upserts: [] as unknown[], rows: [] as { kind: string; value: string }[] }))

vi.mock('@/lib/supabase', () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({
        in: async (_column: string, values: string[]) => {
          calls.inValues.push(values)
          return { data: calls.rows, error: null }
        },
      }),
      upsert: async (row: unknown) => {
        calls.upserts.push(row)
        return { error: null }
      },
    }),
  }),
}))

import { emailFingerprint, isSuppressed, suppress } from './suppressions'

afterEach(() => {
  calls.inValues = []
  calls.upserts = []
  calls.rows = []
})

describe('emailFingerprint', () => {
  it('donne la meme empreinte a une adresse ecrite autrement, jamais l adresse en clair', async () => {
    const a = await emailFingerprint('Contact@Plomberie-Martin.fr')
    const b = await emailFingerprint(' contact@plomberie-martin.fr ')
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(a).not.toContain('plomberie')
  })

  it('ne rend rien pour ce qui n est pas une adresse', async () => {
    expect(await emailFingerprint('contact')).toBeNull()
  })
})

describe('isSuppressed', () => {
  it('trouve une opposition enregistree sous une autre ecriture de l adresse', async () => {
    calls.rows = [{ kind: 'email', value: (await emailFingerprint('contact@plomberie-martin.fr')) ?? '' }]
    expect(await isSuppressed({ email: 'CONTACT@plomberie-martin.fr' })).toBe(true)
  })

  it('trouve l opposition de l entreprise entiere par son SIREN', async () => {
    calls.rows = [{ kind: 'siren', value: '732829320' }]
    expect(await isSuppressed({ email: 'contact@plomberie-martin.fr', siren: '732 829 320' })).toBe(true)
  })

  it('ne lit rien quand il n y a rien de valide a chercher', async () => {
    expect(await isSuppressed({ email: 'pas-une-adresse', siren: '123' })).toBe(false)
    expect(calls.inValues).toEqual([])
  })

  it('ne confond pas une empreinte et un SIREN', async () => {
    calls.rows = [{ kind: 'email', value: '732829320' }]
    expect(await isSuppressed({ siren: '732829320' })).toBe(false)
  })
})

describe('suppress', () => {
  it('enregistre l empreinte, pas l adresse', async () => {
    await suppress('email', 'Contact@Plomberie-Martin.fr', 'opposition')
    const row = calls.upserts[0] as { kind: string; value: string; reason: string }
    expect(row.kind).toBe('email')
    expect(row.value).toBe(await emailFingerprint('contact@plomberie-martin.fr'))
    expect(JSON.stringify(row)).not.toContain('plomberie')
  })

  it('refuse une valeur qu on ne pourrait plus retrouver', async () => {
    await expect(suppress('email', 'contact', 'manuel')).rejects.toThrow('adresse e-mail invalide')
    await expect(suppress('siren', '732829321', 'manuel')).rejects.toThrow('SIREN invalide')
    expect(calls.upserts).toEqual([])
  })
})
