// ─────────────────────────────────────────────────────────────────────────────
// What the indexing request job reads and writes (migration 029)
// SEO Engine - Supabase adapter of lib/indexing/request.ts.
// ─────────────────────────────────────────────────────────────────────────────
//
// Like store.ts, every read a decision depends on THROWS: « the session could
// not be read » must never turn into « the session is fine ».

import { createServiceClient } from '@/lib/supabase'
import type { IndexRequestSessionStatus, PageRequestUpdate } from '@/src/core/domain/indexing/request'

export interface IndexRequestSession {
  status: IndexRequestSessionStatus
  detail: string | null
  changed_at: string
}

export interface RequestSite {
  siteId: string
  /** The Search Console property, for the logs. */
  property: string
  pausedUntil: string | null
}

export interface RequestPage {
  id: string
  url: string
  inspection_link: string
}

/** The port the job depends on; the Supabase implementation is below. */
export interface IndexRequestStore {
  session(): Promise<IndexRequestSession>
  blockSession(status: Exclude<IndexRequestSessionStatus, 'ok'>, detail: string | null, now: Date): Promise<void>
  /** « Reprendre », once someone has signed in again on the server. */
  resumeSession(now: Date): Promise<void>
  listSites(): Promise<RequestSite[]>
  /** Successful requests of a site since `since`: the daily cap counts them. */
  requestedSince(siteId: string, since: Date): Promise<string[]>
  /** Never-crawled pages of a site, out of their cooldown, engine pages first. */
  listCandidates(siteId: string, now: Date, limit: number): Promise<RequestPage[]>
  savePage(pageId: string, update: PageRequestUpdate): Promise<void>
  pauseSite(siteId: string, until: Date): Promise<void>
}

export const supabaseIndexRequestStore: IndexRequestStore = {
  async session() {
    const { data, error } = await createServiceClient()
      .from('index_request_session')
      .select('status, detail, changed_at')
      .eq('id', true)
      .maybeSingle()
    if (error) throw new Error(`index_request_session illisible : ${error.message}`)
    if (!data) throw new Error('index_request_session vide : la migration 029 a-t-elle été appliquée ?')
    return data as IndexRequestSession
  },

  async blockSession(status, detail, now) {
    const { error } = await createServiceClient()
      .from('index_request_session')
      .update({ status, detail, changed_at: now.toISOString() })
      .eq('id', true)
    if (error) throw new Error(`index_request_session : écriture refusée (${error.message})`)
  },

  async resumeSession(now) {
    const { error } = await createServiceClient()
      .from('index_request_session')
      .update({ status: 'ok', detail: null, changed_at: now.toISOString() })
      .eq('id', true)
    if (error) throw new Error(`index_request_session : écriture refusée (${error.message})`)
  },

  async listSites() {
    const { data, error } = await createServiceClient()
      .from('google_connections')
      .select('site_id, gsc_site_url, index_requests_paused_until')
      .not('site_id', 'is', null)
      .not('gsc_site_url', 'is', null)
      .order('site_id', { ascending: true })
    if (error) throw new Error(`google_connections illisible : ${error.message}`)
    return ((data ?? []) as Array<{ site_id: string; gsc_site_url: string; index_requests_paused_until: string | null }>).map((row) => ({
      siteId: row.site_id,
      property: row.gsc_site_url,
      pausedUntil: row.index_requests_paused_until,
    }))
  },

  async requestedSince(siteId, since) {
    const { data, error } = await createServiceClient()
      .from('page_indexing')
      .select('index_requested_at')
      .eq('site_id', siteId)
      .gte('index_requested_at', since.toISOString())
      .limit(50)
    if (error) throw new Error(`page_indexing illisible : ${error.message}`)
    return ((data ?? []) as Array<{ index_requested_at: string }>).map((row) => row.index_requested_at)
  },

  async listCandidates(siteId, now, limit) {
    const { data, error } = await createServiceClient()
      .from('page_indexing')
      .select('id, url, inspection_link')
      .eq('site_id', siteId)
      .eq('state', 'not_discovered')
      .not('inspection_link', 'is', null)
      .or(`next_index_request_at.is.null,next_index_request_at.lte."${now.toISOString()}"`)
      .order('priority', { ascending: true })
      .order('next_index_request_at', { ascending: true, nullsFirst: true })
      .order('url', { ascending: true })
      .limit(limit)
    if (error) throw new Error(`page_indexing illisible : ${error.message}`)
    return (data ?? []) as RequestPage[]
  },

  async savePage(pageId, update) {
    const { error } = await createServiceClient().from('page_indexing').update(update).eq('id', pageId)
    if (error) throw new Error(`page_indexing : écriture refusée (${error.message})`)
  },

  async pauseSite(siteId, until) {
    const { error } = await createServiceClient()
      .from('google_connections')
      .update({ index_requests_paused_until: until.toISOString() })
      .eq('site_id', siteId)
    if (error) throw new Error(`google_connections : écriture refusée (${error.message})`)
  },
}
