import { redirect } from 'next/navigation'
import { appendSearch } from '@/components/site-tabs'

/** Ancien onglet « Calendrier », devenu une vue de « Pages » (U4). */
export default async function SiteCalendarRedirect({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  redirect(appendSearch(`/sites/${id}/pages`, { ...query, vue: 'calendrier' }))
}
