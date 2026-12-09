// ─────────────────────────────────────────────────────────────────────────────
// Measured Word Count
// SEO Engine - Post-generation pipeline
// The only place where a page's length is a measurement instead of a claim
// ─────────────────────────────────────────────────────────────────────────────
//
// `estimatedWordCount` is written by the model itself and copied verbatim by
// `normalizeResponse` (lib/ai/page-types.ts). Nothing ever compared it to the
// HTML it describes, so a page half the requested length shipped announcing the
// requested length. Everything below counts what is actually in the document.

import type { PageType } from '@/lib/types'

/** Content of these elements is markup or data, never prose. */
const NON_PROSE_ELEMENTS = ['script', 'style', 'template', 'noscript', 'svg']

/**
 * Entities frequent enough in French copy to change a word count.
 *
 * `&nbsp;` is the one that matters: it glues two words into one token, and the
 * generators emit it before every `:` `!` `?` `»`. The rest are decoded so a
 * token like `d&rsquo;eau` is not counted as a single word.
 */
const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ',
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  rsquo: '’', lsquo: '‘', ldquo: '"', rdquo: '"',
  laquo: '«', raquo: '»', hellip: '…',
  ndash: '–', mdash: '—', deg: '°', euro: '€',
  agrave: 'à', acirc: 'â', ccedil: 'ç', eacute: 'é',
  egrave: 'è', ecirc: 'ê', euml: 'ë', icirc: 'î',
  iuml: 'ï', ocirc: 'ô', ugrave: 'ù', ucirc: 'û',
  uuml: 'ü',
}

// ─── Text Extraction ────────────────────────────────────────────────────────

export function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    const key = entity.toLowerCase()

    if (key.startsWith('#')) {
      const codePoint = key.startsWith('#x')
        ? Number.parseInt(key.slice(2), 16)
        : Number.parseInt(key.slice(1), 10)
      if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) return match
      try {
        return String.fromCodePoint(codePoint)
      } catch {
        return match
      }
    }

    return NAMED_ENTITIES[key] ?? match
  })
}

/**
 * The visible text of an HTML fragment.
 *
 * Tags are replaced by a space rather than removed: `<li>mot</li><li>mot</li>`
 * is two words, and stripping the tags without a separator makes it one.
 */
