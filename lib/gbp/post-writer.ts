// ─────────────────────────────────────────────────────────────────────────────
// Writing one post of a Google profile (F3)
// ─────────────────────────────────────────────────────────────────────────────
//
// The code decides what it is about and where it leads (the angle and the page,
// the ones used the longest ago); the model only writes the text. What it wrote
// is checked by `postProblems`, and it gets one second try, told what was wrong.

import { FACTUAL_INTEGRITY_RULES, parseAiJsonObject } from '@/lib/ai/openai'
import { generateJson, type AiModel } from '@/lib/ai/provider'
import { listEnginePaths, listPrefillPageRows, listValidatedOffers } from '@/lib/offer/repository'
import { stripHtml } from '@/lib/pipeline/word-count'
import { createServiceClient } from '@/lib/supabase'
import { leastRecent, POST_ANGLES, POST_TARGET, postProblems, type PostAngle, type PostProblem } from '@/src/core/domain/gbp/posting'
import { townName, townOf } from '@/src/core/domain/gbp/ranking'
import { parisTime } from '@/src/core/domain/keywords/queue'
import { pickPrefillPages } from '@/src/core/domain/offer/prefill-pages'
import type { Post, PostingProfile } from './post-store'
import { latestMeasure, reviewsOf } from './profile-store'

/** The same model as the keyword proposals: short texts, where a small one repeats itself. */
export const POST_MODEL: AiModel = 'claude-sonnet'

const NEW_PAGE_DAYS = 45
const MAX_PAGES = 30
const PAGE_CHARS = 1_800
const PRAISE = { min: 3, max: 6, chars: 300, length: 40 } as const

/** A page a post may lead to, and what it says: the only facts the model gets about it. */
export interface PostPage {
  url: string
  title: string
  content: string
  /** Set when the tool wrote it. */
  generationId: string | null
  isNew: boolean
}

export interface PostFacts {
  businessName: string
  town: string | null
  services: readonly string[]
  areas: readonly string[]
  approach: string
  /** What customers praise, without their names. */
  praise: readonly string[]
  /** The most useful first. */
  pages: readonly PostPage[]
}

export interface PostPlan {
  angle: PostAngle
  page: PostPage
}

/** Null when the tool knows no page of the site: a post that leads nowhere brings nobody. */
export function planPost({ services, areas, praise, pages }: PostFacts, past: ReadonlyArray<Pick<Post, 'angle' | 'cta_url'>>): PostPlan | null {
  if (pages.length === 0) return null
  const links = past.map(({ cta_url: link }) => link)
  const news = pages.find(({ url, isNew }) => isNew && !links.includes(url))
  const possible: Record<PostAngle, boolean> = {
    'nouvelle-page': news !== undefined, service: services.length > 0, faq: true, avis: praise.length >= PRAISE.min, zone: areas.length > 1, saison: true,
  }
  const angle = leastRecent(POST_ANGLES.filter((option) => possible[option]), past.map((post) => post.angle))
  const url = angle === 'nouvelle-page' ? news?.url : leastRecent(pages.map((page) => page.url), links)
  const page = pages.find((candidate) => candidate.url === url)
  return angle && page ? { angle, page } : null
}

const ANGLES: Readonly<Record<PostAngle, string>> = {
  'nouvelle-page': 'Annonce la page ci-dessus, qui vient de paraitre : de quoi elle parle, a qui elle sert, ce qu’on y apprend.',
  service: 'Presente UNE prestation, celle dont parle la page ci-dessus : en quoi elle consiste, quand on y fait appel, comment elle se deroule. Un seul service, pas un catalogue.',
  faq: 'Reponds a UNE question que les clients posent vraiment, a laquelle la page ci-dessus repond. La question d’abord, puis la reponse, en langage direct.',
  avis: 'Dis ce que les clients apprecient dans le travail de l’entreprise, d’apres les avis fournis. Resume, sans citer un avis ni nommer quelqu’un, sans chiffre ni note.',
  zone: 'Parle du secteur d’intervention : les communes fournies, et ce que la proximite change pour un client.',
  saison: 'Relie le sujet de la page ci-dessus a la periode de l’annee : ce qui change en ce moment pour les clients. Aucun evenement invente.',
}

