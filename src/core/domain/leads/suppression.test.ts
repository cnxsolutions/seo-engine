import { describe, expect, it } from 'vitest'
import { normalizeEmail, normalizeSiren } from './suppression'

describe('normalizeEmail', () => {
  it('ramene une adresse a une seule ecriture : casse et espaces ne font pas deux personnes', () => {
    expect(normalizeEmail(' Contact@Plomberie-Martin.FR ')).toBe('contact@plomberie-martin.fr')
  })

  it('refuse ce qui n est pas une adresse', () => {
    for (const raw of ['', 'contact', 'contact@', '@plomberie.fr', 'contact@plomberie', 'con tact@plomberie.fr', 'a@b@c.fr']) {
      expect(normalizeEmail(raw), raw).toBeNull()
    }
  })
})

describe('normalizeSiren', () => {
  it('garde neuf chiffres, quelle que soit la facon de l ecrire', () => {
    expect(normalizeSiren('732 829 320')).toBe('732829320')
    expect(normalizeSiren('732.829.320')).toBe('732829320')
    expect(normalizeSiren('356000000')).toBe('356000000')
  })

  it('refuse un SIREN dont la cle ne tombe pas juste : une faute de frappe ne passe pas', () => {
    expect(normalizeSiren('732829321')).toBeNull()
  })

  it('refuse ce qui n a pas neuf chiffres', () => {
    for (const raw of ['', '73282932', '7328293200', '73282932A', '732-829-320']) {
      expect(normalizeSiren(raw), raw).toBeNull()
    }
  })
})
