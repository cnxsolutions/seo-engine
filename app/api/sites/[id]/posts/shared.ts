import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabasePostStore, type PostingProfile } from '@/lib/gbp/post-store'
import { ownerProblems } from '@/src/core/domain/gbp/posting'

export const refuse = (status: number, error: string) => NextResponse.json({ error }, { status })

export function serverError(what: string, error: unknown) {
  console.error(`[posts] ${what} :`, error instanceof Error ? error.message : error)
  return refuse(500, 'L’opération n’a pas abouti. Réessayez dans un instant.')
}

export const NO_PROFILE = 'Aucune fiche n’est reliée à ce site.'
export const MOVED = 'Ce post n’est plus modifiable. Rechargez la page.'

export const isId = (value: string) => z.guid().safeParse(value).success

export async function postingProfileOf(siteId: string): Promise<(PostingProfile & { site_id: string }) | null> {
  if (!isId(siteId)) return null
  const profile = (await supabasePostStore.linked()).find(({ site_id: site }) => site === siteId)
  return profile ? { ...profile, site_id: siteId } : null
}

const Text = z.strictObject({ text: z.string().max(5_000) })

/** The text as typed, or what is wrong with it. */
export async function readText(req: Request): Promise<{ text: string } | { problem: string }> {
  const body = Text.safeParse(await req.json().catch(() => null))
  if (!body.success) return { problem: 'Demande invalide.' }
  const text = body.data.text.trim()
  const [problem] = ownerProblems(text)
  if (problem === 'empty') return { problem: 'Ce post est vide.' }
  if (problem) return { problem: 'Ce post est trop long : Google s’arrête à 1 500 caractères.' }
  return { text }
}