const PROBLEMS: Readonly<Record<PostProblem, string>> = {
  empty: 'le texte etait vide',
  too_long: 'le texte etait beaucoup trop long',
  length: `la longueur sortait de la fourchette ${POST_TARGET.min} a ${POST_TARGET.max} caracteres`,
  phone: 'il contenait un numero de telephone',
  link: 'il contenait une adresse de site',
  price: 'il annoncait un prix',
  rating: 'il annoncait une note ou un nombre d’avis',
  figure: 'il annoncait un pourcentage',
  quote: 'il contenait une citation entre guillemets',
  hashtag: 'il contenait un mot-diese',
  alike: 'il redisait un post deja publie',
}

const lines = (items: readonly string[]) => items.map((item) => `- ${item}`).join('\n')

export function buildPostPrompt({ facts, plan, past, problems, today }: {
  facts: PostFacts
  plan: PostPlan
  past: readonly string[]
  /** What was wrong with the first try. */
  problems: readonly PostProblem[]
  today: string
}): { systemPrompt: string; userPrompt: string } {
  const { businessName, town, services, areas, approach, praise } = facts
  const { angle, page } = plan
  const section = (title: string, body: string) => (body ? `\n## ${title}\n${body}\n` : '')
  return {
    systemPrompt: `Tu ecris un post pour la fiche Google d'une entreprise francaise. Il parait sous son nom, a cote de ses avis, et se lit sur un telephone par un habitant qui cherche ce service maintenant. Tu reponds uniquement en JSON valide.

${FACTUAL_INTEGRITY_RULES}`,
    userPrompt: `Entreprise : ${businessName}${town ? `, a ${town}` : ''}. Nous sommes le ${today}.
${section('Ce qu’elle vend', lines(services))}${section('Sa facon de travailler', approach)}${section('Ou elle se deplace', lines(areas))}${angle === 'avis' ? section('Ce que des clients ont ecrit', lines(praise)) : ''}
## La page ou menera le bouton « En savoir plus »
${page.title}
${page.content}

## Le sujet du post
${ANGLES[angle]}
${section('Deja publie sur cette fiche : ne redis aucun de ces posts, ni le fond ni les phrases', lines(past.map((text) => text.replace(/\s+/g, ' '))))}
## La forme
- Entre ${POST_TARGET.min} et ${POST_TARGET.max} caracteres, deux ou trois courts paragraphes separes par une ligne vide.
- La premiere phrase dit deja a quoi ca sert au lecteur. Vouvoiement, phrases courtes, francais correct avec ses accents.
- Aucun lien, aucun numero de telephone (la fiche porte deja le sien), aucun prix, aucune note, aucun pourcentage, aucune citation, aucun mot-diese.
- Aucune promesse que les textes fournis ne font pas, aucune formule de vente creuse.
${section('Ton premier essai a ete refuse, corrige', lines(problems.map((problem) => PROBLEMS[problem])))}
Reponds avec ce JSON :
{"post":"le texte du post"}`,
  }
}

/** `unfit`: written twice, and still not fit to be shown under the name of the business. */
export type WrittenPost = { plan: PostPlan; text: string } | { refusal: 'nothing_to_say' | 'unfit' }

const TRIES = 2

