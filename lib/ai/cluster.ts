import { generateSeoPage, type GeneratedSeoPage } from './page-types'
import { buildBreadcrumb } from '@/lib/seo/breadcrumb'
import { injectInternalLinks } from '@/lib/seo/internal-linking'
import type { GeneratedPage } from './openai'
import type { InventoryEntry, InventoryFreshness } from '@/src/core/domain/existing/inventory'

export interface GenerateClusterOptions {
  mainKeyword: string
  satelliteKeywords: string[]
  businessType: string
  businessName: string
  city: string
  department: string
  siteUrl: string
  model?: string
  targetLength?: number
  /**
   * Une adresse par page prevue, deja prouvee libre par l'appelant.
   *
   * Ce module ne resout plus rien : il consomme des slugs. La route
   * (app/api/cluster/route.ts) les resout AVANT l'appel, contre un Set qu'elle
   * fait grandir page apres page, parce que c'est le seul endroit ou une
   * collision peut encore etre traitee sans jeter une page deja payee.
   *
   * `satellites` est lue par index, dans l'ordre ou les pages sont produites.
   */
  reservedSlugs: {
    pillar: string
    satellites: string[]
  }
  /**
   * Les pages du site les plus proches du sujet du cluster, classees.
   *
   * Les memes pour toutes les pages produites ici : elles traitent le meme
   * sujet, donc elles ont les memes voisines. Les relire par page aurait paye
   * huit fois le meme embedding pour la meme reponse.
   */
  inventoryNeighbours: readonly InventoryEntry[]
  /** Ce que vaut la liste ci-dessus, et depuis quand. */
  inventoryFreshness: InventoryFreshness
}

/**
 * Une page mere et ses pages (M2, TYP-6).
 *
 * Le cluster ajoutait une page « alternative », une « comparative » et un
 * « local pack », ecrites sur des noms tires d'une table (« Uber », « SOS
 * Plomberie ») ou fabriques (« grande enseigne plombier »), que personne ne
 * cherchait. Il ne reste que la structure : la page mere porte le sujet, chaque
 * mot-cle satellite une page qui la lie.
 */
export interface ClusterResult {
  pillarPage: GeneratedPage
  satellitePages: GeneratedPage[]
  stats: {
    totalPages: number
    totalEstimatedWords: number
    pageTypes: Record<string, number>
  }
}

