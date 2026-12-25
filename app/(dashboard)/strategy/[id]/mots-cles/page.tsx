import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'
import { appendSearch } from '@/components/site-tabs'
import { getCampaignByIdSafe } from '@/lib/db'

/** Ancienne adresse des mots-clés d'une campagne : l'onglet « Sujets » de son site, ouvert sur elle. */
export default async function CampaignSubjectsRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  const campaign = z.guid().safeParse(id).success ? await getCampaignByIdSafe(id) : null
  if (!campaign) notFound()
  redirect(appendSearch(`/sites/${campaign.site_id}/sujets`, { ...(await searchParams), campagne: id }))
}
