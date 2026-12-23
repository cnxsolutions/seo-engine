// ─────────────────────────────────────────────────────────────────────────────
// The structured data of a page, built from data — M2, TYP-4
// docs/cadrage-mots-cles.md § 5.1
// ─────────────────────────────────────────────────────────────────────────────
//
// The writer used to return four JSON-LD strings inside the same JSON answer as
// the page: a quarter of its output, written by hand, and the part that broke
// first when the answer was cut (40 truncations). Nothing in them needs a
// model: the FAQ is the page's own, the business is the offer sheet and the
// Google Business Profile, the breadcrumb is the site's address, the dates are
// today. So they are built here, from those data only: a property we do not
// hold is left out, never guessed (FACTUAL_INTEGRITY_RULES).
//
// Same four strings as before, so the gate, the validator and every publisher
// read them unchanged.

import type { OfferProfileFields } from '../offer/profile'
import { decodeHtmlEntities } from '../text/text-utils'

export interface PageSchemaInput {
  /** The site's home, e.g. « https://exemple.fr/ ». */
  siteUrl: string
  slug: string
  /** The page's title: the Article's headline, the breadcrumb's last step. */
  title: string
  metaDescription: string
  businessName: string
  /** '' on a national campaign: no town is claimed. */
  city: string
  /** ISO dates, AAAA-MM-JJ. */
  datePublished: string
  dateModified: string
  faqItems: ReadonlyArray<{ q: string; a: string }>
  /** The parent page, when the page belongs to one (TYP-6). */
  parent?: { title: string; slug: string } | null
  offer?: OfferProfileFields | null
  /** From the connected Google Business Profile only; absent, no address and no phone. */
  gbp?: { address: string; phone: string } | null
}

export interface PageSchemas {
  localBusiness: string
  faqPage: string
  breadcrumb: string
  article: string
}

/** What the publishers already read as « no schema ». */
export const NO_SCHEMA = '{}'

/** Google cuts an Article headline past 110 characters. */
const HEADLINE_MAX = 110

export function buildPageSchemas(input: PageSchemaInput): PageSchemas {
  const home = homeUrl(input.siteUrl)
  const url = pageUrl(home, input.slug)
  const questions = faqQuestions(input.faqItems)
  return {
    localBusiness: toJsonLd(businessNode(input, home)),
    // No question, no FAQPage: an empty one is invalid markup.
    faqPage: questions.length > 0 ? toJsonLd(faqPageNode(questions)) : NO_SCHEMA,
    breadcrumb: toJsonLd(breadcrumbNode(input, home, url)),
    article: toJsonLd(articleNode(input, home, url)),
  }
}

/**
 * JSON, with every « < » escaped: the publishers put these strings inside a
 * <script> element, and a service name or an answer holding « </script> »
 * would otherwise close it. « \u003c » is the same character to a JSON parser.
 */
function toJsonLd(node: Record<string, unknown>): string {
  return JSON.stringify(node).replace(/</g, '\\u003c')
}

/** The site's home, always with its trailing slash. */
export function homeUrl(siteUrl: string): string {
  const trimmed = siteUrl.trim()
  try {
    return new URL(trimmed).origin + '/'
  } catch {
    return trimmed.replace(/\/*$/, '/')
  }
}

export function pageUrl(home: string, slug: string): string {
  return home + slug.replace(/^\/+|\/+$/g, '')
}

/**
 * A business that serves a town is a LocalBusiness; one that sells across the
 * country is an Organization — a software publisher is not a shop on a street.
 */
function businessNode(input: PageSchemaInput, home: string): Record<string, unknown> {
  const local = input.city.trim() !== ''
  const node: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': local ? 'LocalBusiness' : 'Organization',
    name: input.businessName,
    url: home,
  }
  const areas = input.offer?.areas.length ? input.offer.areas : local ? [input.city] : []
  if (areas.length > 0) node.areaServed = areas.map((name) => ({ '@type': 'Place', name }))
  if (input.gbp?.address.trim()) node.address = input.gbp.address.trim()
  if (input.gbp?.phone.trim()) node.telephone = input.gbp.phone.trim()
  const services = input.offer?.services ?? []
  if (services.length > 0) {
    node.hasOfferCatalog = {
      '@type': 'OfferCatalog',
      name: 'Services',
      itemListElement: services.map((service) => ({
        '@type': 'Offer',
        itemOffered: {
          '@type': 'Service',
          name: service.name,
          ...(service.description ? { description: service.description } : {}),
        },
      })),
    }
  }
  return node
}

/** Text for a schema: no tag, entities decoded, spaces collapsed. */
function plainText(value: string): string {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

/**
 * The page's own questions, word for word: the audit compares them with the
 * visible FAQ, and a schema built from the same list cannot disagree with it.
 */
function faqQuestions(items: PageSchemaInput['faqItems']): Array<{ q: string; a: string }> {
  return items
    .map((item) => ({ q: plainText(item.q ?? ''), a: plainText(item.a ?? '') }))
    .filter((item) => item.q && item.a)
}

function faqPageNode(questions: ReadonlyArray<{ q: string; a: string }>): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: questions.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  }
}

function breadcrumbNode(input: PageSchemaInput, home: string, url: string): Record<string, unknown> {
  const steps = [
    { name: 'Accueil', item: home },
    ...(input.parent && input.parent.slug !== input.slug
      ? [{ name: input.parent.title, item: pageUrl(home, input.parent.slug) }]
      : []),
    { name: input.title, item: url },
  ]
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: steps.map((step, index) => ({ '@type': 'ListItem', position: index + 1, ...step })),
  }
}

function articleNode(input: PageSchemaInput, home: string, url: string): Record<string, unknown> {
  const organization = { '@type': 'Organization', name: input.businessName, url: home }
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: cutAtWord(input.title, HEADLINE_MAX),
    ...(input.metaDescription ? { description: input.metaDescription } : {}),
    author: organization,
    publisher: organization,
    datePublished: input.datePublished,
    dateModified: input.dateModified,
    inLanguage: 'fr-FR',
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
  }
}

function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return (space > max / 2 ? cut.slice(0, space) : cut).trim()
}
