import { describe, expect, it } from 'vitest'
import { repositoryModel, wordPressModel } from './model'

const NOW = new Date('2026-12-25T20:00:00Z')
const READ_AT = '2026-12-24T09:00:00Z'

const wordPress = (overrides: Record<string, unknown> = {}) => ({
  publishing: { seo: 'rankmath', canPublish: true },
  contentTypes: [{ key: 'post', label: 'Articles' }, { key: 'wp_block', label: 'Compositions' }, { key: 'cnx_project' }],
  ...overrides,
})
const repository = (overrides: Record<string, unknown> = {}) => ({
  router: 'app',
  pageFolder: 'src/app/(seo)',
  sitemapPath: 'src/app/sitemap.ts',
  chrome: { imports: [], before: [], after: [], layout: [], sampleCount: 4 },
  layoutShell: { wraps: false, hasMain: false, components: [] },
  contract: { present: false, adapterImport: null },
  publishTemplate: null,
  ...overrides,
})
const fact = (facts: Array<{ label: string; value: string }>, label: string) => facts.find((candidate) => candidate.label === label)?.value

describe('wordPressModel', () => {
  it('is ready when the account may publish and an extension carries the title', () => {
    const model = wordPressModel(wordPress(), READ_AT, NOW)
    expect(model).toMatchObject({ tone: 'good', label: 'Prêt' })
    expect(model.text).toMatch(/^Vérifié hier.* : le compte peut publier, et Rank Math/)
    expect(fact(model.facts, 'Contenus du site')).toBe('Articles, cnx_project')
  })

  // Readings kept before U6 all say « rankmath », on any site that answers: nobody had checked.
  it('believes nothing of a reading made before the check existed', () => {
    const old = { seoPlugin: 'rankmath', contentTypes: [{ key: 'post', label: 'Articles' }] }
    for (const stored of [old, null, undefined, 'x', wordPress({ publishing: { seo: 'autre', canPublish: true } })]) {
      expect(wordPressModel(stored, READ_AT, NOW)).toMatchObject({ tone: 'neutral', label: 'Pas vérifié', facts: [] })
    }
  })

  it('says each thing that is missing, and what it changes', () => {
    expect(wordPressModel(wordPress({ publishing: { seo: 'aucun', canPublish: true } }), READ_AT, NOW).text).toMatch(/titre du thème/)
    expect(wordPressModel(wordPress({ publishing: { seo: 'yoast', canPublish: false } }), READ_AT, NOW).text).toMatch(/Éditeur ou Administrateur/)
    const both = wordPressModel(wordPress({ publishing: { seo: 'aucun', canPublish: false } }), null, NOW)
    expect(both).toMatchObject({ tone: 'warning', label: 'Incomplet' })
    expect(both.text).toMatch(/^Le compte peut écrire.*Administrateur\. Le site n’a ni/)
    expect(fact(both.facts, 'Extension de référencement')).toBe('aucune')
  })
})

describe('repositoryModel', () => {
  it('follows the order in which a page is really built', () => {
    const everything = {
      contract: { present: true, adapterImport: '@/components/SeoPage' },
      chrome: { before: ['Navbar'], after: ['Footer'] },
      layoutShell: { wraps: true, components: ['Header'] },
      publishTemplate: 'export default …',
    }
    expect(repositoryModel(repository(everything)).text).toMatch(/met lui-même en page/)
    expect(repositoryModel(repository({ ...everything, contract: { present: false } })).text).toMatch(/reprennent l’en-tête/)
    expect(repositoryModel(repository({ ...everything, contract: null, chrome: null })).text).toMatch(/ajoute lui-même/)
    expect(repositoryModel(repository({ publishTemplate: 'export default …' }))).toMatchObject({ tone: 'info', label: 'Copié' })
  })

  it('warns before a page without header or footer reaches the site', () => {
    const model = repositoryModel(repository())
    expect(model).toMatchObject({ tone: 'critical', label: 'Sans habillage' })
    expect(model.text).toContain('src/app/(seo)')
  })

  it('reads a profile kept before the newer fields existed', () => {
    const model = repositoryModel({ router: 'app', pageFolder: 'app', publishTemplate: null })
    expect(model.tone).toBe('critical')
    expect(fact(model.facts, 'Plan du site')).toBe('aucun trouvé')
    expect(fact(model.facts, 'Adresses redirigées')).toBe('aucune')
  })

  it('names once what both the pages and the site mount', () => {
    const model = repositoryModel(repository({ appRoot: 'nextjs/', chrome: { before: ['Header'], after: ['Footer'] }, layoutShell: { wraps: true, components: ['Header'] }, redirectSources: ['/a', '/b'] }))
    expect(fact(model.facts, 'Éléments repris sur chaque page')).toBe('Header, Footer')
    expect(fact(model.facts, 'Dossier de l’application')).toBe('nextjs')
    expect(fact(model.facts, 'Adresses redirigées')).toBe('2 adresses')
  })

  it('says a repository was never analysed rather than that its pages have no header', () => {
    for (const stored of [null, undefined, {}, []]) expect(repositoryModel(stored)).toMatchObject({ tone: 'warning', label: 'Pas analysé', facts: [] })
  })
})
