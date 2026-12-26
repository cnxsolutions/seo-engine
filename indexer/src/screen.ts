// ─────────────────────────────────────────────────────────────────────────────
// What Search Console's screens say — read as visible text, pure
// SEO Engine indexer - The answer to « Demander l'indexation », in six words.
// ─────────────────────────────────────────────────────────────────────────────
//
// The screen follows the Google account's language: every pattern reads French
// and English. The texts below are the ones seen on 2026-12-05 (essai L10),
// e.g. « Indexing requested — URL was added to a priority crawl queue ».

/** The contract with the engine (src/core/domain/indexing/request.ts). */
export type Outcome = 'requested' | 'not_offered' | 'quota' | 'login_required' | 'challenge' | 'failed'

export const OUTCOMES: readonly Outcome[] = ['requested', 'not_offered', 'quota', 'login_required', 'challenge', 'failed']

export interface Answer {
  outcome: Outcome
  /** What Google showed, shortened: for the engine's logs and screen. */
  detail: string | null
}

const INSPECTION_LINK = /^https:\/\/search\.google\.com\/search-console\/inspect\?/

/** The button of the URL Inspection screen (« Page changed? REQUEST INDEXING »). */
export const REQUEST_BUTTON = /demander (une |l['’])indexation|request indexing/i

const REQUESTED = /indexation demandée|indexing requested|file d['’]attente.{0,40}prioritaire|priority crawl queue/i
const QUOTA = /quota/i
/** « During live testing, indexing issues were detected with the URL »: gone, noindex, redirected… */
const REJECTED = /indexing request rejected|demande d['’]indexation (refusée|rejetée)/i
const CHALLENGE = /captcha|unusual traffic|activité inhabituelle|not a robot|pas un robot|verify it['’]s you|confirm it['’]s you|vérifi(ez|er) (votre identité|qu['’]il s['’]agit)|confirme[rz] (votre identité|qu['’]il s['’]agit)/i
/** Google's own 404 (a stale link), or a property the account cannot open. */
const NOT_OFFERED = /that['’]s an error|requested url was not found|you don['’]t have access|vous n['’]avez pas accès/i

const SIGN_IN_HOST = 'accounts.google.com'

/** Captcha, « unusual traffic » or an identity check, on any Google screen. */
export function isChallenge(text: string): boolean {
  return CHALLENGE.test(text)
}

export function isInspectionLink(link: unknown): link is string {
  return typeof link === 'string' && link.length <= 1000 && INSPECTION_LINK.test(link)
}

/** Google sent the browser to its sign-in page: the session is gone. */
export function isSignInPage(url: string): boolean {
  try {
    return new URL(url).hostname === SIGN_IN_HOST
  } catch {
    return false
  }
}

/** One visible dialog after the click. `null` while Google is still testing the live URL. */
export function classifyDialog(text: string): Answer | null {
  if (CHALLENGE.test(text)) return { outcome: 'challenge', detail: excerpt(text) }
  if (QUOTA.test(text)) return { outcome: 'quota', detail: excerpt(text) }
  if (REQUESTED.test(text)) return { outcome: 'requested', detail: excerpt(text) }
  if (REJECTED.test(text)) return { outcome: 'not_offered', detail: excerpt(text) }
  return null
}

/**
 * Every visible dialog, each read on its own: the side menu of Search Console
 * is a dialog too, always visible, and would bury Google's answer in the
 * detail. A challenge anywhere wins, then the quota, then the request, then its
 * refusal.
 */
export function classifyDialogs(texts: readonly string[]): Answer | null {
  const answers = texts.map(classifyDialog).filter((answer): answer is Answer => answer !== null)
  for (const outcome of ['challenge', 'quota', 'requested', 'not_offered'] as const) {
    const answer = answers.find((candidate) => candidate.outcome === outcome)
    if (answer) return answer
  }
  return null
}

/**
 * The page showed no « Request indexing » button. A captcha or identity check
 * stops everything; a 404 or a closed property is « not offered »; anything
 * else is an unknown screen, tried again tomorrow.
 */
export function classifyScreenWithoutButton(text: string): Answer {
  if (CHALLENGE.test(text)) return { outcome: 'challenge', detail: excerpt(text) }
  if (NOT_OFFERED.test(text)) return { outcome: 'not_offered', detail: excerpt(text) }
  return { outcome: 'failed', detail: `Écran inattendu : ${excerpt(text)}` }
}

/** Material icon names (« check_circle ») and line breaks out, 300 characters at most. */
export function excerpt(text: string): string {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^[a-z]+(_[a-z]+)+$/.test(line))
    .join(' ')
    .slice(0, 300)
}
