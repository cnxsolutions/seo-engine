import { redirect } from 'next/navigation'
import { appendSearch } from '@/components/site-tabs'

/** Ancienne adresse des pages trouvées sur un site, devenues une vue de « Pages ». Sa recherche suit. */
export default async function SiteExistingRedirect({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id }, query] = await Promise.all([params, searchParams])
  redirect(appendSearch(`/sites/${id}/pages`, { ...query, vue: 'site' }))
}
