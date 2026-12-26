import { describe, expect, it } from 'vitest'
import { fingerprintSummary, isInDoubt, isPostDue, isWeekFull, leastRecent, MAX_POST_LENGTH, openPost, ownerProblems, postProblems, samePost, verdictOf, type OnlinePost } from './posting'

const NOW = new Date('2026-12-22T08:30:00Z')
const TEXT = 'Une fuite sous l’évier ne prévient jamais. Avant notre arrivée, coupez l’eau au compteur, puis épongez ce qui a coulé : le parquet vous dira merci.\n\nNous regardons d’abord d’où vient l’eau, puis nous réparons dans la foulée quand la pièce est dans le camion.'
const online = (overrides: Partial<OnlinePost> = {}): OnlinePost => ({ id: '1', text: TEXT, state: 'online', ...overrides })

describe('what the next post is about', () => {
  it('takes one never used, in the order given, then the one used the longest ago', () => {
    expect(leastRecent(['a', 'b', 'c'], ['a'])).toBe('b')
    expect(leastRecent(['a', 'b', 'c'], ['c', 'a', 'b', 'a'])).toBe('b')
    expect(leastRecent([], ['a'])).toBeNull()
  })
})

describe('what a written post may not say', () => {
  it('lets a plain post through', () => expect(postProblems(TEXT, [])).toEqual([]))

  it.each([
    ['phone', 'Appelez le 03 25 00 00 00.'], ['phone', 'Appelez le +33 3 25 00 00 00.'], ['link', 'Tout est sur www.exemple.test.'], ['link', 'Voyez exemple.fr pour la suite.'],
    ['price', 'À partir de 49 € seulement.'], ['price', 'Comptez 1 200 euros.'], ['rating', 'Notés 4,9 sur 5 par nos clients.'], ['rating', 'Déjà 120 avis.'],
    ['figure', 'Jusqu’à 30 % de moins.'], ['quote', 'Un client dit : « Travail rapide et soigné, merci ».'], ['hashtag', 'Pensez-y #plomberie'],
  ] as const)('%s: %s', (problem, sentence) => expect(postProblems(`${TEXT} ${sentence}`, [])).toEqual([problem]))

  it('neither a word in quotes, nor a year, nor a street number', () => {
    expect(postProblems(`${TEXT} Le mode « éco » suffit, au 12 rue Test comme ailleurs, depuis 2009.`, [])).toEqual([])
  })

  it('too short, too long, empty', () => {
    expect(postProblems('  ', [])).toEqual(['empty'])
    expect(postProblems('Trop court.', [])).toEqual(['length'])
    expect(postProblems('mot '.repeat(250), [])).toEqual(['length'])
    expect(postProblems('mot '.repeat(400), [])).toEqual(['too_long'])
  })

  it('the same thing as a recent post, not as one long gone', () => {
    const other = 'Le chauffage se prépare avant le froid : purge, pression, et un coup d’œil au thermostat.'
    expect(postProblems(TEXT, [other, TEXT.replace('jamais', 'pas')])).toEqual(['alike'])
    expect(postProblems(TEXT, [...Array.from({ length: 12 }, () => other), TEXT])).toEqual([])
  })

  it('stops the owner only where Google would', () => {
    expect(ownerProblems('Appelez le 03 25 00 00 00, dès 49 €.')).toEqual([])
    expect(ownerProblems(' ')).toEqual(['empty'])
    expect(ownerProblems('a'.repeat(MAX_POST_LENGTH))).toEqual([])
    expect(ownerProblems('a'.repeat(MAX_POST_LENGTH + 1))).toEqual(['too_long'])
  })
})

describe('when', () => {
  it('counts in days of Paris, not in hours', () => {
    expect(isPostDue(7, null, NOW)).toBe(true)
    expect(isPostDue(7, '2026-12-15T15:50:00Z', NOW)).toBe(true)
    expect(isPostDue(7, '2026-12-16T08:00:00Z', NOW)).toBe(false)
    // 23:30 UTC is already the next day in Paris.
    expect(isPostDue(7, '2026-12-15T23:30:00Z', NOW)).toBe(false)
  })

  it('two a week, whoever pressed the button', () => {
    expect(isWeekFull(['2026-12-20T08:00:00Z', null], NOW)).toBe(false)
    expect(isWeekFull(['2026-12-20T08:00:00Z', '2026-12-16T08:00:00Z'], NOW)).toBe(true)
    expect(isWeekFull(['2026-12-20T08:00:00Z', '2026-12-15T08:00:00Z'], NOW)).toBe(false)
  })
})

describe('one post at a time', () => {
  const post = (status: string, source = 'engine') => ({ status, source })
  it('the one on its way first, then the one to read, then the one that failed', () => {
    expect(openPost([post('generated'), post('failed'), post('incertain')])?.status).toBe('incertain')
    expect(openPost([post('failed'), post('generated')])?.status).toBe('generated')
    expect(openPost([post('published'), post('failed')])?.status).toBe('failed')
    expect(openPost([post('published'), post('discarded'), post('failed', 'remote')])).toBeNull()
  })

  it('is in doubt without an answer after ten minutes', () => {
    expect(isInDoubt({ status: 'publishing', sending_at: '2026-12-22T08:21:00Z' }, NOW)).toBe(false)
    expect(isInDoubt({ status: 'publishing', sending_at: '2026-12-22T08:20:00Z' }, NOW)).toBe(true)
    expect(isInDoubt({ status: 'incertain', sending_at: '2026-12-22T08:29:00Z' }, NOW)).toBe(true)
    expect(isInDoubt({ status: 'published', sending_at: null }, NOW)).toBe(false)
  })
})

describe('what became of one', () => {
  const verdict = (posts: OnlinePost[], sentAt = '2026-12-22T08:29:00Z') => verdictOf({ text: TEXT, sentAt, posts, now: NOW })

  it('is online only when Google shows it', () => {
    expect(verdict([online({ id: '7' })])).toEqual({ verdict: 'published', id: '7' })
    expect(verdict([online({ state: 'pending' })]).verdict).toBe('waiting')
    expect(verdict([online({ state: 'refused' })]).verdict).toBe('refused')
  })

  it('nobody knows for an hour, then it never left', () => {
    expect(verdict([online({ text: 'Un autre' })])).toEqual({ verdict: 'unknown', id: null })
    expect(verdict([], '2026-12-22T07:30:00Z').verdict).toBe('absent')
  })

  it('recognises a text that the list cuts, or lays out another way', () => {
    expect(samePost(TEXT, TEXT.replace(/\s+/g, ' '))).toBe(true)
    expect(samePost(TEXT, `${TEXT.slice(0, 120)}…`)).toBe(true)
    expect(samePost(TEXT, `${TEXT.slice(0, 40)}…`)).toBe(false)
    expect(samePost(TEXT, `${TEXT} Et plus.`)).toBe(false)
  })

  it('gives two texts of the same words the same mark', () => {
    expect(fingerprintSummary('Une fuite sous l’évier')).toBe(fingerprintSummary('l’évier sous une   fuite'))
    expect(fingerprintSummary('Une fuite')).not.toBe(fingerprintSummary('Un chauffage'))
  })
})
