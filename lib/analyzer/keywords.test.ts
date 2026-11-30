// L9 — the keywords read in a page's title, H1, H2s and description. The cases
// are the ones seen on 30/11 in the analysis of Madrasapp's competitors.

import { describe, expect, it } from 'vitest'
import { brandTokens, extractKeywords } from './crawler'

describe('extractKeywords', () => {
  it('une balise sépare deux mots au lieu de les coller', () => {
    const keywords = extractKeywords('', 'Le logiciel qui gère<br>votre madrasa', [], '')
    expect(keywords.join(' | ')).not.toContain('gèrevotre')
    expect(keywords).toContain('gère votre madrasa')
  })

  it('un mot court ne commence ni ne finit une expression', () => {
    const keywords = extractKeywords('', 'Le logiciel qui gère votre madrasa', [], '')
    expect(keywords).not.toContain('logiciel qui')
    expect(keywords).not.toContain('qui gère')
    expect(keywords.some((keyword) => keyword.startsWith('qui ') || keyword.endsWith(' qui'))).toBe(false)
  })

  it('une expression ne traverse pas le séparateur du titre, et ne porte pas la marque du site', () => {
    // WordPress écrit le tiret « – » en `&#8211;`.
    const keywords = extractKeywords('Logiciel de gestion pour madrasa &#8211; DARSEO', '', [], '', brandTokens('https://darseo.fr/'))
    expect(keywords).toContain('logiciel gestion pour madrasa')
    expect(keywords.some((keyword) => keyword.includes('darseo'))).toBe(false)
    expect(keywords.some((keyword) => keyword.includes('8211'))).toBe(false)
  })

  it('le séparateur | ou — coupe aussi', () => {
    const keywords = extractKeywords('Tarifs écoles coraniques | Gestion des inscriptions', '', [], '')
    expect(keywords).not.toContain('coraniques gestion')
    expect(keywords).toContain('tarifs écoles coraniques')
  })

  it('l’article élidé ne fait pas partie du mot-clé', () => {
    const keywords = extractKeywords("Logiciel de gestion d'école associative", '', [], '')
    expect(keywords).toContain('logiciel gestion école associative')
    expect(keywords.some((keyword) => keyword.includes("d'"))).toBe(false)
  })

  it('décode les entités nommées courantes', () => {
    const keywords = extractKeywords('', 'Inscriptions &eacute;cole coranique', [], '')
    expect(keywords).toContain('inscriptions école coranique')
  })
})

describe('brandTokens', () => {
  it('lit le nom du site dans son adresse, sans www ni extension', () => {
    expect([...brandTokens('https://www.darseo.fr/ecole-coranique.html')]).toEqual(['darseo'])
    expect([...brandTokens('https://mosquee.net/')]).toEqual(['mosquee'])
    expect([...brandTokens('https://la-madrassa.fr')]).toEqual(['madrassa'])
    expect([...brandTokens('pas une adresse')]).toEqual([])
  })
})
