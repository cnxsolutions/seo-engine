import { redirect } from 'next/navigation'
import { resultsHref } from '@/lib/results/state'

/** What each view of the former tab became; the followed pages are the screen itself. Maps: `?vue=constructor` must not reach Object.prototype. */
const VIEWS = new Map([['search', 'recherches'], ['indexation', 'site'], ['production', 'ecrites']])
const STATES = new Map([['to_fix', 'a-corriger'], ['not_indexed', 'pas-dans-google'], ['unchecked', 'a-verifier'], ['indexed', 'dans-google']])

/** « Performances » became « Résultats » (U5): an old link still opens what it showed. */
export default async function FormerPerformances({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  const text = (key: string) => (typeof query[key] === 'string' ? query[key] : undefined)
  if (text('vue') === 'fiche') redirect(`${resultsHref(id)}#avis`)
  const vue = VIEWS.get(text('vue') ?? '')
  redirect(resultsHref(id, {
    vue,
    etat: vue === 'site' ? STATES.get(text('etat') ?? '') : undefined,
    days: vue === 'recherches' || vue === 'ecrites' ? text('days') : undefined,
  }))
}
