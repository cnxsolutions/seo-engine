import { Send } from 'lucide-react'
import { SitePicker } from '../SitePicker'

export const dynamic = 'force-dynamic'

/**
 * Les pages à publier vivent dans chaque site (onglet « Pages »). Cette
 * adresse n'est plus qu'un sélecteur de site — voir ../SitePicker.tsx. Les
 * liens `?site=<id>` déjà partagés y retombent directement.
 */
export default async function PublishPicker({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return (
    <SitePicker
      searchParams={await searchParams}
      tab="pages"
      title="Publication"
      icon={Send}
      description="Les pages à relire, à venir et en ligne se trouvent dans chaque site."
    />
  )
}
