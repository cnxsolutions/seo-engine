import { NextResponse } from 'next/server'
import { z } from 'zod'
import { savePosting } from '@/lib/gbp/post-store'
import { linkProfile, profileOfSite } from '@/lib/gbp/profile-store'
import { readProfile } from '@/lib/gbp/profiles'
import { GESTURE_PROBLEMS } from '@/lib/gbp/state'

/**
 * /api/sites/<id>/profile — the Google profile of a site (F1).
 *
 *   PUT    { profileId }   links it; null keeps none. What was read stays.
 *   POST                   reads it now, in the server's Chrome: half a minute.
 *   PATCH  { posting, everyDays }   who writes its posts, and how often (F3).
 *
 *   404 { error }   no such profile, or none linked
 *   409 { error }   the profile belongs to another site
 *   503 { error }   Google did not show it: the reason in words
 */

type Context = { params: Promise<{ id: string }> }

const Choice = z.strictObject({ profileId: z.guid().nullable() })

/** Bounds of the base (019, 049). */
const Rhythm = z.strictObject({ posting: z.enum(['off', 'review', 'auto']), everyDays: z.int().min(3).max(30) })

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status })

function serverError(what: string, error: unknown) {
  console.error(`[fiches] ${what} :`, error instanceof Error ? error.message : error)
  return refuse(500, 'L’opération n’a pas abouti. Réessayez dans un instant.')
}

export async function PUT(req: Request, { params }: Context) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return refuse(404, 'Site introuvable.')
  const choice = Choice.safeParse(await req.json().catch(() => null))
  if (!choice.success) return refuse(400, 'Demande invalide.')
  try {
    const refusal = await linkProfile(id, choice.data.profileId)
    if (refusal === 'unknown') return refuse(404, 'Cette fiche n’est plus dans la liste. Relisez-la.')
    if (refusal === 'taken') return refuse(409, 'Cette fiche est déjà reliée à un autre site.')
    return NextResponse.json({ ok: true })
  } catch (error) {
    return serverError(`choix de la fiche du site ${id}`, error)
  }
}

export async function POST(_req: Request, { params }: Context) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return refuse(404, 'Site introuvable.')
  try {
    const profile = await profileOfSite(id)
    if (!profile) return refuse(404, 'Aucune fiche n’est reliée à ce site.')
    const outcome = await readProfile(profile)
    return outcome === 'ok' ? NextResponse.json({ ok: true }) : refuse(503, GESTURE_PROBLEMS[outcome])
  } catch (error) {
    return serverError(`lecture de la fiche du site ${id}`, error)
  }
}

export async function PATCH(req: Request, { params }: Context) {
  const { id } = await params
  if (!z.guid().safeParse(id).success) return refuse(404, 'Site introuvable.')
  const rhythm = Rhythm.safeParse(await req.json().catch(() => null))
  if (!rhythm.success) return refuse(400, 'Un post tous les 3 à 30 jours.')
  try {
    const profile = await profileOfSite(id)
    if (!profile) return refuse(404, 'Aucune fiche n’est reliée à ce site.')
    await savePosting(profile.id, rhythm.data.posting, rhythm.data.everyDays)
    return NextResponse.json({ ok: true })
  } catch (error) {
    return serverError(`rythme des posts du site ${id}`, error)
  }
}
