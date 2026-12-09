import { describe, expect, it } from 'vitest'
import { topVocabulary, VOCABULARY_MIN_PAGES } from './vocabulary'

/**
 * Des mots propres à un seul texte, pour qu'il compte comme une page lue
 * (80 mots au moins) sans rien ajouter au vocabulaire commun.
 */
function filler(doc: number, count: number): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz'
  return Array.from({ length: count }, (_, i) => `mot${letters[doc]}${letters[Math.floor(i / 26)]}${letters[i % 26]}`).join(' ')
}

const pages = [
  "Une fuite d'eau sous l'évier demande un plombier rapide à Troyes. Nous réalisons le débouchage des canalisations et le remplacement du chauffe-eau. Demandez un devis gratuit. Nous travaillons avec Leroy Merlin pour les pièces.",
  "En cas de fuite d'eau, appelez un plombier à Troyes. Le débouchage des canalisations se fait en une heure. Le chauffe-eau est vérifié. Devis gratuit sur demande, matériel Leroy Merlin.",
  "La fuite d'eau est l'urgence la plus fréquente pour un plombier à Troyes. Le chauffe-eau tombe aussi en panne. Devis gratuit. Pièces Leroy Merlin. Débouchage. Canalisation neuve.",
  "Fuite d'eau ou chauffe-eau en panne : votre plombier de Troyes intervient. Recherche de fuite non destructive.",
  'Plombier à Troyes depuis vingt ans, nous installons des salles de bain. Recherche de fuite non destructive.',
].map((text, doc) => `${text}\n${filler(doc, 90)}`)

const exclusions = { places: ['Troyes', 'Sainte-Savine', 'Aube'], brands: ['Plomberie Dupont'], query: 'plombier Troyes' }

describe('topVocabulary — le vocabulaire du top (SERP-3)', () => {
  it(`garde les termes employés par au moins ${VOCABULARY_MIN_PAGES} pages, les plus partagés d’abord, tels qu’ils sont écrits`, () => {
    expect(topVocabulary(pages, exclusions, 15)).toEqual([
      'fuite',
      'chauffe-eau',
      "fuite d'eau",
      'devis gratuit',
      'débouchage',
    ])
  })

  it('écarte la ville, les mots de la requête seuls, les marques et ce que moins de 3 pages emploient', () => {
    const vocabulary = topVocabulary(pages, exclusions, 15).join(' | ').toLowerCase()
    expect(vocabulary).not.toContain('troyes')
    expect(vocabulary).not.toMatch(/(^| )plombier( |$)/)
    expect(vocabulary).not.toContain('leroy')
    expect(vocabulary).not.toContain('panne') // deux pages seulement
    expect(vocabulary).not.toContain('recherche') // idem
  })

  it('ne fait pas courir un terme d’une phrase à la suivante', () => {
    expect(topVocabulary(pages, exclusions, 15)).not.toContain('débouchage canalisation')
  })

  it('un terme contenu dans un plus long, sur autant de pages, ne revient pas seul', () => {
    const vocabulary = topVocabulary(pages, exclusions, 15)
    expect(vocabulary).not.toContain('gratuit')
    expect(vocabulary).not.toContain('devis')
  })

  it('respecte la limite', () => {
    expect(topVocabulary(pages, exclusions, 2)).toEqual(['fuite', 'chauffe-eau'])
  })

  it(`moins de ${VOCABULARY_MIN_PAGES} pages lisibles : aucun vocabulaire`, () => {
    expect(topVocabulary(pages.slice(0, 2), exclusions, 15)).toEqual([])
    // Une page vide ou bloquée ne compte pas comme lue.
    expect(topVocabulary([...pages.slice(0, 2), 'Accès refusé.', ''], exclusions, 15)).toEqual([])
  })

  it('écarte les impératifs et les mots passe-partout du marketing (recette du 08/12)', () => {
    const marketing = pages.map((text) => `${text}\nTéléchargez l'application et bénéficiez directement de trajets grâce à nous.`)
    const vocabulary = topVocabulary(marketing, exclusions, 30)
    expect(vocabulary).toContain('application')
    expect(vocabulary).toContain('trajets')
    for (const word of ['téléchargez', 'bénéficiez', 'directement', 'grâce']) expect(vocabulary.join(' ')).not.toContain(word)
  })

  it('écarte un terme qui contient la marque du client', () => {
    const withBrand = pages.map((text) => `${text}\nla plomberie dupont reste ouverte`)
    expect(topVocabulary(withBrand, exclusions, 30).join(' | ')).not.toContain('dupont')
  })
})