export async function writePostText(facts: PostFacts, past: readonly Post[], now: Date, generate: typeof generateJson = generateJson): Promise<WrittenPost> {
  const plan = planPost(facts, past)
  if (!plan) return { refusal: 'nothing_to_say' }
  const texts = past.map(({ summary }) => summary)
  const today = now.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' })
  let problems: PostProblem[] = []
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const raw = await generate({ ...buildPostPrompt({ facts, plan, past: texts.slice(0, 6), problems, today }), model: POST_MODEL, maxTokens: 1_500 })
    const { post } = parseAiJsonObject<{ post?: unknown }>(raw, 'post de la fiche Google')
    const text = typeof post === 'string' ? post.trim() : ''
    problems = postProblems(text, texts)
    if (problems.length === 0) return { plan, text }
  }
  console.warn(`[posts] texte refusé deux fois : ${problems.join(', ')}`)
  return { refusal: 'unfit' }
}

// ─── What the tool knows of the business ─────────────────────────────────────

export async function readPostFacts(profile: PostingProfile & { site_id: string }, now: Date): Promise<PostFacts> {
  const { site_id: siteId } = profile
  const [offers, rows, enginePaths, written, measure] = await Promise.all([
    listValidatedOffers(siteId), listPrefillPageRows(siteId), listEnginePaths(siteId), writtenPages(siteId, now), latestMeasure(profile.id),
  ])
  const urls = new Map(rows.map(({ path, url }) => [`/${(path ?? '').replace(/^\/+|\/+$/g, '')}`, url]))
  const own = pickPrefillPages(rows, { campaignTerms: offers.flatMap(({ services }) => services.map(({ name }) => name)), enginePaths }).flatMap((page): PostPage[] => {
    const url = urls.get(page.path)
    return url ? [{ url, title: page.h1 || page.title, content: [page.metaDescription, page.headings.join(' | '), page.excerpt].filter(Boolean).join('\n').slice(0, PAGE_CHARS), generationId: null, isNew: false }] : []
  })
  const reviews = measure ? await reviewsOf(profile.id, measure.measured_on) : []
  const town = townOf(profile.address_line)
  return {
    businessName: profile.business_name,
    town: town && townName(town),
    services: offers.flatMap(({ services }) => services.map(({ name, description }) => [name, description].filter(Boolean).join(' : '))),
    areas: [...new Set(offers.flatMap(({ areas }) => areas))],
    approach: offers.find(({ approach }) => approach)?.approach ?? '',
    praise: reviews.filter(({ rating, body }) => rating === 5 && (body?.length ?? 0) >= PRAISE.length).slice(0, PRAISE.max).map(({ body }) => (body ?? '').slice(0, PRAISE.chars)),
    // What presents a service before what introduces the business: a post brings a customer.
    pages: [...written, ...own.filter(isOffer), ...own.filter((page) => !isOffer(page))],
  }
}

const isOffer = ({ url }: PostPage) => new URL(url).pathname !== '/' && !/contact|a-propos|qui-sommes|equipe|histoire|avis|temoignage/i.test(url)

/** The pages the tool put online, the newest first. */
async function writtenPages(siteId: string, now: Date): Promise<PostPage[]> {
  const { data, error } = await createServiceClient()
    .from('generations')
    .select('id, title, meta_description, published_url, published_at, html:page_payload->>htmlContent')
    .eq('site_id', siteId)
    .eq('status', 'published')
    .not('published_url', 'is', null)
    .or('publish_live.is.null,publish_live.eq.true')
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(MAX_PAGES)
    .overrideTypes<Array<{ id: string; title: string | null; meta_description: string | null; published_url: string; published_at: string | null; html: string | null }>, { merge: false }>()
  if (error) throw new Error(`posts de la fiche : pages illisibles (${error.message})`)
  const horizon = parisTime(new Date(now.getTime() - NEW_PAGE_DAYS * 86_400_000)).day
  return (data ?? []).flatMap(({ id, title, meta_description: description, published_url: url, published_at: at, html }) =>
    title ? [{ url, title, content: [description, stripHtml(html ?? '')].filter(Boolean).join('\n').slice(0, PAGE_CHARS), generationId: id, isNew: at !== null && at.slice(0, 10) >= horizon }] : [],
  )
}
