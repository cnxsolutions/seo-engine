import { describe, expect, it } from 'vitest'
import { extractSections, findFaqSection, toFaqAnswers, toOutline } from './sections'
import { SECTIONED_FAQ, SECTIONED_HTML } from './sections.fixture'

describe('extractSections — les titres et ce que chacun ouvre', () => {
  const sections = extractSections(SECTIONED_HTML)

  it('un titre par section, dans l’ordre, avec son texte', () => {
    expect(sections.map((section) => `${section.level}:${section.text}`)).toEqual([
      '1:Plombier à Troyes',
      '2:Nos interventions',
      '3:Fuites d’eau',
      '3:Chauffe-eau',
      '2:Tarifs',
      '2:Zone couverte',
      '2:Questions fréquentes',
      '3:Intervenez-vous le dimanche ?',
      '3:Le devis est-il gratuit ?',
      '2:Appelez-nous',
    ])
  })

  it('un H2 compte ses sous-sections ; un H3 s’arrête au titre suivant', () => {
    const byText = new Map(sections.map((section) => [section.text, section]))
    // 60 mots, plus « Fuites d’eau » (3 mots, l’apostrophe sépare) et 30, plus « Chauffe-eau » et 30.
    expect(byText.get('Nos interventions')?.words).toBe(60 + 3 + 30 + 1 + 30)
    expect(byText.get('Fuites d’eau')?.words).toBe(30)
    expect(byText.get('Tarifs')?.words).toBe(20)
    expect(byText.get('Appelez-nous')?.end).toBe(SECTIONED_HTML.length)
  })

  it('la section d’un H2 s’arrête au H2 suivant', () => {
    const interventions = sections[1]
    expect(SECTIONED_HTML.slice(interventions.end)).toMatch(/^<h2>Tarifs<\/h2>/)
  })

  it('le texte d’un titre est lu sans balises ni entités', () => {
    expect(extractSections('<h2 class="x">Prix &amp; <em>délais</em></h2><p>a</p>')[0].text).toBe('Prix & délais')
  })

  it('le contrôle de couverture ne lit que les H2 et H3', () => {
    expect(toOutline(sections).some((entry) => entry.level === 1)).toBe(false)
    expect(toFaqAnswers(SECTIONED_FAQ)).toEqual([
      { question: 'Intervenez-vous le dimanche ?', answerWords: 45 },
      { question: 'Le devis est-il gratuit ?', answerWords: 30 },
    ])
  })
})

describe('findFaqSection — le H2 de la FAQ', () => {
  it('nommé comme tel', () => {
    expect(findFaqSection(extractSections(SECTIONED_HTML), [])?.text).toBe('Questions fréquentes')
    expect(findFaqSection(extractSections('<h2>FAQ : chatbots IA</h2><h3>Q ?</h3>'), [])?.text).toBe('FAQ : chatbots IA')
  })

  it('ou reconnu à ses questions, quand son titre ne le dit pas', () => {
    const html = SECTIONED_HTML.replace('Questions fréquentes', 'Vos interrogations')
    expect(findFaqSection(extractSections(html), [])).toBeNull()
    expect(findFaqSection(extractSections(html), SECTIONED_FAQ.map((item) => item.q))?.text).toBe('Vos interrogations')
  })
})
