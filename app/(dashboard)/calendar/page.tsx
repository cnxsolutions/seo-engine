import { CalendarDays } from 'lucide-react'
import { SitePicker } from '../SitePicker'

export const dynamic = 'force-dynamic'

/**
 * Le calendrier est une vue de l'onglet « Pages » de chaque site. Cette adresse
 * n'est plus qu'un sélecteur de site — voir ../SitePicker.tsx.
 */
export default async function CalendarPicker({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return (
    <SitePicker
      searchParams={await searchParams}
      tab="pages"
      tabQuery={{ vue: 'calendrier' }}
      title="Calendrier"
      icon={CalendarDays}
      description="Les pages prévues et publiées, mois par mois, se lisent dans chaque site."
    />
  )
}
