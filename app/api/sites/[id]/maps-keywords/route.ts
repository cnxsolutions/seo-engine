import { NextResponse } from 'next/server'
import { z } from 'zod'
import { AiOutputError } from '@/lib/ai/openai'
import { cleanKeyword, NothingToReadError, proposeKeywords } from '@/lib/gbp/keyword-proposals'
import { areaOf } from '@/lib/gbp/maps-state'
import { followKeywords, mapsProfileOfSite, saveArea, storeProposals } from '@/lib/gbp/maps-store'
import { MAX_KEYWORD_LENGTH, MAX_TRACKED_KEYWORDS } from '@/src/core/domain/gbp/ranking'

/**
 * /api/sites/<id>/maps-keywords — the searches followed on Google Maps (F2).
 *
 *   POST                                  proposes some, service by service (half a minute)
 *   PUT { keywords, added, area }         the whole choice, and the town they are seen from
 *
 *   404 { error }   no profile linked to this site
 *   422 { error }   nothing was read of the site yet, or too many are ticked
 */

type Context = { params: Promise<{ id: string }> }

const Choice = z.strictObject({
  keywords: z.array(z.guid()).max(200),
  added: z.array(z.string().max(MAX_KEYWORD_LENGTH)).max(MAX_TRACKED_KEYWORDS),
  area: z.string().trim().max(120),
})

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status })
const NO_PROFILE = 'Aucune fiche n’est reliée à ce site.'
const TOO_MANY = `${MAX_TRACKED_KEYWORDS} mots-clés au plus : décochez-en avant d’en ajouter.`

function serverError(what: string, error: unknown) {
  console.error(`[maps] ${what} :`, error instanceof Error ? error.message : error)
  return refuse(500, 'L’opération n’a pas abouti. Réessayez dans un instant.')
}

const profileOf = async (id: string) => (z.guid().safeParse(id).success ? mapsProfileOfSite(id) : null)

export async function POST(_req: Request, { params }: Context) {
  const { id } = await params
  try {
    const profile = await profileOf(id)
    if (!profile) return refuse(404, NO_PROFILE)
    const proposals = await proposeKeywords({ ...profile, site_id: id })
    if (proposals.length === 0) return refuse(422, 'Rien d’utilisable n’est sorti de la lecture du site. Réessayez, ou écrivez vos mots-clés.')
    await storeProposals(profile.id, proposals)
    return NextResponse.json({ proposed: proposals.length })
  } catch (error) {
    if (error instanceof NothingToReadError) return refuse(422, 'Aucune page du site n’a encore été lue : lancez sa lecture dans Réglages.')
    if (error instanceof AiOutputError) return refuse(502, 'La réponse reçue n’est pas utilisable. Réessayez.')
    return serverError(`mots-clés proposés du site ${id}`, error)
  }
}

export async function PUT(req: Request, { params }: Context) {
  const { id } = await params
  const choice = Choice.safeParse(await req.json().catch(() => null))
  if (!choice.success) return refuse(400, 'Demande invalide.')
  const { keywords, added, area } = choice.data
  if (keywords.length > MAX_TRACKED_KEYWORDS) return refuse(422, TOO_MANY)
  try {
    const profile = await profileOf(id)
    if (!profile) return refuse(404, NO_PROFILE)
    if ((await followKeywords(profile.id, keywords, added.flatMap((text) => cleanKeyword(text) ?? []))) === 'too_many') return refuse(422, TOO_MANY)
    if (area && area !== areaOf(profile)) await saveArea(profile.id, area)
    return NextResponse.json({ ok: true })
  } catch (error) {
    return serverError(`mots-clés suivis du site ${id}`, error)
  }
}
