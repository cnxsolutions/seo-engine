/**
 * Automatic indexing module — notifies search engines immediately after publication.
 * Works for both WordPress and Next.js sites.
 *
 * Supports IndexNow (Bing, Yandex, Seznam, Naver). Google learns of a page from
 * the sitemap and from « Demander l'indexation » (lib/indexing, L10).
 *
 * WHAT WAS REMOVED, AND WHY
 *
 * `submitGooglePing` hit `https://www.google.com/ping?sitemap=…`. Google removed
 * that endpoint in June 2023; it answers 404. Every publication therefore made
 * one HTTP call that could only fail, and reported the failure as a real
 * indexing signal in `IndexingResult` — a metric of nothing. Sitemap submission
 * now belongs to `submitSitemap()` in @/lib/google/gsc, which uses the Search
 * Console API and needs an authenticated connection this module does not hold.
 *
 * The Google Indexing API went next (GEN-4, 08/12/2026). Every publication
 * submitted its URL there, while Google limits that API to JobPosting and
 * BroadcastEvent pages and withdraws access for any other use. In production it
 * was refused anyway (« Invalid keyData »): the call put the account at risk for
 * nothing.
 */

export interface IndexingResult {
  indexNow: { success: boolean; error?: string }
}

export interface IndexingOptions {
  pageUrl: string
  siteUrl: string
  indexNowKey?: string
}

/**
 * Submit a newly published URL to all search engines.
 * Call this immediately after a successful publish.
 */
export async function submitForIndexing(opts: IndexingOptions): Promise<IndexingResult> {
  const { pageUrl, siteUrl, indexNowKey } = opts

  const key = indexNowKey || process.env.INDEXNOW_KEY || ''

  const indexNowResult = key
    ? await submitIndexNow({ pageUrl, siteUrl, key })
    : { success: false, error: 'No IndexNow key configured' }

  return { indexNow: indexNowResult }
}

/**
 * What the search engines were told, as lines for the publication's notes.
 *
 * Before these lines the result was discarded, and nobody could say whether a
 * notification had left at all.
 */
export function describeIndexingResult(result: IndexingResult | null): string[] {
  if (!result) return []

  return [result.indexNow.success
    ? 'IndexNow : URL transmise'
    : `IndexNow : non transmise (${result.indexNow.error ?? 'erreur inconnue'})`]
}

/**
 * IndexNow alone, for pages already live that Google has not crawled yet — the
 * daily index check (lib/indexing/check.ts).
 *
 * Grouped by origin: IndexNow refuses a batch whose URLs do not all belong to
 * its `host`, and the key file is looked up on that same host.
 */
export async function submitIndexNowUrls(urls: readonly string[]): Promise<{ submitted: string[]; error?: string }> {
  const key = process.env.INDEXNOW_KEY || ''
  if (!key) return { submitted: [], error: 'INDEXNOW_KEY absente' }

  const byOrigin = new Map<string, string[]>()
  for (const url of urls) {
    let origin: string
    try {
      origin = new URL(url).origin
    } catch {
      continue
    }
    byOrigin.set(origin, [...(byOrigin.get(origin) ?? []), url])
  }

  const submitted: string[] = []
  const errors: string[] = []
  for (const [origin, group] of byOrigin) {
    const result = await submitIndexNowBatch({ urls: group, siteUrl: origin, key })
    if (result.success) submitted.push(...group)
    else errors.push(`${origin} : ${result.error ?? 'refus'}`)
  }

  return errors.length > 0 ? { submitted, error: errors.join(' ; ') } : { submitted }
}

// --- IndexNow ---

async function submitIndexNow(opts: { pageUrl: string; siteUrl: string; key: string }): Promise<{ success: boolean; error?: string }> {
  const { pageUrl, siteUrl, key } = opts
  const host = new URL(siteUrl).host

  try {
    const response = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${siteUrl.replace(/\/$/, '')}/${key}.txt`,
        urlList: [pageUrl],
      }),
    })

    if (response.ok || response.status === 202) {
      return { success: true }
    }
    return { success: false, error: `IndexNow HTTP ${response.status}` }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Network error' }
  }
}

async function submitIndexNowBatch(opts: { urls: string[]; siteUrl: string; key: string }): Promise<{ success: boolean; error?: string }> {
  const { urls, siteUrl, key } = opts
  const host = new URL(siteUrl).host

  try {
    const response = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${siteUrl.replace(/\/$/, '')}/${key}.txt`,
        urlList: urls,
      }),
    })

    if (response.ok || response.status === 202) {
      return { success: true }
    }
    return { success: false, error: `IndexNow batch HTTP ${response.status}` }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Network error' }
  }
}