export async function generateCluster(opts: GenerateClusterOptions): Promise<ClusterResult> {
  const {
    mainKeyword,
    satelliteKeywords,
    businessType,
    businessName,
    city,
    department,
    siteUrl,
    model = 'gpt-4o',
    targetLength = 800,
    reservedSlugs,
  } = opts

  // Les listes vivantes `generatedSlugs` / `generatedKeywords` ont disparu.
  //
  // Elles servaient a dire au modele « n'utilise pas ceux-la », ce qui est une
  // consigne et non une garantie : le slug etait ensuite refabrique par
  // buildPageSlug sans jamais les consulter. Une adresse se reserve, elle ne se
  // recommande pas.

  // `action` est fixe a 'create' et n'est PAS un parametre : un cluster cree un
  // ensemble de pages neuves d'un seul tenant. Rafraichir une page existante est
  // une decision page par page, qui passe par le chemin planifie.
  const awareness = {
    inventoryNeighbours: opts.inventoryNeighbours,
    inventoryFreshness: opts.inventoryFreshness,
    action: { kind: 'create' } as const,
  }

  // 1. La page mere : elle porte le sujet du cluster.
  const pillarPage = await generateSeoPage({
    pageType: 'pillar',
    city,
    department,
    businessType,
    businessName,
    keywords: [mainKeyword, ...satelliteKeywords],
    siteUrl,
    targetLength,
    model,
    enableExternalLinks: true,
    externalLinkCount: 5,
    reservedSlug: reservedSlugs.pillar,
    ...awareness,
  })

  // 2. Une page par mot-cle satellite, liee a la page mere.
  const satellitePages: GeneratedSeoPage[] = []
  for (const [index, keyword] of satelliteKeywords.entries()) {
    // Un satellite sans adresse reservee est un sujet que l'appelant a ecarte
    // sur une collision. Il est saute ICI, avant l'appel au modele : c'est tout
    // l'interet d'avoir resolu les adresses en amont.
    const reservedSlug = reservedSlugs.satellites[index]
    if (!reservedSlug) continue

    const page = await generateSeoPage({
      pageType: 'child',
      city,
      department,
      businessType,
      businessName,
      keywords: [keyword, mainKeyword],
      siteUrl,
      targetLength,
      model: model === 'gpt-4o' ? 'gpt-4o-mini' : model,
      enableExternalLinks: true,
      externalLinkCount: 3,
      pillarSlug: pillarPage.slug,
      pillarTitle: pillarPage.title,
      reservedSlug,
      ...awareness,
    })
    satellitePages.push(page)
  }

  // 3. Maillage interne complet entre toutes les pages du cluster
  const allPages = [pillarPage, ...satellitePages]

  const pillarBreadcrumb = buildBreadcrumb([
    { name: 'Accueil', url: siteUrl },
    { name: businessType, url: `${siteUrl.replace(/\/$/, '')}/${pillarPage.slug}` },
    { name: pillarPage.title, url: `${siteUrl.replace(/\/$/, '')}/${pillarPage.slug}` },
  ])

  // Page mere → liens vers toutes ses pages
  const pillarLinks = allPages
    .filter(p => p !== pillarPage)
    .map(p => ({ anchor: p.focusKeyword, href: `/${p.slug}` }))

  const linkedPillar = injectInternalLinks(`${pillarBreadcrumb.html}${pillarPage.htmlContent}`, pillarLinks)
  pillarPage.htmlContent = linkedPillar.htmlContent
  pillarPage.internalLinksHtml = linkedPillar.injectedLinks
  pillarPage.schemaBreadcrumb = pillarBreadcrumb.schema

  // Chaque page → lien retour vers la page mere + liens entre soeurs
  const childPages = satellitePages
  for (const page of childPages) {
    const pageBreadcrumb = buildBreadcrumb([
      { name: 'Accueil', url: siteUrl },
      { name: pillarPage.title, url: `${siteUrl.replace(/\/$/, '')}/${pillarPage.slug}` },
      { name: page.title, url: `${siteUrl.replace(/\/$/, '')}/${page.slug}` },
    ])

    const siblingLinks = [
      { anchor: pillarPage.focusKeyword, href: `/${pillarPage.slug}` },
      ...childPages
        .filter(s => s !== page)
        .slice(0, 3)
        .map(s => ({ anchor: s.focusKeyword, href: `/${s.slug}` })),
    ]

    const linkedPage = injectInternalLinks(`${pageBreadcrumb.html}${page.htmlContent}`, siblingLinks)
    page.htmlContent = linkedPage.htmlContent
    page.internalLinksHtml = linkedPage.injectedLinks
    page.schemaBreadcrumb = pageBreadcrumb.schema
  }

  // Stats
  const pageTypes: Record<string, number> = {}
  for (const p of allPages) {
    const type = (p as GeneratedSeoPage).pageType || 'child'
    pageTypes[type] = (pageTypes[type] || 0) + 1
  }

  return {
    pillarPage: toGeneratedPage(pillarPage),
    satellitePages: satellitePages.map(toGeneratedPage),
    stats: {
      totalPages: allPages.length,
      totalEstimatedWords: allPages.reduce((sum, p) => sum + (p.estimatedWordCount || 0), 0),
      pageTypes,
    },
  }
}

function toGeneratedPage(page: GeneratedSeoPage): GeneratedPage {
  return page as unknown as GeneratedPage
}
