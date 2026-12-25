import { Wand2 } from 'lucide-react'
import { SitePicker } from '../SitePicker'

export const dynamic = 'force-dynamic'

/**
 * Les pages écrites vivent dans chaque site, sous l'onglet « Pages ». Cette adresse n'est plus
 * qu'un sélecteur de site — voir ../SitePicker.tsx.
 */
export default async function GeneratePicker({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return (
    <SitePicker
      searchParams={await searchParams}
      tab="pages"
      title="Pages écrites"
      icon={Wand2}
      description="Les pages écrites, y compris celles que le contrôle a refusées, se trouvent dans chaque site."
    />
  )
}