export function stripHtml(html: string): string {
  let text = html || ''

  for (const element of NON_PROSE_ELEMENTS) {
    text = text.replace(new RegExp(`<${element}\\b[^>]*>[\\s\\S]*?<\\/${element}>`, 'gi'), ' ')
  }

  text = text.replace(/<!--[\s\S]*?-->/g, ' ')
  text = text.replace(/<[^>]+>/g, ' ')
  text = decodeEntities(text)

  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Words in a plain-text string, counted the French way.
 *
 * Apostrophes separate words — `l'entreprise` is two, not one — because that is
 * how the target counts in the brief and in the campaign were written. A token
 * only counts when it carries a letter or a digit, so bullets, dashes and
 * isolated punctuation do not inflate the total.
 */
export function countWords(text: string): number {
  if (!text) return 0

  return text
    .split(/[\s '’]+/)
    .filter(token => /[\p{L}\p{N}]/u.test(token))
    .length
}

export function countHtmlWords(html: string): number {
  return countWords(stripHtml(html))
}

// ─── Length Verdict ─────────────────────────────────────────────────────────

/**
 * A page shorter than this fraction of its target is not the page that was
 * ordered. Below it the model has skipped sections, and publishing it burns the
 * URL on thin content that will not rank.
 *
 * 0.70 since GEN-3 (décision 34), 0.85 before. Google sets no length: this floor
 * only turns away a page that is plainly unfinished. At 0.85 it refused pages of
 * ≈ 1 700 words, complete and on topic, measured against targets of 2 800 to
 * 3 500 that nothing on their SERP justified (07-08/12/2026).
 */
export const MIN_LENGTH_RATIO = 0.7

/**
 * The range a page's target length is kept in, per page type (GEN-3).
 *
 * A target outside it is a measurement gone wrong, not a page that needs it:
 * the planning model's own estimate, or a competitor counted with its menus and
 * footer. Every place that sets or checks a target — the plan, the generator,
 * the check before publication — passes through `boundTargetLength`, so the
 * page is written and judged against the same figure.
 */
export const PAGE_LENGTH_BOUNDS: Readonly<Record<PageType, { readonly min: number; readonly max: number }>> = {
  pillar: { min: 1200, max: 2500 },
  child: { min: 600, max: 1500 },
  comparative: { min: 800, max: 1800 },
  alternative: { min: 800, max: 1800 },
  local_pack: { min: 500, max: 1200 },
}

export function boundTargetLength(words: number, pageType: PageType): number {
  const { min, max } = PAGE_LENGTH_BOUNDS[pageType]
  return Math.min(max, Math.max(min, Math.round(words)))
}

/**
 * Above this fraction of its target, a page is padded rather than thorough.
 *
 * Deliberately a WARNING and never a block. Writing long does not damage a page
 * the way writing thin does, so refusing to publish over it would trade a real
 * article for nothing. But it is worth surfacing: when the target came from the
 * SERP, exceeding it by half means the page is markedly longer than everything
 * currently ranking for that query — which on a transactional local search
 * buries the answer under text nobody reads, and pays tokens for the privilege.
 *
 * 1.5 leaves room for a genuinely comprehensive pillar page without letting a
 * 2.4x overshoot pass unmentioned.
 */
export const MAX_LENGTH_RATIO = 1.5

export interface LengthMeasurement {
  /** Words actually present in the HTML. */
  measured: number
  /** What the model claimed, kept only to expose the gap. */
  declared: number
  target: number
  /** measured / target, 0 when no target is known. */
  ratio: number
  meetsTarget: boolean
  /** True past MAX_LENGTH_RATIO. Reported, never blocking. */
  exceedsTarget: boolean
  /** How far the model over-declared, in words. Never negative. */
  overDeclaredBy: number
}

export function measureLength(opts: {
  html: string
  declared?: number
  target: number
  minRatio?: number
}): LengthMeasurement {
  const minRatio = opts.minRatio ?? MIN_LENGTH_RATIO
  const measured = countHtmlWords(opts.html)
  const declared = Math.max(0, Math.round(opts.declared ?? 0))
  const target = Math.max(0, Math.round(opts.target))
  const ratio = target > 0 ? measured / target : 0

  return {
    measured,
    declared,
    target,
    ratio,
    // No target means nothing to fail against — a missing campaign setting must
    // not reject every page of that campaign.
    meetsTarget: target === 0 || ratio >= minRatio,
    exceedsTarget: target > 0 && ratio > MAX_LENGTH_RATIO,
    overDeclaredBy: Math.max(0, declared - measured),
  }
}

/**
 * The number of words this page was actually ordered to contain.
 *
 * `pageTargetLength` wins: it is the figure the generator wrote the page to
 * (`targetLength` on the returned page), told to the model as its range. It
 * already comes from the brief when there is one, within the type's bounds and
 * with the pillar/child multiplier otherwise — and since L12a from the median of
 * the page's own competitors when they could be measured. Judging the page
 * against the brief's figure instead would refuse a page for following its
 * prompt. The brief, then the raw `campaign.target_length`, are fallbacks for a
 * page stored without one (written before `targetLength` existed).
 *
 * With a page type, the figure is kept within that type's bounds, as the
 * generator keeps it (GEN-3): a brief planned before them still asks 3 500
 * words, and the page written to 1 500 must not be measured against 3 500.
 */
export function resolveTargetWordCount(opts: {
  briefWordCount?: number
  pageTargetLength?: number
  campaignTargetLength?: number
  pageType?: PageType
}): number {
  const candidates = [opts.pageTargetLength, opts.briefWordCount, opts.campaignTargetLength]

  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
      return opts.pageType ? boundTargetLength(candidate, opts.pageType) : Math.round(candidate)
    }
  }

  return 0
}
