import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const status = vi.hoisted(() => ({ pending: false }))
vi.mock('next/link', () => ({ useLinkStatus: () => status }))

const { LinkPending } = await import('./LinkPending')
const render = () => renderToStaticMarkup(createElement(LinkPending))

describe('LinkPending — un clic se voit tout de suite (P9h)', () => {
  beforeEach(() => { status.pending = false })

  it('rien tant que rien ne charge', () => {
    expect(render()).toBe('')
  })

  it('un rond qui tourne, annoncé aux lecteurs d’écran, pendant que la page se lit', () => {
    status.pending = true
    expect(render()).toContain('role="status"')
    expect(render()).toContain('aria-label="Chargement"')
  })
})
