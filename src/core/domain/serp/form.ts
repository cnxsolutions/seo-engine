// ─────────────────────────────────────────────────────────────────────────────
// La forme que Google récompense sur une requête — M2, TYP-3
// docs/cadrage-mots-cles.md § 3 (TYP)
// ─────────────────────────────────────────────────────────────────────────────
//
// Les types de page imposaient une forme décidée d'avance (« pilier »,
// « comparatif »…). La forme se lit désormais dans la page de résultats : si
// Google classe surtout des guides sur « combien coûte une toiture », une page
// de service n'y a pas sa place, et l'inverse sur « couvreur troyes ».
//
// Chaque résultat du top 10 est classé sur ce que le moteur montre déjà — son
// titre et son adresse —, sans rien lire de plus : la fiche de recherche les
// garde (EngineReading.topResults), une fiche ancienne se relit donc aussi.
// C'est une heuristique, et elle le reste : un résultat qu'elle ne sait pas
// classer (vidéo, réseau social) ne compte pas, et aucun format ne « domine »
// sans une vraie majorité relative.

import { normalizeForMatch } from '../text/text-utils'
import type { SearchResearch } from './research'

export type SerpForm = 'service' | 'guide' | 'liste' | 'produit' | 'annuaire'

export const SERP_FORMS: readonly SerpForm[] = ['service', 'guide', 'liste', 'produit', 'annuaire']

export interface SerpFormReading {
  /** Le format qui domine le top 10 ; null quand aucun ne se détache. */
  dominant: SerpForm | null
  /** Combien de résultats classés chaque format tient. */
  counts: Record<SerpForm, number>
  /** Les résultats classés (les inclassables n'y sont pas). */
  classified: number
}

/** Un format domine quand il tient 40 % des résultats classés, 3 au moins, seul en tête. */
export const DOMINANT_SHARE = 0.4
export const DOMINANT_MIN = 3

/** Les résultats lus : les dix premiers. */
const TOP = 10

/**
 * Le format du top 10. Null sans aucun résultat classable : la page s'écrit
 * alors sur l'intention seule (TYP-3, « à défaut de SERP »).
 */
export function readSerpForm(results: ReadonlyArray<{ title: string; url: string }>): SerpFormReading | null {
  const counts: Record<SerpForm, number> = { service: 0, guide: 0, liste: 0, produit: 0, annuaire: 0 }
  let classified = 0
  for (const result of results.slice(0, TOP)) {
    const form = classifyResult(result)
    if (!form) continue
    counts[form] += 1
    classified += 1
  }
  if (classified === 0) return null

  const ranked = [...SERP_FORMS].sort((a, b) => counts[b] - counts[a])
  const [first, second] = ranked
  const leads = counts[first] > counts[second]
  const enough = counts[first] >= DOMINANT_MIN && counts[first] >= classified * DOMINANT_SHARE
  return { dominant: leads && enough ? first : null, counts, classified }
}

/**
 * Le format du top 10 d'une fiche : celui de Google, ou celui de Bing quand
 * Google n'a pas répondu ou n'a rien montré de classable.
 */
export function formOfResearch(research: Pick<SearchResearch, 'google' | 'bing'>): SerpFormReading | null {
  return (
    (research.google && readSerpForm(research.google.topResults)) ||
    (research.bing && readSerpForm(research.bing.topResults)) ||
    null
  )
}

/**
 * Le format d'un résultat, ou null quand ni son titre ni son adresse ne le
 * disent (vidéo, réseau social, adresse illisible).
 *
 * L'ordre compte : un annuaire qui titre « Les 10 meilleurs couvreurs » est un
 * annuaire, pas un article de liste ; une fiche produit qui dit « Comment
 * choisir » dans son titre reste une boutique.
 */
export function classifyResult(result: { title: string; url: string }): SerpForm | null {
  const address = parseAddress(result.url)
  if (!address) return null
  const { host, segments } = address
  if (UNCLASSIFIABLE_HOSTS.some((known) => isHost(host, known))) return null

  const title = normalizeForMatch(result.title ?? '')

  if (isDirectoryHost(host) || segments.some((segment) => segment.includes('annuaire'))) {
    return 'annuaire'
  }
  if (isProductPage(host, segments, title)) return 'produit'
  if (LIST_TITLE.test(title)) return 'liste'
  if (
    GUIDE_TITLE.test(title) ||
    segments.some((segment) => GUIDE_SEGMENTS.has(segment) || /^20\d\d$/.test(segment)) ||
    GUIDE_HOSTS.some((known) => isHost(host, known))
  ) {
    return 'guide'
  }
  return 'service'
}

// ─── Les repères ─────────────────────────────────────────────────────────────

/**
 * Des annuaires et places de mise en relation : ils listent des entreprises, et
 * le lecteur y compare des prestataires.
 */
const DIRECTORY_HOSTS = [
  'pagesjaunes.fr', 'yelp.fr', 'yelp.com', 'tripadvisor.fr', 'tripadvisor.com', 'houzz.fr', 'habitatpresto.com',
  'travaux.com', 'starofservice.com', 'quotatis.fr', '118712.fr', '118000.fr', 'justacote.com', 'cylex-france.fr',
  'hoodspot.fr', 'mappy.com', 'thefork.fr', 'lafourchette.com', 'doctolib.fr', 'trustpilot.com', 'malt.fr',
  'codeur.com', 'sortlist.fr', 'sortlist.com', 'clutch.co', 'goodfirms.co', 'allovoisins.com', 'kompass.com',
  'europages.fr', 'societe.com', 'pappers.fr', 'infogreffe.fr', 'verif.com', 'manageo.fr', 'ootravaux.fr',
  'proximeca.fr', 'fleuristes-et-fleurs.com', 'mesdepanneurs.fr', 'trouver-un-artisan.fr', 'lesbonsartisans.fr', 'hellopro.fr', 'leboncoin.fr',
]

