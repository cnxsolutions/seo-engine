// ─────────────────────────────────────────────────────────────────────────────
// Le moteur et l'indexer parlent la meme langue
//
// Deux processus, deux images : les reponses possibles et la version de
// Playwright sont ecrites deux fois. Ce test casse des que l'une derive.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INDEX_REQUEST_OUTCOMES } from '@/src/core/domain/indexing/request'
import { MAX_POST_LENGTH as ENGINE_POST_LENGTH, type OnlinePost as EnginePost } from '@/src/core/domain/gbp/posting'
import { PROFILE_OUTCOMES as ENGINE_PROFILE_OUTCOMES } from '@/src/core/domain/gbp/profile'
import {
  MAPS_OUTCOMES as ENGINE_MAPS_OUTCOMES, MAX_KEYWORD_LENGTH as ENGINE_KEYWORD_LENGTH, MAX_KEYWORDS_PER_CALL as ENGINE_KEYWORDS_PER_CALL,
} from '@/src/core/domain/gbp/ranking'
import { MAX_PLANNER_SEED_LENGTH, MAX_PLANNER_SEEDS, PLANNER_OUTCOMES as ENGINE_PLANNER_OUTCOMES } from '@/src/core/domain/keywords/planner'
import { MAPS_OUTCOMES, MAX_KEYWORD_LENGTH, MAX_KEYWORDS_PER_CALL } from './maps-screen.ts'
import { MAX_SEED_LENGTH, MAX_SEEDS, PLANNER_OUTCOMES } from './planner-screen.ts'
import { MAX_POST_LENGTH, type OnlinePost } from './post-screen.ts'
import { PROFILE_OUTCOMES } from './profile-screen.ts'
import { OUTCOMES } from './screen.ts'

function dependencyOf(path: string, section: 'dependencies' | 'devDependencies'): string | undefined {
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as Record<string, Record<string, string> | undefined>
  return manifest[section]?.['playwright-core']
}

describe('contrat moteur / indexer', () => {
  it('les memes reponses de part et d autre', () => {
    expect([...OUTCOMES].sort()).toEqual([...INDEX_REQUEST_OUTCOMES].sort())
  })

  it('les memes reponses du planificateur, et le meme nombre de graines', () => {
    expect([...PLANNER_OUTCOMES].sort()).toEqual([...ENGINE_PLANNER_OUTCOMES].sort())
    expect(MAX_SEEDS).toBe(MAX_PLANNER_SEEDS)
    expect(MAX_SEED_LENGTH).toBe(MAX_PLANNER_SEED_LENGTH)
  })

  it('les memes reponses pour les fiches Google', () => {
    expect([...PROFILE_OUTCOMES].sort()).toEqual([...ENGINE_PROFILE_OUTCOMES].sort())
  })

  it('les memes reponses de Google Maps, et autant de mots-cles par demande', () => {
    expect([...MAPS_OUTCOMES].sort()).toEqual([...ENGINE_MAPS_OUTCOMES].sort())
    expect(MAX_KEYWORDS_PER_CALL).toBe(ENGINE_KEYWORDS_PER_CALL)
    expect(MAX_KEYWORD_LENGTH).toBe(ENGINE_KEYWORD_LENGTH)
  })

  it('les memes posts, et la meme longueur au plus', () => {
    expect(MAX_POST_LENGTH).toBe(ENGINE_POST_LENGTH)
    const states: Record<OnlinePost['state'], EnginePost['state']> = { online: 'online', pending: 'pending', refused: 'refused' }
    expect(Object.keys(states)).toHaveLength(3)
  })

  it('la meme version de playwright-core, epinglee, pour les types et pour l image', () => {
    const image = dependencyOf('indexer/package.json', 'dependencies')
    expect(image).toMatch(/^\d+\.\d+\.\d+$/)
    expect(dependencyOf('package.json', 'devDependencies')).toBe(image)
  })
})
