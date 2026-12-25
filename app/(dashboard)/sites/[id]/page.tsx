import { redirect } from 'next/navigation'
import { appendSearch } from '@/components/site-tabs'

/**
 * La page d'un site s'ouvre sur ses sujets : c'est là qu'on décide de ce qui
 * s'écrit. La vue d'ensemble qui vivait ici répétait l'accueil.
 */
export default async function SiteHome({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  redirect(appendSearch(`/sites/${id}/sujets`, await searchParams))
}
