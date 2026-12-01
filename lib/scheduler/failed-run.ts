// ─────────────────────────────────────────────────────────────────────────────
// What a failed run writes on its generation row
// SEO Engine - A run that wrote nothing gives its address back.
// ─────────────────────────────────────────────────────────────────────────────
//
// The address of a page is reserved before the first token (reserveSlug). A
// 'failed' row keeps its slug in the site inventory — rightly, when the page
// was written: it is stored, a human may still publish it. A run that died
// before writing anything holds the address for nothing, and on 30/11 that was
// fatal: the first two attempts of a slot, killed by an empty OpenAI account,
// held two addresses, and the third was refused « address already occupied » —
// by its own attempts.

import type { Generation } from '@/lib/types'

export function failedRunUpdate(
  error: unknown,
  contentStored: boolean,
): Pick<Generation, 'status' | 'error_message' | 'slug'> {
  return {
    status: 'failed',
    error_message: error instanceof Error ? error.message : 'Erreur scheduler',
    ...(contentStored ? {} : { slug: null }),
  }
}
