import { describe, expect, it } from 'vitest'
import { frenchPhone, readSignature } from './signature'

describe('readSignature — qui signe, et comment l appeler', () => {
  it('lit un numero francais, de quelque facon qu il soit tape', () => {
    for (const typed of ['0123456789', '01 23 45 67 89', '01.23.45.67.89', '+33 1 23 45 67 89', '0033123456789']) expect(frenchPhone(typed), typed).toBe('123456789')
    for (const typed of ['', '01 23 45 67', '0023456789', '+32 1 23 45 67 89', 'appelez-moi']) expect(frenchPhone(typed), typed).toBeNull()
    expect(readSignature({ signatureName: '  Camille ', signaturePhone: '0123456789' })).toEqual({ name: 'Camille', phone: '01 23 45 67 89', dial: '+33123456789' })
  })

  it('il faut les deux', () => {
    expect(readSignature({})).toBeNull()
    expect(readSignature({ signatureName: 'Camille' })).toBeNull()
    expect(readSignature({ signatureName: ' ', signaturePhone: '0123456789' })).toBeNull()
  })
})
