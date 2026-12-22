// ─────────────────────────────────────────────────────────────────────────────
// Proposer une fiche offre lue sur le site (M1, OFF-2)
// ─────────────────────────────────────────────────────────────────────────────
//
// Un appel au modèle, payant : POST, derrière proxy.ts, qui refuse aussi un
// envoi déclenché depuis un autre site. La proposition est RENDUE, pas écrite :
// rien n'est enregistré tant que l'opérateur ne l'a pas relue (décision 11).

import { NextRequest, NextResponse } from 'next/server'
import { getCampaignByIdSafe } from '@/lib/db'
import { PrefillUnavailableError, prefillOffer } from '@/lib/offer/prefill'

export async function POST(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const campaign = await getCampaignByIdSafe(id)
    if (!campaign) {
      return NextResponse.json({ error: 'Campagne introuvable' }, { status: 404 })
    }
    return NextResponse.json({ proposal: await prefillOffer(campaign) })
  } catch (error) {
    if (error instanceof PrefillUnavailableError) {
      return NextResponse.json({ error: error.message }, { status: 409 })
    }
    // Le détail (base, fournisseur d'IA) reste au journal du serveur.
    console.error('[fiche offre] pre-remplissage :', error)
    return NextResponse.json(
      { error: 'Le modèle n’a pas pu proposer de fiche. Réessayez dans quelques minutes, ou remplissez-la à la main.' },
      { status: 500 },
    )
  }
}
