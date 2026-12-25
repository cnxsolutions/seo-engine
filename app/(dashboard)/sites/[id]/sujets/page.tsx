// ─────────────────────────────────────────────────────────────────────────────
// « Sujets » : de l'offre à l'écriture, sur un seul écran (U3, docs/cadrage-ux.md)
//
// Une campagne à la fois : où elle en est, les recherches Google qui méritent
// une page, le lancement de l'écriture, les pages prévues. L'ancienne vue
// d'ensemble, « Stratégie » et « Mots-clés » mènent ici.
// ─────────────────────────────────────────────────────────────────────────────

import { Plus, Target } from 'lucide-react'
import Link from 'next/link'
import { Suspense } from 'react'
import { Button, EmptyState, StatusBadge } from '@/components/ui'
import { pickCampaign } from '@/lib/home/choices'
import { readCampaigns } from '@/lib/home/read'
import { readSubjectsScreen } from '@/lib/home/read-subjects'
import { campaignState, subjectsHref, type HomeCampaign } from '@/lib/home/state'
import { TabIntro } from '../TabIntro'
import { SubjectsView } from './SubjectsView'
import './subjects.css'

export const dynamic = 'force-dynamic'

export default async function SubjectsTab({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ campagne?: string | string[] }>
}) {
  const [{ id }, { campagne }] = await Promise.all([params, searchParams])
  const wanted = typeof campagne === 'string' ? campagne : undefined

  return (
    <>
      <TabIntro
        title="Choisissez les pages à écrire"
        subtitle="Voici ce que vos clients cherchent dans Google. Vous choisissez, l’outil écrit une page pour chaque recherche."
        actions={<Button variant="secondary" size="sm" icon={Plus} href={`/strategy/new?site=${id}`}>Nouvelle campagne</Button>}
      />
      <Suspense key={wanted} fallback={<p className="meta" role="status">Lecture de la campagne…</p>}>
        <Campaign siteId={id} wanted={wanted} />
      </Suspense>
    </>
  )
}

async function Campaign({ siteId, wanted }: { siteId: string; wanted: string | undefined }) {
  const now = new Date()
  const found = await read(siteId, wanted, now).catch((error: unknown) => {
    console.error('[sujets] lecture impossible :', error instanceof Error ? error.message : error)
    return null
  })

  if (!found) {
    return (
      <EmptyState
        variant="error"
        title="Sujets illisibles"
        description="Les campagnes de ce site n’ont pas pu être lues. Rien n’a été modifié : réessayez dans un instant."
        action={{ label: 'Réessayer', href: wanted ? subjectsHref(siteId, wanted) : `/sites/${siteId}/sujets` }}
      />
    )
  }
  const { campaigns, screen } = found
  if (!screen) {
    return (
      <EmptyState
        icon={Target}
        title="Aucune campagne pour ce site"
        description="Une campagne dit ce que vend l’entreprise, où, et à quel rythme écrire. Les recherches de vos clients se trouvent à partir de là."
        action={{ label: 'Créer une campagne', href: `/strategy/new?site=${siteId}`, icon: Plus }}
      />
    )
  }
  return (
    <>
      {campaigns.length > 1 && <CampaignPicker campaigns={campaigns} shown={screen.campaign.id} now={now} />}
      <SubjectsView key={screen.campaign.id} screen={screen} now={now.toISOString()} />
    </>
  )
}

async function read(siteId: string, wanted: string | undefined, now: Date) {
  const campaigns = await readCampaigns(siteId)
  const campaign = pickCampaign(campaigns, wanted)
  return { campaigns, screen: campaign ? await readSubjectsScreen(campaign, now) : null }
}

/** The campaigns of the site, each with where it stands: the same words as the home page. */
function CampaignPicker({ campaigns, shown, now }: { campaigns: readonly HomeCampaign[]; shown: string; now: Date }) {
  return (
    <nav aria-label="Campagnes du site">
      <ul className="campaign-picker">
        {campaigns.map((campaign) => (
          <li key={campaign.id}>
            <Link href={subjectsHref(campaign.site.id, campaign.id)} className="campaign-picker__link" aria-current={campaign.id === shown ? 'page' : undefined}>
              <span className="campaign-picker__name">{campaign.name}</span>
              <span className="campaign-picker__state">
                {!campaign.active && <StatusBadge status="inactive" label="En pause" />}
                {campaignState(campaign, now).title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
