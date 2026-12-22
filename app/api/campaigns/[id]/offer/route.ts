// ─────────────────────────────────────────────────────────────────────────────
// La fiche offre d'une campagne (M1, OFF-1) — lire, enregistrer, valider
// ─────────────────────────────────────────────────────────────────────────────
//
// Route de l'opérateur, derrière proxy.ts. Le corps est relu par le domaine
// (src/core/domain/offer/profile.ts) : bornes et nettoyage s'appliquent ici,
// quoi que le formulaire ait envoyé. `validate: true` exige une fiche complète
// et la rend lisible par la génération ; `false` l'enregistre en brouillon, et
// une fiche validée qu'on réenregistre ainsi cesse d'être lue.

import { NextRequest, NextResponse } from 'next/server'
import { getCampaignByIdSafe } from '@/lib/db'
import { getOfferProfile, saveOfferProfile } from '@/lib/offer/repository'
import { normalizeOfferFields, validationProblems } from '@/src/core/domain/offer/profile'

type Context = { params: Promise<{ id: string }> }

/** Le détail va au journal du serveur ; l'écran reçoit une phrase, sans rien de la base. */
function serverError(error: unknown) {
  console.error('[fiche offre] route :', error)
  return NextResponse.json({ error: 'La fiche n’a pas pu être lue ou enregistrée. Réessayez dans quelques minutes.' }, { status: 500 })
}

export async function GET(_req: NextRequest, context: Context) {
  try {
    const { id } = await context.params
    if (!(await getCampaignByIdSafe(id))) {
      return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })
    }
    return NextResponse.json({ offer: await getOfferProfile(id) })
  } catch (error) {
    return serverError(error)
  }
}

export async function PUT(req: NextRequest, context: Context) {
  try {
    const { id } = await context.params
    const payload: unknown = await req.json().catch(() => null)
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return NextResponse.json({ error: 'Corps de requête invalide.' }, { status: 400 })
    }
    const body = payload as { fields?: unknown; validate?: unknown }
    if (typeof body.validate !== 'boolean') {
      return NextResponse.json({ error: 'Champ invalide : validate — booléen attendu' }, { status: 400 })
    }

    if (!(await getCampaignByIdSafe(id))) {
      return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })
    }

    const fields = normalizeOfferFields(body.fields)
    if (body.validate) {
      const problems = validationProblems(fields)
      if (problems.length > 0) {
        return NextResponse.json({ error: problems.join(' ') }, { status: 400 })
      }
    }

    return NextResponse.json({ success: true, offer: await saveOfferProfile(id, fields, body.validate) })
  } catch (error) {
    return serverError(error)
  }
}
