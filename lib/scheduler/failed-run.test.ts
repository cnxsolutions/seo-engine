import { describe, expect, it } from 'vitest'
import { failedRunUpdate } from './failed-run'

describe('failedRunUpdate', () => {
  it('rend l’adresse quand la page n’a jamais été écrite', () => {
    expect(failedRunUpdate(new Error('429 You have no credits remaining.'), false)).toEqual({
      status: 'failed',
      error_message: '429 You have no credits remaining.',
      slug: null,
    })
  })

  it('garde l’adresse d’une page écrite et stockée', () => {
    expect(failedRunUpdate(new Error('publication impossible'), true)).toEqual({
      status: 'failed',
      error_message: 'publication impossible',
    })
  })

  it('a toujours un motif', () => {
    expect(failedRunUpdate('???', false).error_message).toBe('Erreur scheduler')
  })
})
