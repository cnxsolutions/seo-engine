// ─────────────────────────────────────────────────────────────────────────────
// Google Context Module
// SEO Engine - Context Enrichment
// Integrates Google Search Console data into RAG context
// ─────────────────────────────────────────────────────────────────────────────

import { createServiceClient } from '@/lib/supabase'
import { getGoogleConnection, getAuthenticatedClient } from '@/lib/google/client'
import { fetchPerformance, type GscPerformanceRow } from '@/lib/google/gsc'

/**
 * Configuration du Google Context
 */
export interface GoogleContextConfig {
  siteId: string
  includeGsc?: boolean
  dateRange?: {
    start: string
    end: string
  }
  topPagesLimit?: number
  topQueriesLimit?: number
}

/**
 * Données GSC
 */
export interface GscData {
  // Performance globale
  totalImpressions: number
  totalClicks: number
  averageCtr: number
  averagePosition: number

  // Top queries
  topQueries: GscQuery[]

  // Top pages
  topPages: GscPage[]

  // Données par date
  dailyData: GscDailyData[]

  // Lacunes (queries avec impressions mais pas de clicks)
  opportunities: GscOpportunity[]
}

/**
 * Query GSC
 */
export interface GscQuery {
  query: string
  clicks: number
  impressions: number
  ctr: number
  position: number
  trend?: 'up' | 'down' | 'stable'
}

/**
 * Page GSC
 */
export interface GscPage {
  page: string
  path: string
  clicks: number
  impressions: number
  ctr: number
  position: number
}

/**
 * Données journalières
 */
export interface GscDailyData {
  date: string
  clicks: number
  impressions: number
  ctr: number
  position: number
}

/**
 * Opportunité GSC
 */
export interface GscOpportunity {
  query: string
  impressions: number
  clicks: number
  ctr: number
  position: number
  potential: 'high' | 'medium' | 'low'
  recommendation: string
}

/**
 * Contexte Google complet
 */
export interface GoogleContext {
  gsc?: GscData

  // Opportunités locales
  localOpportunities: LocalOpportunity[]

  // Recommandations
  recommendations: GoogleRecommendation[]

  // Contexte pour génération
  generationContext: GoogleGenerationContext

  lastSyncedAt: string
}

/**
 * Opportunité locale
 */
export interface LocalOpportunity {
  type: 'keyword' | 'content'
  title: string
  description: string
  priority: 'high' | 'medium' | 'low'
  potentialImpact: string
  effort: 'low' | 'medium' | 'high'
}

/**
 * Recommandation Google
 */
export interface GoogleRecommendation {
  source: 'gsc'
  type: 'keyword' | 'content'
  title: string
  description: string
  action: string
  priority: 'high' | 'medium' | 'low'
}

/**
 * Contexte pour la génération
 */
export interface GoogleGenerationContext {
  // Mots-clés avec potentiel
  highPotentialKeywords: string[]

  // Sujets locaux à couvrir
  localTopics: string[]

  // Tendances
  trendingQueries: string[]

  // Instructions
  instructions: string
}

/**
 * Service de contexte Google
 */
export class GoogleContextBuilder {
  private supabase = createServiceClient()
  private config: GoogleContextConfig

  constructor(config: GoogleContextConfig) {
    this.config = {
      includeGsc: true,
      topPagesLimit: 20,
      topQueriesLimit: 50,
      dateRange: {
        start: this.getDateDaysAgo(28),
        end: this.getDateDaysAgo(1),
      },
      ...config,
    }
  }

  // ─── Public API ─────────────────────────────────────────────────────────

  /**
   * Construit le contexte Google complet
   */
  async buildContext(): Promise<GoogleContext> {
    let gscData: GscData | undefined

    // 1. Récupérer les données GSC
    if (this.config.includeGsc) {
      try {
        gscData = await this.buildGscContext()
      } catch (error) {
        console.warn('Failed to build GSC context:', error)
      }
    }

    // 2. Identifier les opportunités locales
    const localOpportunities = this.identifyLocalOpportunities(gscData)

    // 3. Générer des recommandations
    const recommendations = this.generateRecommendations(gscData)

    // 4. Construire le contexte pour la génération
    const generationContext = this.buildGenerationContext(gscData)

    return {
      gsc: gscData,
      localOpportunities,
      recommendations,
      generationContext,
      lastSyncedAt: new Date().toISOString(),
    }
  }

