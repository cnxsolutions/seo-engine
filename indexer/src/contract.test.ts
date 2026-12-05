// ─────────────────────────────────────────────────────────────────────────────
// Le moteur et l'indexer parlent la meme langue
//
// Deux processus, deux images : les reponses possibles et la version de
// Playwright sont ecrites deux fois. Ce test casse des que l'une derive.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INDEX_REQUEST_OUTCOMES } from '@/src/core/domain/indexing/request'
import { OUTCOMES } from './screen.ts'

function dependencyOf(path: string, section: 'dependencies' | 'devDependencies'): string | undefined {
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as Record<string, Record<string, string> | undefined>
  return manifest[section]?.['playwright-core']
}

describe('contrat moteur / indexer', () => {
  it('les memes reponses de part et d autre', () => {
    expect([...OUTCOMES].sort()).toEqual([...INDEX_REQUEST_OUTCOMES].sort())
  })

  it('la meme version de playwright-core, epinglee, pour les types et pour l image', () => {
    const image = dependencyOf('indexer/package.json', 'dependencies')
    expect(image).toMatch(/^\d+\.\d+\.\d+$/)
    expect(dependencyOf('package.json', 'devDependencies')).toBe(image)
  })
})
