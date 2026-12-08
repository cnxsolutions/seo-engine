// ─────────────────────────────────────────────────────────────────────────────
// GEN-5 — un contrôle qui plante garde la page, il ne la publie pas
// ─────────────────────────────────────────────────────────────────────────────
//
// La tâche de publication relance le contrôle juste avant d'envoyer une page.
// Quand ce contrôle plantait, elle publiait quand même (« publishing
// unchecked ») : une page que personne n'avait vérifiée partait chez le client.
// Ce test fait tourner la vraie tâche « publish » de cron.ts, ses dépendances
// remplacées par des doublures, et regarde ce qui part.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const published = vi.hoisted(() => [] as unknown[])
const updates = vi.hoisted(() => [] as Array<{ id: string; patch: Record<string, unknown> }>)
const jobLogs = vi.hoisted(() => [] as Array<Record<string, unknown>>)
const gate = vi.hoisted(() => vi.fn())

vi.mock('node-cron', () => ({ default: { schedule: vi.fn(), validate: () => true } }))
vi.mock('@/lib/supabase', () => ({
  createServiceClient: () => ({
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        jobLogs.push(row)
        return { error: null }
      },
    }),
  }),
}))
vi.mock('@/lib/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/db')>()),
  listPendingPublishGenerations: async () => [{
    id: 'gen-1',
    site_id: 'site-1',
    campaign_id: 'camp-1',
    page_type: 'child',
    content: '<h1>Coiffeur à Troyes</h1><p>Texte.</p>',
    page_payload: { title: 'Coiffeur à Troyes', slug: 'coiffeur-troyes', htmlContent: '<h1>Coiffeur à Troyes</h1><p>Texte.</p>' },
    site: { id: 'site-1', url: 'https://salon.example' },
    campaign: { publish_status: 'publish', target_length: 800 },
  }],
  updateGeneration: async (id: string, patch: Record<string, unknown>) => {
    updates.push({ id, patch })
  },
}))
vi.mock('./editorial', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./editorial')>()),
  claimGenerationForPublishing: async () => true,
}))
vi.mock('@/lib/pipeline', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/pipeline')>()),
  runPrePublishGate: gate,
}))
vi.mock('@/lib/publishing/publish', () => ({
  publishPage: async (input: unknown) => {
    published.push(input)
    return { outcome: { ok: true, live: true, pageUrl: 'https://salon.example/coiffeur-troyes/', notes: [], mode: 'wordpress' } }
  },
}))

const { triggerJob } = await import('./cron')

beforeEach(() => {
  published.length = 0
  updates.length = 0
  jobLogs.length = 0
  gate.mockReset()
})

describe('la tâche de publication (GEN-5)', () => {
  it('garde la page quand le contrôle plante, au lieu de la publier sans contrôle', async () => {
    gate.mockRejectedValue(new Error('lecture de l inventaire impossible'))

    await triggerJob('publish')

    expect(published).toEqual([])
    expect(updates).toContainEqual({ id: 'gen-1', patch: { status: 'generated' } })
    expect(jobLogs).toContainEqual(expect.objectContaining({
      job_type: 'publish',
      generation_id: 'gen-1',
      status: 'failed',
      error_message: 'Contrôle avant publication indisponible, page gardée : lecture de l inventaire impossible',
    }))
  })

  it('publie toujours une page que le contrôle accepte', async () => {
    gate.mockImplementation(async ({ page }: { page: unknown }) => ({
      page,
      publishable: true,
      reasons: [],
      warnings: [],
      degraded: [],
      durationMs: 1,
      gate: {},
      measurement: { measured: 600, declared: 600, target: 600 },
      links: { validated: true, injectedInline: 0, navigation: 0, kept: 0, removed: 0, removedHrefs: [], emptyRemoved: 0 },
    }))

    await triggerJob('publish')

    expect(published).toHaveLength(1)
  })
})