  /**
   * Récupère les données pour un keyword spécifique
   */
  async getContextForKeyword(keyword: string): Promise<{
    gscData?: GscQuery | GscOpportunity
    contentGap?: string
    recommendations: GoogleRecommendation[]
  }> {
    const context = await this.buildContext()

    // Trouver les données GSC pour ce keyword
    const query = context.gsc?.topQueries.find(
      q => q.query.toLowerCase().includes(keyword.toLowerCase())
    )

    const opportunity = context.gsc?.opportunities.find(
      o => o.query.toLowerCase().includes(keyword.toLowerCase())
    )

    // Générer des recommandations
    const recommendations: GoogleRecommendation[] = []

    if (query && query.position > 10) {
      recommendations.push({
        source: 'gsc',
        type: 'keyword',
        title: `Améliorer le ranking pour "${keyword}"`,
        description: `Position actuelle: ${query.position.toFixed(1)}. Potentiel de ${this.estimateClickPotential(query)} clics supplémentaires/mois.`,
        action: `Créer ou optimiser le contenu pour "${keyword}"`,
        priority: query.position > 20 ? 'high' : 'medium',
      })
    }

    if (opportunity) {
      recommendations.push({
        source: 'gsc',
        type: 'content',
        title: `Exploiter l'opportunité "${keyword}"`,
        description: `${opportunity.impressions} impressions mais ${opportunity.clicks} clics. CTR actuel: ${(opportunity.ctr * 100).toFixed(2)}%.`,
        action: opportunity.recommendation,
        priority: opportunity.potential === 'high' ? 'high' : 'medium',
      })
    }

    return {
      gscData: query || opportunity,
      contentGap: query ? undefined : 'Aucun contenu trouvé pour ce keyword.',
      recommendations,
    }
  }

  // ─── Private Methods ───────────────────────────────────────────────────

  private async buildGscContext(): Promise<GscData> {
    // Récupérer la connexion Google
    const connection = await getGoogleConnection(this.config.siteId)
    if (!connection) {
      throw new Error('No Google connection found')
    }

    // `getAuthenticatedClient` takes a SITE id and looks the connection up by
    // `site_id`. It was being handed `connection.id`, the connection's own
    // primary key, so the lookup matched nothing and this method threw
    // "Aucune connexion Google pour ce site" on every call — including when the
    // connection it had just loaded two lines above was perfectly valid.
    const client = await getAuthenticatedClient(this.config.siteId)
    if (!client) {
      throw new Error('Failed to authenticate with Google')
    }

    // `fetchPerformance` takes the Search Console PROPERTY URL (the verified
    // `sc-domain:example.com` or `https://example.com/` string), not a site
    // UUID. Passing `this.config.siteId` built a request path against an id
    // Google has never heard of, which could only ever 403/404.
    const gscSiteUrl = connection.gsc_site_url
    if (!gscSiteUrl) {
      throw new Error('Aucune propriete Search Console selectionnee pour ce site')
    }

    // Récupérer les données de performance
    const data = await fetchPerformance(
      client.fetch,
      gscSiteUrl,
      {
        startDate: this.config.dateRange!.start,
        endDate: this.config.dateRange!.end,
      }
    )

    // Parser et structurer les données
    return this.processGscData(data)
  }

