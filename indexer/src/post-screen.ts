// ─────────────────────────────────────────────────────────────────────────────
// The posts of a Google profile: their list, and the form that adds one — pure (F3)
// SEO Engine indexer - Wordings of the trials of 26/12/2026, in both languages.
// ─────────────────────────────────────────────────────────────────────────────

import type { ProfileOutcome } from './profile-screen.ts'

export interface OnlinePost {
  /** Its number on the profile. */
  id: string
  text: string
  /** Google reads some posts before showing them, and refuses some. */
  state: 'online' | 'pending' | 'refused'
}

export interface PostsAnswer {
  outcome: ProfileOutcome
  detail: string | null
  posts: OnlinePost[]
}

export interface PublishAnswer extends PostsAnswer {
  /** « Post » was pressed: from there on, only the list tells whether it went out. */
  clicked: boolean
}

export interface PostDraft {
  text: string
  /** Where the button « En savoir plus » leads. */
  link: string
}

/** Google's own ceiling, written on the form. */
export const MAX_POST_LENGTH = 1_500
const MAX_LINK_LENGTH = 1_000

export function isPostDraft(value: unknown): value is PostDraft {
  if (typeof value !== 'object' || value === null) return false
  const { text, link } = value as Partial<Record<'text' | 'link', unknown>>
  return typeof text === 'string' && text.trim().length > 0 && text.length <= MAX_POST_LENGTH && typeof link === 'string' && link.length <= MAX_LINK_LENGTH && /^https?:\/\/[^\s/]+\.[^\s]+$/.test(link)
}

export const postsScreen = (listing: string): string => `https://www.google.com/local/business/${listing}/promote/updates?hl=fr`
export const addPostScreen = (listing: string): string => `https://www.google.com/local/business/${listing}/promote/updates/add?hl=fr`

export const ADD_A_POST = /ajouter un post|add (a )?post|add update/i
export const OPEN_BUTTON_FIELDS = /créer des liens|^\s*bouton\s*$|create links|^\s*button\s*$/i
export const NO_BUTTON_YET = /^\s*(aucun|none)\s*$/i
export const LEARN_MORE = /^\s*(en savoir plus|learn more)\s*$/i
export const SEND = /^\s*(post|publier|publish)\s*$/i

/** What the page holds around the text of a post, besides its button. */
const REFUSED = /refusé|rejeté|non approuvé|n[’']a pas été publié|rejected|not approved/i
const PENDING = /en attente|en cours (d[’']examen|de vérification|de validation)|pending|under review/i

export interface PostBlock {
  name: string
  text: string
  /** Every other line of the block. */
  around: string
}

export function readPost({ name, text, around }: PostBlock): OnlinePost | null {
  const id = /\/localPosts\/(\d+)$/.exec(name)?.[1]
  if (!id || !text.trim()) return null
  return { id, text: text.trim(), state: REFUSED.test(around) ? 'refused' : PENDING.test(around) ? 'pending' : 'online' }
}
