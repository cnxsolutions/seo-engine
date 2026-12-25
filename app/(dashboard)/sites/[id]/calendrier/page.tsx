// L'onglet « Calendrier » d'un site : la coquille serveur, le calendrier
// lui-même est un composant client (./CalendarView.tsx) qui reçoit le site.

import { ListChecks } from 'lucide-react'
import Link from 'next/link'
import { TabIntro } from '../TabIntro'
import { CalendarView } from './CalendarView'

export default async function SiteCalendarPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  return (
    <>
      <TabIntro
        title="Calendrier éditorial"
        subtitle="Ce que le moteur doit publier sur ce site, ce qu’il a publié, et ce qui a échoué."
        actions={
          <Link href={`/sites/${id}/sujets`} className="btn-secondary btn-sm">
            <ListChecks size={14} aria-hidden="true" /> Choisir les sujets
          </Link>
        }
      />
      <CalendarView siteId={id} />
    </>
  )
}