  private processGscData(data: GscPerformanceRow[]): GscData {
    const queries = new Map<string, GscQuery>()
    const pages = new Map<string, GscPage>()
    const dailyData = new Map<string, GscDailyData>()

    let totalImpressions = 0
    let totalClicks = 0
    let totalCtrSum = 0
    let totalPositionSum = 0
    let count = 0

    for (const row of data) {
      // Aggregats
      totalImpressions += row.impressions
      totalClicks += row.clicks
      totalCtrSum += row.ctr
      totalPositionSum += row.position
      count++

      // Queries
      const existingQuery = queries.get(row.query)
      if (existingQuery) {
        existingQuery.impressions += row.impressions
        existingQuery.clicks += row.clicks
        existingQuery.ctr = existingQuery.clicks / existingQuery.impressions
        existingQuery.position = (existingQuery.position + row.position) / 2
      } else {
        queries.set(row.query, {
          query: row.query,
          clicks: row.clicks,
          impressions: row.impressions,
          ctr: row.impressions > 0 ? row.clicks / row.impressions : 0,
          position: row.position,
        })
      }

      // Pages
      const pageKey = this.extractPath(row.page_url)
      const existingPage = pages.get(pageKey)
      if (existingPage) {
        existingPage.impressions += row.impressions
        existingPage.clicks += row.clicks
      } else {
        pages.set(pageKey, {
          page: row.page_url,
          path: pageKey,
          clicks: row.clicks,
          impressions: row.impressions,
          ctr: row.impressions > 0 ? row.clicks / row.impressions : 0,
          position: row.position,
        })
      }

      // Daily
      const date = row.date.split('T')[0]
      const existingDaily = dailyData.get(date)
      if (existingDaily) {
        existingDaily.impressions += row.impressions
        existingDaily.clicks += row.clicks
      } else {
        dailyData.set(date, {
          date,
          clicks: row.clicks,
          impressions: row.impressions,
          ctr: 0,
          position: 0,
        })
      }
    }

    // Trier et limiter
    const topQueries = Array.from(queries.values())
      .sort((a, b) => b.impressions - a.impressions)
      .slice(0, this.config.topQueriesLimit)

    const topPages = Array.from(pages.values())
      .sort((a, b) => b.clicks - a.clicks)
      .slice(0, this.config.topPagesLimit)

    // Identifier les opportunités
    const opportunities = this.identifyGscOpportunities(topQueries)

    return {
      totalImpressions,
      totalClicks,
      averageCtr: count > 0 ? totalCtrSum / count : 0,
      averagePosition: count > 0 ? totalPositionSum / count : 0,
      topQueries,
      topPages,
      dailyData: Array.from(dailyData.values()).sort((a, b) => a.date.localeCompare(b.date)),
      opportunities,
    }
  }

  private identifyGscOpportunities(queries: GscQuery[]): GscOpportunity[] {
    const opportunities: GscOpportunity[] = []

    for (const query of queries) {
      // Opportunité: haute impression, bas CTR, moyenne position
      if (
        query.impressions > 100 &&
        query.ctr < 0.05 &&
        query.position > 5 &&
        query.position < 20
      ) {
        opportunities.push({
          query: query.query,
          impressions: query.impressions,
          clicks: query.clicks,
          ctr: query.ctr,
          position: query.position,
          potential: query.impressions > 1000 ? 'high' : 'medium',
          recommendation: `Améliorer le title et la meta description pour "${query.query}" pour augmenter le CTR.`,
        })
      }
    }

    return opportunities
      .sort((a, b) => b.potential.localeCompare(a.potential))
      .slice(0, 10)
  }

  private identifyLocalOpportunities(gscData?: GscData): LocalOpportunity[] {
    const opportunities: LocalOpportunity[] = []

    // Opportunités basées sur GSC
    if (gscData) {
      // Keywords locaux non couverts
      const localKeywords = ['proche', 'près', 'quartier', 'arrondissement', 'ville']
      for (const query of gscData.topQueries) {
        if (localKeywords.some(lk => query.query.toLowerCase().includes(lk))) {
          opportunities.push({
            type: 'keyword',
            title: `Opportunité locale: "${query.query}"`,
            description: `${query.impressions} impressions, ${query.clicks} clics. Position: ${query.position.toFixed(1)}`,
            priority: query.impressions > 500 ? 'high' : 'medium',
            potentialImpact: `${this.estimateClickPotential(query)} clics potentiels/mois`,
            effort: 'medium',
          })
        }
      }

      // Opportunités d'amélioration CTR
      for (const opp of gscData.opportunities.slice(0, 3)) {
        opportunities.push({
          type: 'content',
          title: `Améliorer CTR pour "${opp.query}"`,
          description: `CTR actuel: ${(opp.ctr * 100).toFixed(2)}% sur ${opp.impressions} impressions`,
          priority: opp.potential === 'high' ? 'high' : 'medium',
          potentialImpact: `${this.estimateClickPotential(opp)} clics supplémentaires/mois`,
          effort: 'low',
        })
      }
    }

    return opportunities
      .sort((a, b) => {
        const priorityOrder = { high: 0, medium: 1, low: 2 }
        return priorityOrder[a.priority] - priorityOrder[b.priority]
      })
      .slice(0, 10)
  }

