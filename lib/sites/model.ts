// ─────────────────────────────────────────────────────────────────────────────
// How the pages the tool publishes will look on a site, in words (U6) — Pure
// ─────────────────────────────────────────────────────────────────────────────
//
// Two connectors, two questions. On WordPress the theme dresses the page: what
// may be missing is the right to publish, or an extension to carry the title
// Google shows. On a GitHub repository the tool writes the page itself: what may
// be missing is the header and the footer. Both answers come from a reading of
// the site kept as JSON, sometimes months ago: whatever it lacks is « unknown »,
// never « fine ».

import { z } from 'zod'
import type { ConnectionLine } from '@/lib/google/connection-state'
import { counted } from '@/lib/home/state'
import { pastDayLabel } from '@/lib/keywords/labels'
import { EXTENSION_NAMES, type SeoDialect } from '@/lib/publishing/wordpress/dialect'

export interface SiteModel extends ConnectionLine {
  facts: Array<{ label: string; value: string }>
}

/** What the check of a WordPress site keeps beside its content types (api/schema/extract). */
export interface WordPressPublishing {
  seo: SeoDialect
  canPublish: boolean
}

const names = z.array(z.string()).catch([])

const wordPressReading = z.object({
  publishing: z.object({ seo: z.enum(['rankmath', 'yoast', 'seopress', 'aucun']), canPublish: z.boolean() }).nullable().catch(null),
  contentTypes: z.array(z.object({ key: z.string(), label: z.string().nullish() })).catch([]),
})

export function wordPressModel(stored: unknown, readAt: string | null, now: Date): SiteModel {
  const reading = wordPressReading.safeParse(stored)
  const publishing = reading.success ? reading.data.publishing : null
  if (!reading.success || !publishing) {
    return { tone: 'neutral', label: 'Pas vérifié', text: 'Une vérification dit si ce compte peut publier, et si le titre et la description prévus pour Google seront bien posés.', facts: [] }
  }

  // `wp_…`: menus, fonts, styles — WordPress's own furniture, not contents of the site.
  const contents = reading.data.contentTypes.filter(({ key }) => !key.startsWith('wp_')).map(({ key, label }) => label || key)
  const extension = publishing.seo === 'aucun' ? null : EXTENSION_NAMES[publishing.seo]
  const facts = [
    { label: 'Le compte peut publier', value: publishing.canPublish ? 'oui' : 'non' },
    { label: 'Extension de référencement', value: extension ?? 'aucune' },
    { label: 'Contenus du site', value: contents.join(', ') || 'aucun trouvé' },
  ]

  const checked = readAt ? `Vérifié ${pastDayLabel(readAt, now)} : ` : ''
  const missing = [
    publishing.canPublish ? null : 'le compte peut écrire, mais pas publier. Les pages attendront une relecture dans WordPress, tant qu’il n’a pas le rôle Éditeur ou Administrateur.',
    extension ? null : 'le site n’a ni Rank Math, ni Yoast, ni SEOPress. Les pages paraissent avec le titre du thème, sans description pour Google.',
  ].filter((line) => line !== null)
  return missing.length > 0
    ? { tone: 'warning', label: 'Incomplet', text: sentences(checked, missing), facts }
    : { tone: 'good', label: 'Prêt', text: sentences(checked, [`le compte peut publier, et ${extension} reçoit le titre et la description de chaque page. Le thème du site fait le reste.`]), facts }
}

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const sentences = (checked: string, lines: string[]) => capitalized([`${checked}${lines[0]}`, ...lines.slice(1).map(capitalized)].join(' '))

const repositoryReading = z.object({
  appRoot: z.string().nullish(),
  pageFolder: z.string(),
  sitemapPath: z.string().nullish(),
  chrome: z.object({ before: names, after: names }).nullish().catch(null),
  layoutShell: z.object({ wraps: z.boolean(), components: names }).nullish().catch(null),
  contract: z.object({ present: z.boolean(), adapterImport: z.string().nullish() }).nullish().catch(null),
  publishTemplate: z.string().nullish().catch(null),
  redirectSources: names,
})

export function repositoryModel(stored: unknown): SiteModel {
  const reading = repositoryReading.safeParse(stored)
  if (!reading.success) {
    return { tone: 'warning', label: 'Pas analysé', text: 'L’outil n’a pas encore lu comment ce site construit ses pages : celles qu’il publierait n’auraient ni son en-tête, ni son pied de page.', facts: [] }
  }

  const { appRoot, pageFolder, sitemapPath, chrome, layoutShell, contract, publishTemplate, redirectSources } = reading.data
  const shared = [...(chrome?.before ?? []), ...(chrome?.after ?? [])]
  const facts = [
    ...(appRoot ? [{ label: 'Dossier de l’application', value: appRoot.replace(/\/$/, '') }] : []),
    { label: 'Dossier des pages', value: pageFolder },
    { label: 'Plan du site', value: sitemapPath ?? 'aucun trouvé' },
    { label: 'Éléments repris sur chaque page', value: [...new Set([...shared, ...(layoutShell?.components ?? [])])].join(', ') || 'aucun trouvé' },
    { label: 'Adresses redirigées', value: redirectSources.length > 0 ? counted(redirectSources.length, 'adresse') : 'aucune' },
  ]

  // The order in which a page is really built (publishers/nextjs.ts, selectPageContent).
  if (contract?.present && contract.adapterImport) return { tone: 'good', label: 'Prêt', text: 'Le site met lui-même en page ce que l’outil écrit : les nouvelles pages ressemblent aux autres.', facts }
  if (shared.length > 0) return { tone: 'good', label: 'Prêt', text: 'Les nouvelles pages reprennent l’en-tête et le pied de page des autres.', facts }
  if (layoutShell?.wraps) return { tone: 'good', label: 'Prêt', text: 'Le site ajoute lui-même son en-tête et son pied de page autour de chaque page.', facts }
  if (publishTemplate) return { tone: 'info', label: 'Copié', text: 'Les nouvelles pages copient une page existante du site. Relisez la première avant de laisser publier les suivantes.', facts }
  return { tone: 'critical', label: 'Sans habillage', text: `Les pages paraîtraient sans en-tête ni pied de page : l’outil n’a rien trouvé de commun aux pages du site. Il lui faut au moins deux pages comparables dans ${pageFolder}.`, facts }
}