export const isDirectoryHost = (host: string): boolean => DIRECTORY_HOSTS.some((known) => isHost(host, known))

/** Des boutiques : une adresse de produit y est une fiche produit, un guide y reste un guide. */
const SHOP_HOSTS = [
  'amazon.fr', 'amazon.com', 'cdiscount.com', 'fnac.com', 'darty.com', 'boulanger.com', 'leroymerlin.fr',
  'castorama.fr', 'manomano.fr', 'bricodepot.fr', 'ebay.fr', 'aliexpress.com', 'rakuten.com', 'conforama.fr',
  'ikea.com', 'decathlon.fr', 'bricomarche.com', 'mr-bricolage.fr', 'point-p.fr', 'gedimat.fr',
]

/** Des encyclopédies et des médias : ce qu'ils publient s'y lit comme un article. */
const GUIDE_HOSTS = [
  'wikipedia.org', 'wikihow.com', 'service-public.fr', 'economie.gouv.fr', 'quechoisir.org', 'lemonde.fr',
  'lefigaro.fr', 'ouest-france.fr', 'leparisien.fr', '20minutes.fr', 'francebleu.fr', 'lest-eclair.fr',
  'lunion.fr', 'journaldunet.com', 'blogdumoderateur.com', 'lesechos.fr', 'capital.fr', 'challenges.fr',
]

/** Ce qui ne dit rien d'une forme de page à écrire. */
const UNCLASSIFIABLE_HOSTS = [
  'youtube.com', 'facebook.com', 'instagram.com', 'linkedin.com', 'tiktok.com', 'x.com', 'twitter.com',
  'pinterest.com', 'pinterest.fr', 'reddit.com', 'google.com', 'google.fr',
  // Des offres d'emploi et des cartes : la requête y croise un mot, pas un besoin.
  'indeed.com', 'jooble.org', 'hellowork.com', 'welcometothejungle.com', 'francetravail.fr', 'glassdoor.fr',
  'viamichelin.fr',
]

/** Ce qu'est un site connu de ces listes, d'après son nom d'hôte ; null pour tous les autres. */
export type KnownHostKind = 'directory' | 'shop' | 'guide' | 'social'

export function knownHostKind(host: string): KnownHostKind | null {
  const among = (hosts: readonly string[]) => hosts.some((known) => isHost(host, known))
  if (isDirectoryHost(host)) return 'directory'
  if (among(SHOP_HOSTS)) return 'shop'
  if (among(GUIDE_HOSTS)) return 'guide'
  return among(UNCLASSIFIABLE_HOSTS) ? 'social' : null
}

const PRODUCT_SEGMENTS = new Set(['produit', 'produits', 'product', 'products', 'dp', 'fiche-produit', 'achat'])
const SHOP_SEGMENTS = new Set(['boutique', 'shop', 'store', 'catalogue'])

const GUIDE_SEGMENTS = new Set([
  'blog', 'guide', 'guides', 'conseil', 'conseils', 'actualite', 'actualites', 'actu', 'actus', 'article',
  'articles', 'magazine', 'mag', 'wiki', 'dossier', 'dossiers', 'ressources', 'ressource', 'tutoriel',
  'tutoriels', 'tuto', 'astuces', 'faq', 'lexique', 'glossaire', 'news', 'idees',
])

// Sur un titre plié par normalizeForMatch : minuscules, sans accents, sans ponctuation.
const LIST_TITLE =
  /\b(top \d+|\d+ (meilleur|meilleure|meilleurs|meilleures|idees?|astuces?|conseils?|outils?|logiciels?|exemples?|facons?|erreurs?|etapes?|raisons?|criteres?|solutions?|alternatives?|agences?|sites?|modeles?|types?|methodes?|strategies?|techniques?|moyens?|leviers?|plateformes?|applications?)|les meilleur(e)?s?|meilleur(e)?s|comparatif|comparaison|classement|versus|vs|alternatives? a)\b/

const GUIDE_TITLE =
  /\b(comment|guide|qu ?est ce|c ?est quoi|definition|pourquoi|tout savoir|ce qu ?il faut savoir|tuto(riel)?|explications?|fonctionnement|combien|que faire|faut il|quelle? (est|sont)|quels? (est|sont)|quelles sont|a quoi sert|(prix|tarifs?|cout) (d ?une?|du|de la|des|moyens?))\b/

const PURCHASE_TITLE = /\b(acheter|achat|en stock|livraison (gratuite|offerte|rapide)|ajouter au panier)\b/

function isProductPage(host: string, segments: readonly string[], title: string): boolean {
  if (segments.some((segment) => PRODUCT_SEGMENTS.has(segment))) return true
  if (PURCHASE_TITLE.test(title)) return true
  const shop = SHOP_HOSTS.some((known) => isHost(host, known))
  if (!shop) return segments.some((segment) => SHOP_SEGMENTS.has(segment))
  // Une boutique publie aussi des guides : ses rubriques de conseils n'en sont pas des fiches.
  return !segments.some((segment) => GUIDE_SEGMENTS.has(segment)) && !GUIDE_TITLE.test(title)
}

function parseAddress(url: string): { host: string; segments: string[] } | null {
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    return {
      host: parsed.hostname.toLowerCase().replace(/^www\./, ''),
      segments: parsed.pathname.toLowerCase().split('/').filter(Boolean),
    }
  } catch {
    return null
  }
}

/** Le domaine lui-même ou l'un de ses sous-domaines (fr.wikipedia.org). */
function isHost(host: string, known: string): boolean {
  return host === known || host.endsWith(`.${known}`)
}
