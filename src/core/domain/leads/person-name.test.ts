import { describe, expect, it } from 'vitest'
import { publicName } from './person-name'

describe('publicName — une enseigne qui est une personne ne se montre pas (A8)', () => {
  it.each(['Marie Exemple', 'EXEMPLE Jean-Luc Plomberie', 'Cabinet Philippe Exemple, expert-comptable', 'Hélène E. Avocat'])('cache « %s »', (sign) => {
    expect(publicName(sign)).toBeNull()
  })

  it.each(['MPCS', 'Alpha Plomberie', 'Fiduciaire de France', 'Cabinet Exemple & Associés', 'Garage Saint-Martin', 'Boulangerie Ste Anne'])('montre « %s »', (sign) => {
    expect(publicName(sign)).toBe(sign)
  })
})
