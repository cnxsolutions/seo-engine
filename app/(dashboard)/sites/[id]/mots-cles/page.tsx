// ─────────────────────────────────────────────────────────────────────────────
// L'onglet « Mots-clés » d'un site — où en est chaque campagne
// ─────────────────────────────────────────────────────────────────────────────
//
// Une page part d'un sujet validé. Cet onglet dit, campagne par campagne, ce
// qui manque pour en avoir : la fiche offre, la recherche, ou un choix à faire.
// Le choix lui-même se fait sur l'écran de la campagne (/strategy/<id>/mots-cles).

import { Plus, Target } from 'lucide-react'
import { Suspense } from 'react'
import { EmptyState, Notice, StatusBadge, formatMetric } from '@/components/ui'
import { readCampaignKeywords, type CampaignKeywords } from '@/lib/keywords/campaign-store'
import { keywordStep } from '@/lib/keywords/labels'
import { TabIntro } from '../TabIntro'
import '@/app/(dashboard)/strategy/strategy.css'

export const dynamic = 'force-dynamic'

export default async function SiteKeywordsTab({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  return (
    <>
      <TabIntro
        title="Mots-clés"
        subtitle="Ce que vos clients cherchent dans Google. Vous choisissez les sujets, le calendrier écrit une page pour chacun, du meilleur au moins bon."
      />
      <Suspense fallback={<p className="meta" role="status">Lecture des campagnes…</p>}>
        <Campaigns siteId={id} />
      </Suspense>
    </>
  )
}

async function Campaigns({ siteId }: { siteId: string }) {
  const campaigns = await readCampaignKeywords(siteId).catch((error: unknown) => {
    console.error('[mots-cles] onglet du site :', error instanceof Error ? error.message : error)
    return null
  })

  if (!campaigns) {
    return (
      <EmptyState
        variant="error"
        title="Mots-clés illisibles"
        description="Les campagnes de ce site n’ont pas pu être lues. Réessayez dans un instant."
        action={{ label: 'Réessayer', href: `/sites/${siteId}/mots-cles` }}
      />
    )
  }
  if (campaigns.length === 0) {
    return (
      <EmptyState
        icon={Target}
        title="Aucune stratégie pour ce site"
        description="Une stratégie dit ce que l’entreprise vend, où et à quel rythme. La recherche de mots-clés part de là."
        action={{ label: 'Créer une stratégie', href: `/strategy/new?site=${siteId}`, icon: Plus }}
      />
    )
  }
  return (
    <div className="strategy-campaigns">
      {campaigns.map((campaign) => <CampaignCard key={campaign.id} campaign={campaign} />)}
    </div>
  )
}

function CampaignCard({ campaign }: { campaign: CampaignKeywords }) {
  const headingId = `keywords-${campaign.id}`
  const { title, body, action, yours } = keywordStep(campaign, new Date())
  const { proposed, validated, published } = campaign.subjects

  return (
    <section className="panel" aria-labelledby={headingId}>
      <div className="panel__header campaign-panel__header">
        <div className="campaign-panel__title">
          <h3 id={headingId} className="card-title">{campaign.name}</h3>
          <StatusBadge status={campaign.active ? 'active' : 'inactive'} label={campaign.active ? 'Active' : 'En pause'} />
        </div>
      </div>
      <div className="panel__body campaign-keywords-card">
        <Notice
          inline
          tone={yours ? 'warning' : 'info'}
          title={title}
          body={body ?? undefined}
          action={{ label: action.label, href: `/strategy/${campaign.id}/${action.screen}` }}
        />
        {proposed + validated + published > 0 && (
          <dl className="hub-facts">
            <div><dt>À décider</dt><dd className="num">{formatMetric(proposed)}</dd></div>
            <div><dt>Validés</dt><dd className="num">{formatMetric(validated)}</dd></div>
            <div><dt>Publiés</dt><dd className="num">{formatMetric(published)}</dd></div>
          </dl>
        )}
        {!campaign.active && (
          <p className="meta">Campagne en pause : vous pouvez choisir ses sujets, aucune page ne sera écrite.</p>
        )}
      </div>
    </section>
  )
}
