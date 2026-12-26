import { NextResponse } from 'next/server'
import { refreshProfiles } from '@/lib/gbp/profiles'
import { GESTURE_PROBLEMS } from '@/lib/gbp/state'

/**
 * POST /api/gbp/profiles — « Chercher les fiches »: reads, in the server's
 * Chrome, the list of the Google profiles the account manages (F1). Ten
 * seconds, a minute more when Chrome is taken.
 *
 *   200 { ok }      the list is up to date
 *   503 { error }   it could not be read: the reason in words
 */
export async function POST() {
  try {
    const outcome = await refreshProfiles()
    if (outcome === 'ok') return NextResponse.json({ ok: true })
    return NextResponse.json({ error: GESTURE_PROBLEMS[outcome] }, { status: 503 })
  } catch (error) {
    console.error('[fiches] liste :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'La liste des fiches n’a pas pu être enregistrée. Réessayez dans un instant.' }, { status: 500 })
  }
}