  private generateRecommendations(gscData?: GscData): GoogleRecommendation[] {
    const recommendations: GoogleRecommendation[] = []

    // Recommandations GSC
    if (gscData) {
      // Top keywords avec position > 10
      for (const query of gscData.topQueries.filter(q => q.position > 10).slice(0, 3)) {
        recommendations.push({
          source: 'gsc',
          type: 'keyword',
          title: `Optimiser pour "${query.query}"`,
          description: `Position actuelle: ${query.position.toFixed(1)}. Potentiel: ${this.estimateClickPotential(query)} clics/mois.`,
          action: `Créer ou optimiser le contenu pour cibler "${query.query}"`,
          priority: query.position > 20 ? 'high' : 'medium',
        })
      }

      // Opportunités CTR
      for (const opp of gscData.opportunities.slice(0, 2)) {
        recommendations.push({
          source: 'gsc',
          type: 'content',
          title: `Améliorer le CTR pour "${opp.query}"`,
          description: `CTR actuel: ${(opp.ctr * 100).toFixed(1)}%. Potentiel d'amélioration: ${this.estimateClickPotential(opp)} clics/mois.`,
          action: opp.recommendation,
          priority: opp.potential === 'high' ? 'high' : 'medium',
        })
      }
    }

    return recommendations
      .sort((a, b) => {
        const priorityOrder = { high: 0, medium: 1, low: 2 }
        return priorityOrder[a.priority] - priorityOrder[b.priority]
      })
  }

  private buildGenerationContext(gscData?: GscData): GoogleGenerationContext {
    const instructions: string[] = []

    // High potential keywords
    const highPotentialKeywords = gscData
      ? gscData.topQueries
          .filter(q => q.position > 5 && q.position < 20 && q.impressions > 100)
          .map(q => q.query)
          .slice(0, 10)
      : []

    // Trending queries
    const trendingQueries = gscData
      ? gscData.topQueries
          .sort((a, b) => b.impressions - a.impressions)
          .slice(0, 5)
          .map(q => q.query)
      : []

    if (highPotentialKeywords.length > 0) {
      instructions.push(`Keywords prioritaires: ${highPotentialKeywords.slice(0, 3).join(', ')}`)
    }

    return {
      highPotentialKeywords,
      localTopics: highPotentialKeywords,
      trendingQueries,
      instructions: instructions.join('\n'),
    }
  }

  // ─── Helpers ─────────────────────────────────────────────────────────

  private getDateDaysAgo(days: number): string {
    const date = new Date()
    date.setDate(date.getDate() - days)
    return date.toISOString().split('T')[0]
  }

  private extractPath(url: string): string {
    try {
      const u = new URL(url)
      return u.pathname
    } catch {
      return url
    }
  }

  private estimateClickPotential(query: GscQuery | GscOpportunity): number {
    // Estimation: si CTR doublait
    const currentCtr = query.ctr || 0.05
    const potentialCtr = Math.min(currentCtr * 2, 0.2) // Max 20% CTR
    return Math.round((potentialCtr - currentCtr) * query.impressions)
  }
}

// ─── Types ─────────────────────────────────────────────────────────────────

interface GscRow {
  keys: string[]
  clicks: number
  impressions: number
  ctr: number
  position: number
}

// ─── Factory ─────────────────────────────────────────────────────────────────

export function createGoogleContextBuilder(
  config: GoogleContextConfig
): GoogleContextBuilder {
  return new GoogleContextBuilder(config)
}
