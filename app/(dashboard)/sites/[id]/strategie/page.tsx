import { redirect } from 'next/navigation'
import { appendSearch } from '@/components/site-tabs'

/** Ancienne adresse de l'onglet « Stratégie », recueilli par « Sujets » (../sujets/page.tsx). La requête suit. */
export default async function SubjectsRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  redirect(appendSearch(`/sites/${id}/sujets`, await searchParams))
}
