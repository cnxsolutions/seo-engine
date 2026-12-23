import { describe, expect, it } from 'vitest'
import { planningReader } from './brief-plan'
import { knowledgeOf, pageEntry, siteWith, subject } from './planning.fixture'
import { chooseSubjects, subjectOfRequest, type PlannableSubject } from './subject-queue'

const reader = planningReader(knowledgeOf())
const choose = (queue: PlannableSubject[], count = 5, taken: string[] = []) => chooseSubjects({ queue, count, taken, reader })
const mains = (subjects: readonly PlannableSubject[]) => subjects.map(({ main_keyword }) => main_keyword)

describe('chooseSubjects', () => {
  it('takes the best ones, in the order of the queue, and no more than asked', () => {
    const queue = [subject('chauffe eau troyes'), subject('debouchage canalisation troyes'), subject('fuite eau troyes')]
    expect(mains(choose(queue, 2).chosen)).toEqual(['chauffe eau troyes', 'debouchage canalisation troyes'])
  })

  it('never takes a subject nobody validated: an empty queue plans nothing', () => {
    expect(choose([subject('chauffe eau troyes', { validated: false })])).toEqual({ chosen: [], covered: [] })
    expect(choose([])).toEqual({ chosen: [], covered: [] })
  })

  it('a subject a page of the site carries leaves the queue, and the next one takes its place', () => {
    const { chosen, covered } = choose([subject('plombier troyes'), subject('fuite eau troyes')], 1)
    expect(mains(chosen)).toEqual(['fuite eau troyes'])
    expect(covered).toEqual([{ subject: expect.objectContaining({ main_keyword: 'plombier troyes' }), path: '/plombier-troyes', evidence: [expect.stringContaining('/plombier-troyes')] }])
  })

  it('a page well placed in Search Console on a variant carries the subject too', () => {
    const stats = [{ pageUrl: 'https://exemple.fr/services', query: 'reparation fuite troyes', clicks: 1, impressions: 80, position: 9, ctr: 0.01 }]
    const measured = planningReader(knowledgeOf({ stats, inventory: siteWith([pageEntry({ path: '/services', title: 'Nos services', focusKeyword: null })]) }))
    const queue = [subject('fuite eau troyes', { variants: ['reparation fuite troyes'] })]
    expect(chooseSubjects({ queue, count: 1, taken: [], reader: measured }).covered).toHaveLength(1)
  })

  it('the same search as another page of the cycle waits: it is not covered', () => {
    expect(choose([subject('fuite eau troyes')], 1, ['fuites eau Troyes'])).toEqual({ chosen: [], covered: [] })
    expect(mains(choose([subject('fuite eau troyes'), subject('fuites eau troyes')]).chosen)).toEqual(['fuite eau troyes'])
  })

  it('the same trade in two towns makes two pages', () => {
    const queue = [subject('chauffe eau troyes'), subject('chauffe eau sainte savine')]
    expect(choose(queue).chosen).toHaveLength(2)
  })
})

describe('subjectOfRequest', () => {
  const queue = [
    subject('reparation fuite', { variants: ['fuite eau'] }),
    subject('fuite eau', { validated: false }),
  ]

  it('prefers the main keyword over a variant, validated or not', () => {
    expect(subjectOfRequest('fuites eau', queue, reader.sameSearch)?.main_keyword).toBe('fuite eau')
    expect(subjectOfRequest('fuites eau', queue.slice(0, 1), reader.sameSearch)?.main_keyword).toBe('reparation fuite')
  })

  it('knows when no research asked it', () => {
    expect(subjectOfRequest('salle de bain', queue, reader.sameSearch)).toBeNull()
  })
})
