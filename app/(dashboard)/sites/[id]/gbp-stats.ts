// ─────────────────────────────────────────────────────────────────────────────
// Les posts d'une fiche Google, comptés
//
// OÙ CES LECTURES DEVRAIENT VIVRE : lib/gbp/posts, aux côtés de la politique.
// Elles sont ici parce que ce module n'expose aucun compteur et n'appartient
// pas à ce lot. Elles ne décident RIEN — des nombres, aucune règle — donc les
// faire remonter plus tard ne déplacera aucune politique.
// ─────────────────────────────────────────────────────────────────────────────

import { createServiceClient } from '@/lib/supabase'

/**
 * Ce que le moteur a écrit sur cette fiche, et ce qui attend.
 *
 * Chaque nombre vient d'un comptage `head: true` : PostgREST plafonne un select
 * ordinaire à mille lignes et ne dit rien du reste, alors qu'un comptage exact
 * ne transfère aucune ligne et ne peut pas se tromper.
 */
export interface GbpPostStats {
  /** Posts du MOTEUR réellement en ligne. Les posts 'remote' sont comptés à part. */
  published: number
  lastPublishedAt: string | null
  /** Écrits, pas encore partis. */
  pending: number
  /** Ni partis ni refusés : le doute d'écriture, le seul état qui demande un humain. */
  uncertain: number
  /** Posts que le propriétaire a tapés lui-même, connus du corpus anti-duplication. */
  remoteKnown: number
}

const PENDING_STATUSES = ['pending', 'generating', 'generated', 'publishing']

/**
 * Ne jette jamais, ne blanchit jamais la page.
 *
 * `null` veut dire « nous n'avons pas pu compter », et l'appelant l'écrit tel
 * quel. C'est le cas normal tant que la migration 019 n'est pas appliquée : la
 * table n'existe pas, et le reste de l'écran — Search Console, la connexion,
 * la fiche — n'en dépend en rien.
 */
export async function readGbpPostStats(siteId: string): Promise<GbpPostStats | null> {
  try {
    const supabase = createServiceClient()
    const base = () => supabase.from('gbp_posts').select('id', { count: 'exact', head: true }).eq('site_id', siteId)

    const [published, pending, uncertain, remote, last] = await Promise.all([
      base().eq('source', 'engine').eq('status', 'published'),
      base().eq('source', 'engine').in('status', PENDING_STATUSES),
      base().eq('status', 'incertain'),
      base().eq('source', 'remote'),
      supabase
        .from('gbp_posts')
        .select('published_at')
        .eq('site_id', siteId)
        .eq('source', 'engine')
        .not('published_at', 'is', null)
        .order('published_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])

    // UN seul comptage en échec suffit à rendre `null` : une ligne où trois
    // nombres sur cinq sont justes et les deux autres à zéro se lit comme cinq
    // faits mesurés.
    for (const result of [published, pending, uncertain, remote]) {
      if (result.error) throw new Error(result.error.message)
    }

    return {
      published: published.count ?? 0,
      pending: pending.count ?? 0,
      uncertain: uncertain.count ?? 0,
      remoteKnown: remote.count ?? 0,
      // Une date manquante ne rend pas les quatre comptages faux : elle est
      // rendue nulle, et la ligne dit « date inconnue » sans effacer le nombre.
      lastPublishedAt: (last.data?.published_at as string | null | undefined) ?? null,
    }
  } catch (err) {
    console.error('[WARN] [gbp-stats] Comptage des posts de fiche impossible', {
      siteId,
      reason: err instanceof Error ? err.message : String(err),
    })
    return null
  }
}
