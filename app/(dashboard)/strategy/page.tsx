import { Target } from 'lucide-react'
import { SitePicker } from '../SitePicker'

export const dynamic = 'force-dynamic'

/**
 * Les campagnes vivent dans chaque site (onglet « Sujets »). Cette adresse n'est plus qu'un sélecteur de site — voir
 * ../SitePicker.tsx. /strategy/new et /strategy/[id]/edit restent des
 * formulaires, atteints depuis le site et qui y ramènent.
 */
export default async function StrategyPicker({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  return (
    <SitePicker
      searchParams={await searchParams}
      tab="sujets"
      title="Sujets"
      icon={Target}
      description="Les campagnes d’un site, les recherches de ses clients et les pages à écrire se suivent dans la page du site."
    />
  )
}
