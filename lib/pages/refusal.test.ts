import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BLOCKING_DUPLICATE_CODES, BLOCKING_JSON_LD_CODES, BLOCKING_QUALITY_CODES, BLOCKING_SEO_CODES } from '@/lib/pipeline/gate'
import { knownRefusal, readRefusal, refusalSentence, shortPage } from './refusal'

// Recorded in production, addresses changed.
const TOO_CLOSE = 'Rejete par le pipeline : Refusée après 2 tentatives : TITLE_NEAR_DUPLICATE: Titre quasi identique a celui de https://exemple.fr/couvreur-troyes/ (91 %) | CANNIBALIZATION: Meme requete visee que /devis-toiture (67 %) — comparaison partielle, une des deux pages n\'a pas ete vue en entier'
const TOO_SHORT = 'Rejete par le pipeline : Refusée après 3 tentatives : LENGTH_BELOW_TARGET: 1187 mots mesures pour une cible de 2221 (53 %, minimum 70 %) | WORD_COUNT_TOO_LOW: Word count (1217) is below minimum (1555) | SCANNABLE: Aucune liste ni tableau dans le contenu : présenter au moins les étapes.'
const OCCUPIED = 'L\'adresse /taxi-troyes est deja occupee sur ce site et aucun desambiguateur n\'en libere d\'autre pour Troyes. Rien n\'a ete demande.'

describe('why a page is not online', () => {
  it('has a sentence for every code that can hold a page', () => {
    const pipeline = (file: string) => readFileSync(join(__dirname, '../pipeline', file), 'utf8')
    const audit = [...pipeline('seo-audit.ts').matchAll(/add\('([A-Z0-9_]+)', '[a-z]+', 'blocking'/g)].map(([, code]) => code)
    const structure = [...pipeline('gate.ts').matchAll(/blocking\.push\(\{\s*code: '([A-Z0-9_]+)'/g)].map(([, code]) => code)
    expect(audit.length).toBeGreaterThan(20)
    expect(structure).toContain('LENGTH_BELOW_TARGET')

    const codes = [
      ...audit, ...structure, ...BLOCKING_DUPLICATE_CODES, ...BLOCKING_QUALITY_CODES, ...BLOCKING_SEO_CODES,
      ...BLOCKING_JSON_LD_CODES.map((code) => `JSON_LD_${code}`),
      'GENERATOR_TITLE', 'GENERATOR_METADESCRIPTION', 'QUESTION_COVERAGE_LOW',
    ]
    expect(codes.filter((code) => !knownRefusal(code))).toEqual([])
  })

  it('names the page of the site that is too close', () => {
    const refusal = readRefusal(TOO_CLOSE, 'duplicat')
    expect(refusal).toMatchObject({ cause: 'taken', attempts: 2 })
    expect(refusal.reasons).toEqual([
      { text: 'son titre est presque le même que celui d’une page du site', page: 'https://exemple.fr/couvreur-troyes/' },
      { text: 'une page du site répond déjà à cette recherche', page: '/devis-toiture' },
    ])
    expect(refusalSentence(refusal)).toBe('Refusée au contrôle : son titre est presque le même que celui d’une page du site (/couvreur-troyes).')
  })

  it('says once what two controls measured', () => {
    const refusal = readRefusal(TOO_SHORT, null)
    expect(refusal).toMatchObject({ cause: 'quality', attempts: 3 })
    expect(refusal.reasons.map(({ text }) => text)).toEqual(['le texte est trop court', 'la page n’a ni liste ni tableau'])
    expect(refusalSentence(refusal)).toBe('Refusée au contrôle : le texte est trop court.')
  })

  it.each([
    [OCCUPIED, 'occupied', 'Non publiée : une page du site a déjà cette adresse (/taxi-troyes).'],
    ['/taxi-troyes est une source de redirection dans exemple/depot : la page publiee serait inatteignable', 'redirected', 'Non publiée : cette adresse renvoie déjà les visiteurs vers une autre page (/taxi-troyes).'],
    ['GitHub refuse le jeton d’accès au dépôt exemple', 'credentials', 'Non publiée : le site a refusé les identifiants de l’outil.'],
    ['429 You have no credits remaining. Add credits to continue using the API', 'breakdown', 'Pas écrite : le crédit du service qui écrit les pages était épuisé.'],
    ['Reponse OpenAI tronquee (gpt-5.5) : la limite de 6000 tokens de sortie a ete atteinte.', 'breakdown', 'Pas écrite : le texte était trop long pour être écrit en une fois.'],
    ['Reponse IA invalide pour page child chatbot (JSON malforme). Reessayer.', 'breakdown', 'Pas écrite : le service qui écrit les pages a rendu un texte illisible.'],
    ['Gateway Timeout', 'breakdown', 'Pas écrite : le service qui écrit les pages n’a pas répondu à temps.'],
  ])('puts « %s » in words', (message, cause, sentence) => {
    const refusal = readRefusal(message, null)
    expect(refusal.cause).toBe(cause)
    expect(refusalSentence(refusal)).toBe(sentence)
  })

  it('believes the kind the engine recorded before its message', () => {
    expect(readRefusal('Gateway Timeout', 'identifiants')).toMatchObject({ cause: 'credentials' })
    expect(readRefusal(null, 'duplicat').reasons).toEqual([{ text: 'une page du site est trop proche', page: null }])
  })

  it('never stays silent, and keeps what it could not read', () => {
    for (const message of [null, '', '  ']) {
      expect(readRefusal(message, null)).toMatchObject({ cause: 'breakdown', recorded: null, reasons: [{ page: null }] })
    }
    const unknown = readRefusal('Rejete par le pipeline : BRAND_NEW_RULE: something', null)
    expect(unknown.reasons).toEqual([{ text: 'la page ne passe pas un des contrôles', page: null }])
    expect(unknown.recorded).toContain('BRAND_NEW_RULE')
    expect(refusalSentence(readRefusal('TypeError: x is not a function', null))).toContain('ne sait pas expliquer')
  })

  it('shortens an address to its path', () => {
    expect(shortPage('https://exemple.fr/a/b/')).toBe('/a/b')
    expect(shortPage('https://exemple.fr/')).toBe('/')
    expect(shortPage('/devis/')).toBe('/devis')
  })
})
