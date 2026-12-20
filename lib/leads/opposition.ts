// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — a prospect who said no, for good
// docs/cadrage-leads.md MAIL-3, MAIL-6, R1, R11, R14
// ─────────────────────────────────────────────────────────────────────────────
//
// An unsubscribe (the public page, P4), a spam report or Brevo's own
// unsubscribe (its webhook, P5) end the same way: the fingerprint of the
// address and the company's number go on the opposition list (031), which is
// never purged, and the address is erased from the prospect at once (R11).

import { createServiceClient } from '@/lib/supabase'
import { normalizeSiren, type SuppressionReason } from '@/src/core/domain/leads/suppression'
import { suppress } from './suppressions'

export interface OpposingProspect {
  id: string
  siren: string
  email: string | null
}

export async function oppose(prospect: OpposingProspect, reason: SuppressionReason): Promise<void> {
  // The list first: should the erasure fail, nothing will be sent to this address or company again anyway.
  if (prospect.email) await suppress('email', prospect.email, reason)
  // A number INSEE built without its check key (a few public bodies) cannot be listed; its address is.
  if (normalizeSiren(prospect.siren)) await suppress('siren', prospect.siren, reason)

  const { error } = await createServiceClient()
    .from('leads')
    .update({ email: null, email_page: null, opposed_at: new Date().toISOString() })
    .eq('id', prospect.id)
  // R14: the error is the database's, never the address.
  if (error) throw new Error(`opposition non enregistrée : ${error.message}`)
}
