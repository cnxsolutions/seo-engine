// ─────────────────────────────────────────────────────────────────────────────
// Prospecting — reading more rows than the API gives at once
// ─────────────────────────────────────────────────────────────────────────────
//
// PostgREST answers 1,000 rows at most per request (`max_rows`, in
// supabase/config.toml and in the hosted project alike), and says nothing when
// it cuts: asking for 5,000 companies returned 1,000. A read that may go past
// it goes page by page. The query must have a total order — a tie between two
// pages would read one row twice and miss another.

/** Rows PostgREST returns at most per request. */
export const API_MAX_ROWS = 1_000

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

/** Up to `limit` rows, `API_MAX_ROWS` at a time; `what` names them in an error. */
export async function readPaged<T>(limit: number, what: string, page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = []
  while (rows.length < limit) {
    const from = rows.length
    const to = Math.min(limit, from + API_MAX_ROWS) - 1
    const { data, error } = await page(from, to)
    if (error) throw new Error(`${what} illisibles : ${error.message}`)
    const got = data ?? []
    rows.push(...got)
    if (got.length < to - from + 1) break
  }
  return rows
}
