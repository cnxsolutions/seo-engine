// ─────────────────────────────────────────────────────────────────────────────
// What keeps a task from running, and when it last gave something
// ─────────────────────────────────────────────────────────────────────────────

import { indexerFromEnv } from '@/lib/indexing/requester'
import { supabaseIndexRequestStore } from '@/lib/indexing/request-store'
import { SENDING_OFF_TEXT } from '@/lib/leads/labels'
import { readSendingState } from '@/lib/leads/send'
import { prospectionSettings } from '@/lib/settings/values'
import { createServiceClient } from '@/lib/supabase'
import { pastDayLabel, pastMomentLabel } from './labels'
import type { ScheduleState, Stop } from './tasks'

/** The latest value of a column, or null before the first row. */
async function latest(table: string, column: string): Promise<string | null> {
  const { data, error } = await createServiceClient()
    .from(table)
    .select(column)
    .not(column, 'is', null)
    .order(column, { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`${table} illisible : ${error.message}`)
  return (data as Record<string, string> | null)?.[column] ?? null
}

async function browserStop(): Promise<Stop | undefined> {
  if (!indexerFromEnv()) return { reason: 'Le navigateur du serveur n’est pas installé', href: null }
  const { status } = await supabaseIndexRequestStore.session()
  return status === 'ok' ? undefined : { reason: 'Google demande de se reconnecter', href: '/dashboard' }
}

export async function readScheduleState(now: Date): Promise<ScheduleState> {
  const [settings, browser, sending, companies, places, audits, messages] = await Promise.all([
    prospectionSettings(),
    browserStop(),
    readSendingState(),
    latest('lead_collections', 'finished_at'),
    latest('lead_standings', 'read_on'),
    latest('lead_audits', 'audited_at'),
    latest('lead_messages', 'created_at'),
  ])
  const collecting: Stop | undefined = !settings.enabled
    ? { reason: 'La collecte est coupée', href: '/parametres' }
    : settings.sireneKey ? undefined : { reason: 'La clé de l’Insee manque', href: '/parametres' }
  const moment = (iso: string | null) => iso && pastMomentLabel(iso, now)
  return {
    stops: {
      prospecting: collecting,
      browser,
      sending: sending.off ? { reason: SENDING_OFF_TEXT[sending.off.reason].title, href: '/leads/envois' } : undefined,
    },
    last: {
      companies: moment(companies),
      // A day, without its hour.
      places: places && pastDayLabel(`${places}T12:00:00Z`, now),
      audits: moment(audits),
      messages: moment(messages),
    },
  }
}
