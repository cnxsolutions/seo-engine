// Le connecteur Next.js rend un refus du publieur COMME un refus : c'est ce qui
// fait passer la ligne en `failed` avec son motif (publish.ts, puis la tache de
// publication differee) au lieu de la remettre en file tous les quarts d'heure.

import { describe, expect, it, vi } from 'vitest'
import type { GeneratedPage } from '@/lib/ai/openai'
import type { Site } from '@/lib/types'

vi.mock('@/lib/db', () => ({ listLiveEnginePages: vi.fn(async () => []) }))
vi.mock('@/lib/publishers/nextjs', () => ({
  publishToNextJs: vi.fn(async () => ({
    success: false,
    refusal: 'identifiants',
    error: 'GitHub refuse le jeton d’accès au dépôt cnxsolutions/app (GitHub 401: Bad credentials).',
  })),
}))

const { nextJsConnector } = await import('./nextjs')

describe('nextJsConnector — jeton refusé', () => {
  it('rend un refus « identifiants », rien d’écrit', async () => {
    const outcome = await nextJsConnector.publish({
      site: { id: 'site-1', type: 'nextjs', url: 'https://app.test', github_repo: 'cnxsolutions/app', github_token: 'x' } as Site,
      page: { slug: 'reservation' } as GeneratedPage,
      intent: 'publie',
    })

    expect(outcome).toMatchObject({
      ok: false,
      written: false,
      live: false,
      refusal: { kind: 'identifiants', message: expect.stringContaining('GitHub 401: Bad credentials') },
    })
    expect(outcome.error).toBeUndefined()
  })
})
