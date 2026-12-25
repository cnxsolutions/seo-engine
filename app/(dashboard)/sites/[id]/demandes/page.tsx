import { redirect } from 'next/navigation'
import { appendSearch } from '@/components/site-tabs'

/** The requests of one site (U6): the list of all of them, on that site, with the view and the page asked for. */
export default async function SiteRequestsRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  redirect(appendSearch('/demandes', { ...(await searchParams), site: id }))
}
