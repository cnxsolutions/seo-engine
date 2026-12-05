import { NextResponse } from 'next/server'
import { supabaseIndexRequestStore } from '@/lib/indexing/request-store'

/**
 * « Reprendre » — the Google session of the indexer is back in service.
 *
 * After a lost session or a security check, lib/indexing/request.ts sends no
 * request on any site and never retries by itself: the account at stake is the
 * owner's main one. Someone signs in again on the server
 * (docs/deploiement.md § 8.2), then presses « Reprendre » on the Indexation
 * screen. Behind the tool's access barrier (proxy.ts), like every /api route.
 */
export async function POST() {
  try {
    await supabaseIndexRequestStore.resumeSession(new Date())
    console.log('[demande-indexation] reprise manuelle de la session Google')
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[demande-indexation] reprise refusée', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'La reprise n’a pas pu être enregistrée. Réessayez dans un instant.' }, { status: 500 })
  }
}
