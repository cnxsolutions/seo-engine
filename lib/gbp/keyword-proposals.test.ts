import { describe, expect, it } from 'vitest'
import { AiOutputError } from '@/lib/ai/openai'
import { buildProposalPrompt, cleanKeyword, readProposals, type ProposalSources } from './keyword-proposals'

const SOURCES: ProposalSources = {
  businessName: 'Plomberie Martin', town: 'Troyes',
  services: [{ name: 'Dépannage chauffe-eau', description: 'Le jour même', audience: '' }],
  pages: [{ path: '/services', title: 'Nos services', h1: 'Nos services', headings: ['Chauffage', 'Débouchage'], excerpt: 'Nous intervenons partout.' } as ProposalSources['pages'][number]],
  titles: ['Débouchage de canalisation'], searches: ['plombier troyes'],
}
const read = (services: unknown) => readProposals(JSON.stringify({ services }), SOURCES)
const keywordsOf = (services: unknown) => read(services).map(({ keyword }) => keyword)

describe('the question', () => {
  it('carries everything the tool knows of the business', () => {
    const { userPrompt } = buildProposalPrompt(SOURCES)
    for (const known of ['Plomberie Martin, a Troyes', 'Dépannage chauffe-eau : Le jour même', 'Chauffage | Débouchage', '- Débouchage de canalisation', '- plombier troyes']) expect(userPrompt).toContain(known)
  })

  it('says so when a source is empty', () => {
    expect(buildProposalPrompt({ ...SOURCES, town: null, services: [], pages: [], titles: [], searches: [] }).userPrompt.match(/- \(rien\)/g)).toHaveLength(4)
  })
})

describe('the answer', () => {
  it('is one list, each search under its service', () => {
    expect(read([{ name: 'Dépannage', searches: ['plombier', 'dépannage chauffe-eau'] }, { name: ' Débouchage ', searches: ['débouchage canalisation'] }])).toEqual([
      { keyword: 'plombier', service: 'Dépannage' }, { keyword: 'dépannage chauffe-eau', service: 'Dépannage' }, { keyword: 'débouchage canalisation', service: 'Débouchage' },
    ])
  })

  it('leaves the town, the business itself, questions too long and what was said already', () => {
    expect(keywordsOf([{ name: 'x', searches: ['plombier Troyes', 'plomberie martin', 'plombier'] }, { name: 'y', searches: ['Plombier', 'comment changer un chauffe eau électrique', 'chauffagiste'] }])).toEqual(['plombier', 'chauffagiste'])
  })

  it('never passes ten services nor three searches each', () => {
    const letters = [...'abcdefghijkl']
    const kept = read(letters.map((letter) => ({ name: `service ${letter}`, searches: ['un', 'deux', 'trois', 'quatre'].map((word) => `metier${letter} ${word}`) })))
    expect(kept).toHaveLength(30)
    expect(new Set(kept.map(({ service }) => service)).size).toBe(10)
  })

  it('ignores what does not have the shape, and refuses what is not JSON', () => {
    expect(read([null, 'x', { name: '', searches: ['a'] }, { name: 'x', searches: 'plombier' }, { name: 'x', searches: [3, ' ', 'plombier'] }])).toEqual([{ keyword: 'plombier', service: 'x' }])
    expect(readProposals('{"autre":1}', SOURCES)).toEqual([])
    expect(() => readProposals('désolé', SOURCES)).toThrow(AiOutputError)
  })
})

it('a keyword typed by hand is cleaned, or refused when nothing is in it', () => {
  expect(cleanKeyword('  « agence \n web » ')).toBe('agence web')
  for (const empty of ['', ' ', '«»', '-', 'x'.repeat(81)]) expect(cleanKeyword(empty)).toBeNull()
})
