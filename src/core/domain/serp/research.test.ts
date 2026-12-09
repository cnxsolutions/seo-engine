import { describe, expect, it } from 'vitest'
import {
  RESEARCH_LIMITS,
  hasResearchToShare,
  median,
  otherCitiesOf,
  pickPhrases,
  pickQuestions,
  researchQuery,
  serpWasRead,
} from './research'

describe('researchQuery — le mot-clé tel que quelqu’un le tape (§ 3.10)', () => {
  it('ajoute la ville de la page quand le mot-clé ne la contient pas', () => {
    expect(researchQuery('plombier urgence', 'Troyes')).toBe('plombier urgence Troyes')
  })

  it('garde le mot-clé quand il nomme déjà la ville, accents et casse ignorés', () => {
    expect(researchQuery('couvreur châlons en champagne', 'Châlons-en-Champagne')).toBe('couvreur châlons en champagne')
    expect(researchQuery('Plombier TROYES', 'Troyes')).toBe('Plombier TROYES')
  })

  it('ne confond pas une ville avec un mot qui la contient', () => {
    expect(researchQuery('plombier troyesien', 'Troyes')).toBe('plombier troyesien Troyes')
  })

  it('sans ville (campagne nationale), le mot-clé seul', () => {
    expect(researchQuery('  logiciel   de réservation ', '')).toBe('logiciel de réservation')
  })
})

describe('pickQuestions — les questions données au rédacteur', () => {
  it('Google d’abord, puis Bing, dédoublonnées sans casse ni accents', () => {
    const questions = pickQuestions(
      ['Quel est le prix d’un plombier ?', 'Comment trouver un plombier ?'],
      ['quel est le prix d’un PLOMBIER ?', 'Un plombier peut-il venir le dimanche ?'],
      []
    )
    expect(questions).toEqual([
      { text: 'Quel est le prix d’un plombier ?', engine: 'google' },
      { text: 'Comment trouver un plombier ?', engine: 'google' },
      { text: 'Un plombier peut-il venir le dimanche ?', engine: 'bing' },
    ])
  })

  it('retire une question qui nomme une autre commune de la campagne', () => {
    const questions = pickQuestions(
      ['Quel plombier à Sainte-Savine ?', 'Quel plombier à Troyes ?'],
      [],
      ['Sainte-Savine']
    )
    expect(questions.map((q) => q.text)).toEqual(['Quel plombier à Troyes ?'])
  })

  it(`s’arrête à ${RESEARCH_LIMITS.questions} questions`, () => {
    const many = Array.from({ length: 10 }, (_, i) => `Question numéro ${i} ?`)
    expect(pickQuestions(many, many, [])).toHaveLength(RESEARCH_LIMITS.questions)
  })

  it('ignore les lignes vides', () => {
    expect(pickQuestions(['  ', ''], [], [])).toEqual([])
  })
})

describe('pickPhrases — recherches associées et suggestions', () => {
  const troyes = {
    query: 'taxi Troyes',
    city: 'Troyes',
    places: ['Troyes', 'Sainte-Savine', 'Aube'],
    otherCities: ['Sainte-Savine'],
    limit: 8,
  }

  it('retire la requête elle-même, les doublons et les autres communes de la campagne', () => {
    const phrases = pickPhrases(
      [['taxi troyes', 'taxi troyes pas cher', 'taxi sainte-savine'], ['Taxi Troyes pas cher', 'taxi troyes gare']],
      troyes
    )
    expect(phrases).toEqual(['taxi troyes pas cher', 'taxi troyes gare'])
  })

  it('retire une recherche qui nomme une autre ville ou une marque (recette du 08/12)', () => {
    const phrases = pickPhrases(
      [['Couvreur Reims', 'Couvreur Vitry-le-François', 'Couvreur toiture Marne']],
      { query: 'couvreur Châlons-en-Champagne', city: 'Châlons-en-Champagne', places: ['Châlons-en-Champagne', 'Marne'], otherCities: [], limit: 8 }
    )
    expect(phrases).toEqual(['Couvreur toiture Marne'])
  })

  it('garde une recherche qui nomme aussi la ville de la page, et un sigle n’est pas un nom', () => {
    const phrases = pickPhrases(
      [['Tarif taxi Gare de Troyes', 'Taxi conventionné CPAM autour de moi', 'Uber Taxi Troyes', 'Taxi Uber Paris']],
      troyes
    )
    expect(phrases).toEqual(['Tarif taxi Gare de Troyes', 'Taxi conventionné CPAM autour de moi', 'Uber Taxi Troyes'])
  })

  it('campagne nationale : une marque est retirée aussi', () => {
    const phrases = pickPhrases(
      [['Logiciel de réservation Planity', 'logiciel de réservation gratuit']],
      { query: 'logiciel de réservation', city: '', places: [], otherCities: [], limit: 8 }
    )
    expect(phrases).toEqual(['logiciel de réservation gratuit'])
  })

  it('ne répète pas ce qui a déjà été donné sous un autre titre', () => {
    expect(
      pickPhrases([['taxi troyes gare', 'taxi troyes nuit']], { ...troyes, alreadyGiven: ['Taxi Troyes gare'] })
    ).toEqual(['taxi troyes nuit'])
  })

  it('respecte la limite donnée', () => {
    expect(pickPhrases([['taxi troyes nuit', 'taxi troyes gare', 'taxi troyes tarif']], { ...troyes, limit: 2 })).toEqual([
      'taxi troyes nuit',
      'taxi troyes gare',
    ])
  })
})

describe('otherCitiesOf', () => {
  it('rend les communes de la campagne sauf celle de la page', () => {
    expect(otherCitiesOf(['Troyes', 'Sainte-Savine', 'troyes'], 'Troyes')).toEqual(['Sainte-Savine'])
  })
})

describe('serpWasRead et hasResearchToShare', () => {
  const empty = { questions: [], relatedSearches: [], suggestions: [], vocabulary: [] }

  it('une fiche sans aucune page de résultats lue le dit', () => {
    expect(serpWasRead({ google: null, bing: null })).toBe(false)
    expect(
      serpWasRead({ google: null, bing: { engine: 'bing', fetchedAt: '', questions: [], relatedSearches: [], topResults: [] } })
    ).toBe(true)
  })

  it('une fiche vide n’a rien à dire au rédacteur', () => {
    expect(hasResearchToShare(empty)).toBe(false)
    expect(hasResearchToShare({ ...empty, suggestions: ['plombier troyes pas cher'] })).toBe(true)
  })
})

describe('median', () => {
  it('prend la valeur du milieu, et la moyenne des deux du milieu', () => {
    expect(median([900, 6000, 1100])).toBe(1100)
    expect(median([900, 1000, 1100, 6000])).toBe(1050)
    expect(median([])).toBeNull()
  })
})
