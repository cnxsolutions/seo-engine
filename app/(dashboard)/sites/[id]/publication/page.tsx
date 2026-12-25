import { redirect } from 'next/navigation'
import { appendSearch } from '@/components/site-tabs'

/** Ancien onglet « Publication » : ses pages et ses refus sont dans « Pages » (U4), comme les posts de la fiche Google. */
export default async function SitePublicationRedirect({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ id }, { canal, ...query }] = await Promise.all([params, searchParams])
  redirect(appendSearch(`/sites/${id}/pages`, canal === 'fiche' ? { ...query, vue: 'fiche' } : query))
}
